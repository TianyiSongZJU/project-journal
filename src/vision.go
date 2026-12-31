package main

import (
	"bytes"
	"context"
	"crypto/cipher"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image/jpeg"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"
)

type visionConfig struct {
	Instructions             string `json:"instructions,omitempty"`
	Leisure                  string `json:"leisure,omitempty"`
	Daily                    string `json:"daily,omitempty"`
	leisureIndex, dailyIndex int
	Descriptions             map[string]string `json:"descriptions,omitempty"`
	descriptionsByIndex      map[int]string
	Features                 map[string][]string `json:"features,omitempty"`
	SuggestFeatures          bool                `json:"suggestFeatures,omitempty"`
	hints                    map[int][]string
	SettleSeconds            int      `json:"settleSeconds,omitempty"`
	MaxWidth                 int      `json:"maxWidth,omitempty"`
	Quality                  int      `json:"quality,omitempty"`
	Unfinished               bool     `json:"unfinished,omitempty"`
	KeepToday                bool     `json:"keepToday,omitempty"`
	Endpoint                 string   `json:"endpoint,omitempty"`
	Limit                    int      `json:"limit,omitempty"`
	Blocked                  []string `json:"blocked,omitempty"`
	Exclude                  bool     `json:"exclude,omitempty"`

	Enabled  bool     `json:"enabled"`
	Apps     []string `json:"apps"`
	Interval int      `json:"interval"`
	Projects []string `json:"projects"`
	Model    string   `json:"model"`
	Budget   int      `json:"budget"`
}
type visionFrame struct {
	App, Name, At, Image   string
	MaxWidth, Quality      int
	CaptureMs              int
	RSSBytes               int64
	CPUUserMs, CPUSystemMs int
}

// Daily totals are local only. Old, undated totals measured loopback latency
// and cannot be combined with the model round trip.
type visionResourceStats struct {
	Day         string `json:"day"`
	Samples     int    `json:"samples"`
	CaptureMs   int64  `json:"captureMs"`
	ModelMs     int64  `json:"modelMs"`
	CPUMs       int64  `json:"cpuMs"`
	MaxRSSBytes int64  `json:"maxRSSBytes"`
}

func (s visionResourceStats) forDay(day string) visionResourceStats {
	if s.Day != day {
		return visionResourceStats{Day: day}
	}
	return s
}

func (s *visionResourceStats) add(day string, f visionFrame, elapsed time.Duration) {
	if f.CaptureMs <= 0 || f.CaptureMs > 5000 || f.CPUUserMs < 0 || f.CPUSystemMs < 0 || f.CPUUserMs > 1000000 || f.CPUSystemMs > 1000000 || f.RSSBytes < 0 || elapsed < 0 {
		return
	}
	*s = s.forDay(day)
	s.Samples++
	s.CaptureMs += int64(f.CaptureMs)
	s.ModelMs += elapsed.Milliseconds()
	s.CPUMs += int64(f.CPUUserMs + f.CPUSystemMs)
	s.MaxRSSBytes = max(s.MaxRSSBytes, f.RSSBytes)
}

// Counts per project within an observed minute. Empty minutes mean unknown.
type visionMinute struct {
	Confidence int    `json:"confidence,omitempty"`
	At         int    `json:"at"`
	Project    string `json:"project"`
	Count      int    `json:"count"`
}

// Per-app matches in each five-minute part of a quarter. These are counts,
// never durations. No screenshot, title, path or model reply is stored here.
type visionClue struct {
	Project  string `json:"project,omitempty"`
	Count    int    `json:"count,omitempty"`
	Conflict bool   `json:"conflict,omitempty"`
	// One-based offsets within this part, to distinguish bursts from spaced matches.
	First   int            `json:"first,omitempty"`
	Last    int            `json:"last,omitempty"`
	Minutes []visionMinute `json:"minutes,omitempty"`
}

type visionVote struct {
	// Local rail and optional context matching. One bit per minute with an OK reply but no accepted project.
	Unmatched             uint16        `json:"unmatched,omitempty"`
	Clues                 [3]visionClue `json:"clues"`
	Bucket, Last, Support int64
	Project               string
	Conflict              bool
}
type visionState struct {
	Recommendations   map[string]map[string]int `json:"recommendations,omitempty"`
	CustomCalls       int
	Config            visionConfig
	Month             string
	Calls, Recognized int
	Spend             float64
	Votes             map[string]visionVote
	Resources         visionResourceStats `json:"resources,omitempty"`
}
type visionManager struct {
	checkedPriorFrames         bool
	accessibility              *bool
	cleanedDay                 string
	seal                       cipher.AEAD
	cleanup                    *time.Timer
	cleanupFailed, frameFailed bool
	cleared                    time.Time
	sync.Mutex
	loaded, closed, broken, busy bool
	state                        visionState
	issue                        string
	granted                      *bool
	last, next                   time.Time
	failures                     int
	cancel                       context.CancelFunc
	epoch                        int
}

func (v *visionManager) stop() {
	v.Lock()
	defer v.Unlock()
	v.closed = true
	if v.cleanup != nil {
		v.cleanup.Stop()
	}
	if v.cancel != nil {
		v.cancel()
	}
}
func visionApps() map[string]string {
	switch runtime.GOOS {
	case "darwin":
		return map[string]string{"com.apple.Safari": "Safari", "com.google.Chrome": "Chrome", "com.microsoft.edgemac": "Edge", "com.microsoft.Excel": "Excel", "com.apple.iWork.Keynote": "Keynote", "com.todesktop.230313mzl4w4u92": "Cursor", "com.openai.chat": "ChatGPT", "com.openai.codex": "Codex / ChatGPT", "com.microsoft.Powerpoint": "PowerPoint", "com.microsoft.Word": "Word", "com.microsoft.VSCode": "VS Code", "com.apple.Preview": "预览", "org.zotero.zotero": "Zotero"}
	case "windows":
		return map[string]string{"chrome.exe": "Chrome", "msedge.exe": "Edge", "excel.exe": "Excel", "cursor.exe": "Cursor", "firefox.exe": "Firefox", "chatgpt.exe": "ChatGPT", "codex.exe": "Codex", "powerpnt.exe": "PowerPoint", "winword.exe": "Word", "code.exe": "VS Code", "zotero.exe": "Zotero"}
	}
	return nil
}
func (c visionConfig) valid() bool {
	if !validDescriptions(c.Descriptions) || !validFeatures(c.Features) || !c.validInstructions() {
		return false
	}
	if !slices.Contains([]int{0, 960, 1200, 1440, 1920, 2400, 2880}, c.MaxWidth) || (c.Quality != 0 && (c.Quality < 40 || c.Quality > 95)) {
		return false
	}
	if c.Endpoint != "" {
		if visionEndpoint(c.Endpoint) == "" || strings.TrimSpace(c.Model) == "" || len(c.Model) > 180 || c.Limit < 1 || c.Limit > 100000 {
			return false
		}
	} else if _, ok := visionRates[c.Model]; !ok {
		return false
	}
	// Zero represents configurations saved before the delay was adjustable.
	if c.SettleSeconds < 0 || c.SettleSeconds > 60 || c.Interval < 30 || c.Interval > 1800 || c.Interval%15 != 0 || c.Budget < 1 || c.Budget > 200 || len(c.Projects) > 60 || len(c.Apps)+len(c.Blocked) > 512 {
		return false
	}
	for _, s := range slices.Concat(c.Apps, c.Blocked) {
		if !validAppID(s) {
			return false
		}
	}
	return !c.Enabled || (c.Exclude || len(c.Apps) > 0) && (c.Unfinished || len(c.Projects) > 0 || c.Leisure != "" || c.Daily != "")
}
func (a *AutoCollector) visionKey(endpoint string) ([]byte, error) {
	path := a.visionCredential(endpoint)
	if runtime.GOOS == "darwin" {
		return unprotectCloud(path, []byte(revision([]byte(path))))
	}
	data, e := os.ReadFile(path)
	if e != nil {
		return nil, e
	}
	return unprotectCloud(path, data)
}
func (a *AutoCollector) saveVisionKey(endpoint, key string) error {
	path := a.visionCredential(endpoint)
	if len(key) < 1 || len(key) > 512 || strings.ContainsAny(key, " \r\n\t") {
		return errors.New("请检查API Key")
	}
	if err := os.MkdirAll(a.home, 0700); err != nil {
		return err
	}
	b, err := protectCloud(path, []byte(key))
	if err != nil || runtime.GOOS == "darwin" {
		return err
	}
	return atomicWrite(path, b)
}
func (a *AutoCollector) visionLocked() *visionManager {
	v := &a.vision
	v.Lock()
	if !v.loaded {
		v.loaded = true
		v.state.Config = visionConfig{Model: "qwen3.5-flash", Interval: 180, SettleSeconds: 5, Budget: 20}
		data, e := os.ReadFile(filepath.Join(a.home, "vision.json"))
		if !os.IsNotExist(e) && (e != nil || json.Unmarshal(data, &v.state) != nil || !v.state.Config.valid() || v.state.Spend < 0) {
			v.broken = true
			v.issue = "storage"
			v.state.Config.Enabled = false
		}
		if v.state.Votes == nil {
			v.state.Votes = map[string]visionVote{}
		}
	}
	month := time.Now().Format("2006-01")
	if month > v.state.Month && !v.busy {
		v.state.Month = month
		v.state.Spend = 0
		v.state.Calls = 0
		v.state.CustomCalls = 0
		v.state.Recognized = 0
	}
	return v
}
func (a *AutoCollector) persistVision() bool {
	v := &a.vision
	b, e := json.Marshal(v.state)
	if e != nil || os.MkdirAll(a.home, 0700) != nil || atomicWrite(filepath.Join(a.home, "vision.json"), b) != nil {
		v.issue = "storage"
		v.broken = true
		v.state.Config.Enabled = false
		return false
	}
	return true
}

// Reserve before sending, including when an interrupted request has unknown billing.
const visionReserve = 0.05

func (v *visionManager) ready() bool {
	return v.state.Config.Enabled && !v.broken && !v.closed && !v.busy && time.Now().After(v.next) && v.state.withinLimit()
}

type nativeVisionPolicy struct {
	SettleSeconds int      `json:"settleSeconds"`
	MaxWidth      int      `json:"maxWidth,omitempty"`
	Quality       int      `json:"quality,omitempty"`
	Exclude       bool     `json:"exclude"`
	Enabled       bool     `json:"enabled"`
	Apps          []string `json:"apps"`
	Interval      int      `json:"interval"`
}

func (a *AutoCollector) visionNative() nativeVisionPolicy {
	cfg, _ := a.configSnapshot()
	v := a.visionLocked()
	defer v.Unlock()
	c := v.state.Config
	// Let the native timer keep its cadence during short in-flight requests.
	return c.policy(cfg.Enabled && cfg.Activity && c.Enabled && !v.broken && !v.closed && time.Now().After(v.next) && v.state.withinLimit())
}
func (a *AutoCollector) handleVision(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	path := strings.TrimPrefix(r.URL.Path, "/api/auto/vision/")
	if path != "settings" && path != "test" && path != "today" && r.Header.Get("X-Journal-Token") == "" {
		w.WriteHeader(403)
		return
	}
	decode := func(x any) bool { return json.NewDecoder(http.MaxBytesReader(w, r.Body, 9<<20)).Decode(x) == nil }
	switch {
	case path == "today" && (r.Method == "GET" || r.Method == "DELETE"):
		a.todayFrames(w, r)
		return
	case path == "test" && r.Method == "POST":
		a.testVision(w, r)
		return
	case path == "native" && r.Method == "GET":
		autoJSON(w, a.visionNative())
		return
	case path == "permission" && r.Method == "POST":
		var p struct {
			Granted       bool
			Accessibility *bool
		}
		if !decode(&p) {
			w.WriteHeader(400)
			return
		}
		v := a.visionLocked()
		v.granted = &p.Granted
		v.accessibility = p.Accessibility
		v.Unlock()
		w.WriteHeader(200)
		return
	case path == "frame" && r.Method == "POST":
		var f visionFrame
		if !decode(&f) {
			w.WriteHeader(400)
			return
		}
		a.visionFrame(f)
		w.WriteHeader(200)
		return
	case path == "settings" && r.Method == "POST" && r.URL.Query().Get("preview") == "1":
		var draft visionConfig
		if !decode(&draft) || !draft.validInstructions() || !validFeatures(draft.Features) {
			autoFail(w, errors.New("请检查提示词和休闲项目"), 400)
			return
		}
		if !validDescriptions(draft.Descriptions) {
			autoFail(w, errors.New("请检查项目描述，每个项目最多 80 字"), 400)
			return
		}
		a.store.mu.Lock()
		st, _, err := a.store.read()
		a.store.mu.Unlock()
		if err != nil {
			autoFail(w, errors.New("无法读取候选项目"), 500)
			return
		}
		items, ids := draft.candidates(st.Projects)
		draft.attachFeatures(ids)
		autoJSON(w, map[string]any{"payload": json.RawMessage(visionPayload(draft, "〈前台应用名〉", "…", items))})
		return
	case path == "settings" && r.Method == "PUT":
		var req struct {
			Config visionConfig
			Key    string
		}
		decoded := decode(&req)
		if decoded && !validDescriptions(req.Config.Descriptions) {
			autoFail(w, errors.New("请检查项目描述，每个项目最多 80 字"), 400)
			return
		}
		if !decoded || !req.Config.valid() {
			autoFail(w, errors.New("请选择应用和 1 至 60 个项目，并检查预算"), 400)
			return
		}
		if req.Key != "" {
			if err := a.saveVisionKey(req.Config.Endpoint, strings.TrimSpace(req.Key)); err != nil {
				autoFail(w, errors.New("无法保存，请检查密钥及系统凭据权限"), 400)
				return
			}
		}
		if req.Config.Enabled {
			if k, e := a.visionKey(req.Config.Endpoint); e != nil || len(k) == 0 {
				autoFail(w, errors.New("请为该服务地址设置密钥"), 400)
				return
			}
		}
		v := a.visionLocked()
		if v.cancel != nil {
			v.cancel()
		}
		v.epoch++
		if !req.Config.SuggestFeatures {
			v.state.Recommendations = nil
		}
		v.state.Config = req.Config
		v.next = time.Time{}
		v.issue = ""
		v.failures = 0
		ok := !v.broken && a.persistVision()
		v.Unlock()
		if !ok {
			autoFail(w, errors.New("无法保存本机配置，识别已暂停"), 500)
			return
		}
	case path == "settings" && r.Method == "GET":
	default:
		w.WriteHeader(405)
		return
	}
	c, _ := a.configSnapshot()
	v := a.visionLocked()
	defer v.Unlock()
	s := v.state
	key, err := a.visionKey(s.Config.Endpoint)
	autoJSON(w, map[string]any{"config": s.Config, "defaultInstructions": defaultVisionInstructions, "recommendations": s.Recommendations, "apps": visionApps(), "ready": err == nil && len(key) > 0, "activity": c.Enabled && c.Activity, "calls": s.Calls, "recognized": s.Recognized, "spend": s.Spend, "issue": v.issue, "accessibility": v.accessibility, "permission": v.granted, "platform": runtime.GOOS, "budgetReached": !s.withinLimit(), "customCalls": s.CustomCalls, "resources": s.Resources.forDay(time.Now().Format(time.DateOnly))})
}
func (a *AutoCollector) visionFrame(f visionFrame) {
	stamp, e := time.Parse(time.RFC3339Nano, f.At)
	if e != nil || time.Since(stamp) > 12*time.Second || time.Until(stamp) > 2*time.Second || len(f.Name) > 160 || f.Name == "" || len(f.Image) > 8000000 {
		return
	}
	cfg, _ := a.configSnapshot()
	if !cfg.Enabled || !cfg.Activity {
		return
	}
	raw, e := base64.StdEncoding.DecodeString(f.Image)
	if e != nil {
		return
	}
	dim, e := jpeg.DecodeConfig(bytes.NewReader(raw))
	if e != nil || dim.Width > 2880 || dim.Height > 1920 || dim.Width < 160 || dim.Height < 100 {
		return
	}
	v := a.visionLocked()
	c := v.state.Config
	policy := c.policy(true)
	if f.MaxWidth != policy.MaxWidth || f.Quality != policy.Quality || dim.Width > policy.MaxWidth || dim.Height > policy.MaxWidth*2/3 {
		v.Unlock()
		return
	}
	if !v.ready() || !policy.allows(f.App) || time.Since(v.last) < 15*time.Second {
		v.Unlock()
		return
	}
	v.last = time.Now()
	v.busy = true
	ctx, cancel := context.WithTimeout(context.Background(), 28*time.Second)
	v.cancel = cancel
	epoch := v.epoch
	v.Unlock()
	go func() {
		defer cancel()
		defer func() { v.Lock(); v.busy = false; v.cancel = nil; v.Unlock() }()
		a.store.mu.Lock()
		state, _, err := a.store.read()
		a.store.mu.Unlock()
		items, ids := c.candidates(state.Projects)
		c.attachFeatures(ids)
		data, _ := json.Marshal(items)
		key, ke := a.visionKey(c.Endpoint)
		cfg, _ := a.configSnapshot()
		v.Lock()
		if v.closed || epoch != v.epoch || !cfg.Enabled || !cfg.Activity {
			v.Unlock()
			return
		}
		if len(items) > 60 {
			v.issue = "overflow"
			v.next = time.Now().Add(time.Minute)
			v.Unlock()
			return
		}
		if err != nil || len(items) == 0 || len(data) > 12000 || ke != nil {
			v.issue = "config"
			v.next = time.Now().Add(time.Minute)
			v.Unlock()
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
			return
		}
		v.Unlock()
		var reply string
		started := time.Now()
		result, usage, status := callVision(ctx, string(key), c, f.App, f.Image, items, &reply)
		elapsed := time.Since(started)
		v.Lock()
		defer v.Unlock()
		if status == "ok" && c.Endpoint == "" {
			v.state.Spend = max(0, v.state.Spend-visionReserve+usage.cost(c.Model))
		}
		if epoch == v.epoch && !v.closed {
			if day := stamp.Local().Format(time.DateOnly); day == time.Now().Format(time.DateOnly) {
				v.state.Resources.add(day, f, elapsed)
			}
			record := visionRecord{App: f.Name, Status: status, Confidence: result.Confidence}
			if status != "ok" {
				v.issue = status
				v.failures = min(v.failures+1, 6)
				v.next = time.Now().Add(time.Minute << uint(v.failures-1))
				if status == "auth" || status == "model" {
					v.state.Config.Enabled = false
				}
			} else {
				v.issue = ""
				v.failures = 0
				pid := ""
				if n := c.pick(result, items); n > 0 && uniqueVisionName(state.Projects, items[n-1].Name) {
					pid = ids[n-1]
					record.Project = pid
					v.state.Recognized++
					v.state.recommend(pid, result.Keywords)
				}
				v.state.vote(stamp.Unix(), f.Name, pid, c.Interval, result.Confidence)
			}
			if c.KeepToday && stamp.After(v.cleared) {
				record.Width, record.Height, record.Bytes = dim.Width, dim.Height, len(raw)
				record.Model, record.Reply = c.Model, reply
				record.MaxWidth, record.Quality = f.MaxWidth, f.Quality
				record.Input, record.Output = usage.Input, usage.Output
				record.Cost = visionEstimate(c, status, usage)
				describeFrame(items, result, &record)
				v.frameFailed = a.keepFrame(stamp, record, raw) != nil
			}
		}
		a.persistVision()
	}()
}
func visionSlot(bucket int64, name string) string {
	return shortHash(time.Unix(bucket, 0).UTC().Format(time.RFC3339) + "/" + strings.ToLower(name))
}
func (s *visionState) vote(t int64, name, pid string, interval int, confidence ...int) {
	for k, v := range s.Votes {
		if v.Bucket < t-30*86400 {
			delete(s.Votes, k)
		}
	}
	bucket := t / 900 * 900
	k := visionSlot(bucket, name)
	v := s.Votes[k]
	if v.Project != "" && pid != "" && v.Project != pid {
		v.Conflict = true
	}
	if pid != "" {
		v.Project = pid
		part := &v.Clues[(t-bucket)/300]
		if part.Count > 0 && part.Project != pid {
			part.Conflict = true
			part.Project = ""
		}
		if !part.Conflict {
			part.Project = pid
		}
		offset := int((t-bucket)%300) + 1
		if part.First == 0 {
			part.First = offset
		}
		part.Last = offset
		// Published snapshots share the previous slice with timeline readers.
		part.Minutes = slices.Clone(part.Minutes)
		minute := (offset - 1) / 60
		i := slices.IndexFunc(part.Minutes, func(m visionMinute) bool { return m.At == minute && m.Project == pid })
		if i < 0 {
			part.Minutes = append(part.Minutes, visionMinute{At: minute, Project: pid, Count: 1})
		} else {
			part.Minutes[i].Count++
		}
		if len(confidence) > 0 {
			if i < 0 {
				i = len(part.Minutes) - 1
			}
			if old := part.Minutes[i].Confidence; old == 0 || confidence[0] < old {
				part.Minutes[i].Confidence = confidence[0]
			}
		}
		part.Count++
	}
	v.Bucket = bucket
	if pid != "" && v.Last > 0 && t > v.Last && t-v.Last <= int64(interval+15) {
		v.Support += t - v.Last
	}
	v.Last = t
	if pid == "" {
		v.Unmatched |= 1 << ((t - bucket) / 60)
		v.Last = 0
	}
	s.Votes[k] = v
}
func (a *AutoCollector) localVisionVotes() map[string]visionVote {
	v := a.visionLocked()
	defer v.Unlock()
	m := map[string]visionVote{}
	for k, item := range v.state.Votes {
		if item.Bucket >= time.Now().Unix()-30*86400 {
			m[k] = item
		}
	}
	return m
}

// Keep fine clues out of AutoEvidence, review stamps and accounting.
// Optional cross-device summaries are attached separately by attachMinuteMatches.
func visionClues(e AutoEvidence, votes map[string]visionVote) []visionClue {
	if e.Kind != "activity" || e.BucketStart <= 0 || e.Seconds <= 0 || e.ProjectID != "" || len(votes) == 0 {
		return nil
	}
	parts := votes[visionSlot(e.BucketStart, e.App)].Clues
	for _, part := range parts {
		if part.Count > 0 {
			return parts[:]
		}
	}
	return nil
}

// Only annotate the local display copy. Never manufacture time or write to sync storage.
func visionMatch(e AutoEvidence, votes map[string]visionVote) AutoEvidence {
	if e.Kind != "activity" || e.ProjectID != "" || e.BucketStart == 0 || e.Seconds <= 0 || len(votes) == 0 {
		return e
	}
	v := votes[visionSlot(e.BucketStart, e.App)]
	if v.Conflict || v.Project == "" || v.Support < 300 || v.Support*5 < e.Seconds*3 {
		return e
	}
	e.ProjectID = v.Project
	e.Attribution = map[string]int64{"vision": min(v.Support, e.Seconds)}
	return e
}

// Same-name guesses remained overconfident even after a group check in the
// synthetic benchmark. Also check excluded projects without sending them.
func uniqueVisionName(projects []Project, name string) bool {
	count := 0
	for _, p := range projects {
		if strings.EqualFold(strings.TrimSpace(p.Name), strings.TrimSpace(name)) {
			count++
		}
	}
	return count == 1
}

func (c visionConfig) candidates(projects []Project) ([]visionCandidate, []string) {
	var items []visionCandidate
	var ids []string
	for _, p := range projects {
		if (c.Unfinished && !p.Completed) || slices.Contains(c.Projects, p.ID) || p.ID != "" && (p.ID == c.Leisure || p.ID == c.Daily) {
			ids = append(ids, p.ID)
			items = append(items, visionCandidate{len(ids), p.Name, p.Group})
		}
	}
	return items, ids
}
