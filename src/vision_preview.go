package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image/jpeg"
	"net/http"
	"time"
)

func (a *AutoCollector) visionStatus() string {
	v := a.visionLocked()
	defer v.Unlock()
	if !v.state.Config.Enabled {
		return ""
	}
	if v.broken || !v.state.withinLimit() || time.Now().Before(v.next) {
		return "识别暂停"
	}
	if v.state.Config.Exclude {
		return "视觉辅助（排除）"
	}
	return "视觉辅助"
}

// Only explicit, single-image tests. Reconstruct the request on both passes.
// A changed service, model, screenshot or project list invalidates the preview.
func (a *AutoCollector) testVision(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Image, Confirm string
		Demo           bool
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 9<<20)).Decode(&req) != nil {
		w.WriteHeader(400)
		return
	}
	raw, err := base64.StdEncoding.DecodeString(req.Image)
	dim, e := jpeg.DecodeConfig(bytes.NewReader(raw))
	if err != nil || e != nil || dim.Width > 2880 || dim.Height > 1920 || len(raw) > 6000000 {
		autoFail(w, errors.New("图片无效"), 400)
		return
	}
	v := a.visionLocked()
	c := v.state.Config
	epoch := v.epoch
	v.Unlock()
	items := []visionCandidate{{1, "星桥手记", "开发"}, {2, "端云推理", "科研"}, {3, "中期答辩", "山谷"}, {4, "中期答辩", "海风"}}
	var projects []Project
	app := "Demo"
	if req.Demo {
		c.Instructions = ""
	}
	if !req.Demo {
		app = "Manual"
		a.store.mu.Lock()
		st, _, err := a.store.read()
		a.store.mu.Unlock()
		if err != nil {
			autoFail(w, errors.New("暂时无法读取项目"), 500)
			return
		}
		projects = st.Projects
		var ids []string
		items, ids = c.candidates(projects)
		c.attachFeatures(ids)
	}
	text, _ := json.Marshal(items)
	if len(items) == 0 || len(items) > 60 || len(text) > 12000 {
		autoFail(w, errors.New("请先选择并保存候选项目，最多 60 项"), 400)
		return
	}
	endpoint := visionEndpoint(c.Endpoint)
	digest := revision(append([]byte(endpoint), visionPayload(c, app, req.Image, items)...))
	if req.Confirm == "" {
		autoJSON(w, map[string]any{"url": endpoint, "digest": digest, "payload": json.RawMessage(visionPayload(c, app, "…", items))})
		return
	}
	if digest != req.Confirm {
		autoFail(w, errors.New("请求已变化，请重新预览"), 409)
		return
	}
	key, err := a.visionKey(c.Endpoint)
	if err != nil || len(key) == 0 {
		autoFail(w, errors.New("请先保存当前服务的 API 密钥"), 400)
		return
	}
	v = a.visionLocked()
	if v.epoch != epoch || v.busy || v.broken || v.closed || !v.state.withinLimit() {
		v.Unlock()
		autoFail(w, errors.New("请求忙碌、设置变更或额度不足，请检查后重试"), 409)
		return
	}
	if c.Endpoint == "" {
		v.state.Spend += visionReserve
	} else {
		v.state.CustomCalls++
	}
	v.state.Calls++
	if !a.persistVision() {
		v.Unlock()
		autoFail(w, errors.New("无法记录预算"), 500)
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	v.busy = true
	v.cancel = cancel
	v.Unlock()
	start := time.Now()
	var reply string
	result, usage, status := callVision(ctx, string(key), c, app, req.Image, items, &reply)
	v.Lock()
	v.busy = false
	v.cancel = nil
	if status == "ok" && c.Endpoint == "" {
		v.state.Spend = max(0, v.state.Spend-visionReserve+usage.cost(c.Model))
	}
	a.persistVision()
	v.Unlock()
	decision := "证据不足，跳过"
	if n := c.pick(result, items); status == "ok" && n > 0 {
		decision = items[n-1].Name
		if req.Demo {
			for _, item := range items {
				projects = append(projects, Project{Name: item.Name})
			}
		}
		if !uniqueVisionName(projects, decision) {
			decision = "项目同名，跳过"
		}
	}
	autoJSON(w, map[string]any{"reply": reply, "status": status, "decision": decision, "cost": visionEstimate(c, status, usage), "usage": usage, "ms": time.Since(start).Milliseconds()})
}

func visionEstimate(c visionConfig, status string, usage visionUsage) *float64 {
	if c.Endpoint != "" || status != "ok" || usage.Input <= 0 {
		return nil
	}
	cost := usage.cost(c.Model)
	return &cost
}
