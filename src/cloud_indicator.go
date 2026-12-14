package main

import (
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"
)

var errCloudOffline = errors.New("坚果云连接中断，将自动重试")

// Independent from cloudSync.mu so the toolbar can observe an in-flight transfer.
// Only this small, credential-free snapshot is sent to the header.
type cloudDisplay struct {
	State, Last, Message string
}
type cloudIndicator struct {
	mu         sync.Mutex
	generation uint64
	view       cloudDisplay
	changed    chan struct{}
}

func (i *cloudIndicator) setLocked(v cloudDisplay) {
	if i.view == v {
		return
	}
	i.view = v
	if i.changed != nil {
		close(i.changed)
		i.changed = nil
	}
}
func (i *cloudIndicator) dirty() {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.generation++
	if i.view.State == "synced" || i.view.State == "checking" {
		v := i.view
		v.State = "waiting"
		i.setLocked(v)
	}
}
func (i *cloudIndicator) version() uint64 {
	i.mu.Lock()
	defer i.mu.Unlock()
	return i.generation
}
func (i *cloudIndicator) transfer() {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.setLocked(cloudDisplay{State: "syncing", Last: i.view.Last})
}
func (c *cloudSync) report(err error) {
	i := &c.a.store.indicator
	i.mu.Lock()
	defer i.mu.Unlock()
	v := cloudDisplay{Last: c.last, Message: c.message}
	switch {
	case c.paused:
		v.State = "paused"
	case errors.Is(err, errCloudOffline):
		v.State = "offline"
	case c.message != "":
		v.State = "error"
	case c.dav == nil:
		v.State = "disabled"
	case c.pending != nil:
		v.State = "incoming"
	case c.sent != i.generation:
		v.State = "waiting"
	case c.last == "":
		v.State = "checking"
	default:
		v.State = "synced"
	}
	i.setLocked(v)
}
func (i *cloudIndicator) events(w http.ResponseWriter, r *http.Request) {
	f, ok := w.(http.Flusher)
	if !ok || r.Method != http.MethodGet {
		w.WriteHeader(405)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	keepAlive := time.NewTicker(30 * time.Second)
	defer keepAlive.Stop()
	for {
		i.mu.Lock()
		if i.changed == nil {
			i.changed = make(chan struct{})
		}
		view, changed := i.view, i.changed
		i.mu.Unlock()
		if _, e := fmt.Fprintf(w, "data: %s\n\n", encoded(view)); e != nil {
			return
		}
		f.Flush()
		select {
		case <-r.Context().Done():
			return
		case <-changed:
		case <-keepAlive.C:
		}
	}
}
