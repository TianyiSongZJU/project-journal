package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"slices"
	"time"
)

func (c *cloudSync) run(ctx context.Context, resolve, trigger string) {
	if c.dav == nil || c.paused {
		return
	}
	c.lastRun = time.Now()
	c.message = ""
	if c.a.store.indicator.version() != c.sent {
		c.a.store.indicator.transfer()
	}
	up, down := c.dav.usage.totals()
	e := c.sync(ctx, resolve)
	if saveErr := c.recordCheck(trigger, up, down, e); saveErr != nil && e == nil {
		c.message = "本机同步统计未能保存"
	}
	if e != nil {
		c.message = e.Error()
	}
	c.report(e)
}

const cloudCheckInterval = 5 * time.Minute

func (c *cloudSync) autoDue(at time.Time) bool {
	u := &c.dav.usage
	return u.Up < 350000000 || u.Month != at.Format("2006-01") || at.Sub(c.lastRun) >= 15*time.Minute
}

// Manual runs affect the upload cooldown, but never reset the periodic ticker.
func (c *cloudSync) nextAutoSync(now time.Time) int64 {
	if c.autoEpoch.IsZero() || c.paused || c.dav == nil || c.pending != nil {
		return 0
	}
	next := now.Add(cloudCheckInterval - now.Sub(c.autoEpoch)%cloudCheckInterval)
	for !c.autoDue(next) {
		next = next.Add(cloudCheckInterval)
	}
	return next.Unix()
}

func (c *cloudSync) start() func() {
	c.autoEpoch = time.Now()
	ticker := time.NewTicker(cloudCheckInterval)
	c.report(nil)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer ticker.Stop()
		trigger := "启动"
		for {
			c.mu.Lock()
			if c.dav != nil && c.autoDue(time.Now()) {
				c.run(ctx, "", trigger)
			}
			c.mu.Unlock()
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				trigger = "自动"
			}
		}
	}()
	return func() {
		cancel()
		select {
		case <-done:
		case <-time.After(time.Second):
			return
		}
		if !c.mu.TryLock() {
			return
		}
		defer c.mu.Unlock()
		timeout, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		if c.pending == nil {
			c.run(timeout, "", "退出")
		}
	}
}
func (c *cloudSync) handle(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	var in struct {
		Action, Revision, Resolve, Archive string
		Auth                               cloudAuth
		Create                             bool
	}
	if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in) != nil {
		w.WriteHeader(400)
		return
	}
	if in.Action == "status" && !c.mu.TryLock() {
		json.NewEncoder(w).Encode(map[string]bool{"Busy": true})
		return
	}
	if in.Action != "status" {
		c.mu.Lock()
	}
	defer c.mu.Unlock()
	ctx := r.Context()
	out := map[string]any{}
	var e error
	switch in.Action {
	case "configure":
		e = c.configure(ctx, in.Auth, in.Create)
		if e == nil {
			c.run(ctx, "", "连接")
		}
	case "details":
		if c.dav != nil {
			usage := c.dav.usage
			now := time.Now()
			usage.rollMonth(now)
			up, down := usage.totals()
			json.NewEncoder(w).Encode(map[string]any{"Up": usage.Up, "Down": usage.Down, "TotalUp": up, "TotalDown": down, "Recent": usage.Recent, "LastSuccess": usage.LastSuccess, "Paused": c.paused, "NextSync": c.nextAutoSync(now)})
			return
		}
		e = errors.New("尚未连接坚果云")
	case "status":
	case "pause":
		e = atomicWrite(c.path("paused"), []byte("1"))
		if e == nil {
			c.paused = true
			c.report(nil)
			c.pending = nil
		}
	case "resume":
		e = os.Remove(c.path("paused"))
		if os.IsNotExist(e) {
			e = nil
		}
		if e == nil {
			c.paused = false
			c.run(ctx, "", "恢复")
		}
	case "sync":
		if c.dav != nil && !c.paused {
			c.a.store.indicator.transfer()
		}
		c.run(ctx, in.Resolve, "手动")
	case "key":
		if c.dav != nil {
			out["Key"] = c.dav.auth.Key
		}
	case "archives", "restore":
		if c.dav == nil || c.paused {
			e = errors.New("请先连接坚果云")
			break
		}
		archives := []string{}
		for slot := range 2 {
			h, err := c.dav.head(ctx, slot)
			if errors.Is(err, missingCloud) {
				continue
			}
			if err != nil {
				e = err
				break
			}
			for k, hash := range h.Archives {
				label := []string{"Mac · ", "Windows · "}[slot] + k
				archives = append(archives, label)
				if in.Action == "restore" && in.Archive == label {
					book, err := c.dav.layer(ctx, slot, 0, archiveLayer(k, hash))
					if err == nil {
						_, err = c.copyForReview(book, "坚果云历史")
					}
					if err != nil {
						e = err
					} else {
						out["Copied"] = true
					}
				}
			}
		}
		slices.Sort(archives)
		slices.Reverse(archives)
		out["Archives"] = archives
	case "apply":
		p := c.pending
		if p == nil || p.rev != in.Revision || c.paused {
			e = errConflict
			break
		}
		e = c.apply(p)
		c.pending = nil
		if e == nil {
			out["Applied"] = true
			c.a.store.indicator.transfer()
			go func() { c.mu.Lock(); defer c.mu.Unlock(); c.run(context.Background(), "", "合并") }()
		}
	default:
		w.WriteHeader(400)
		return
	}
	out["Configured"] = c.dav != nil
	out["Paused"] = c.paused
	out["Last"] = c.last
	out["Message"] = c.message
	out["Conflict"] = c.conflict
	if c.dav != nil {
		out["Email"] = c.dav.auth.Email
		out["Up"] = c.dav.usage.Up
		out["Down"] = c.dav.usage.Down
	}
	if c.pending != nil {
		out["Pending"] = c.pending.rev
	}
	if e != nil {
		out["Error"] = e.Error()
	}
	json.NewEncoder(w).Encode(out)
}
