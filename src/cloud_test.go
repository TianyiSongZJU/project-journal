package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type memoryDAV http.HandlerFunc

func (m memoryDAV) RoundTrip(r *http.Request) (*http.Response, error) {
	w := httptest.NewRecorder()
	m(w, r)
	return w.Result(), nil
}
func TestCloudPair(t *testing.T) {
	var mu sync.Mutex
	files := map[string]string{}
	fail := false
	srv := memoryDAV(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		n := strings.TrimPrefix(r.URL.Path, "/")
		switch r.Method {
		case "MKCOL":
			w.WriteHeader(201)
		case "PUT":
			if fail && n == headName(0) {
				w.WriteHeader(503)
				return
			}
			b := new(strings.Builder)
			_, _ = io.Copy(b, r.Body)
			files[n] = b.String()
		case "DELETE":
			delete(files, n)
		default:
			v, ok := files[n]
			if !ok {
				w.WriteHeader(404)
				return
			}
			w.Write([]byte(v))
		}
	})
	key := randomKey()
	device := func(i int) *cloudSync {
		root := t.TempDir()
		s := &Store{dir: root}
		if e := ensureStorageLayout(root); e != nil {
			t.Fatal(e)
		}
		home := t.TempDir()
		id := []string{"mac", "win"}[i]
		a := &AutoCollector{store: s, home: home, log: emptyAutoLog(id, id)}
		d, e := newDAV(home, cloudAuth{Key: key})
		if e != nil {
			t.Fatal(e)
		}
		d.root = "https://example.invalid/"
		d.client.Transport = srv
		return &cloudSync{dav: d, a: a, id: id, slot: i, home: home}
	}
	a, b := device(0), device(1)
	ctx := context.Background()
	runDevice := func(t *testing.T, c *cloudSync) {
		t.Helper()
		for range 3 {
			if e := c.sync(ctx, ""); e != nil {
				t.Fatal(e)
			}
			if c.pending == nil {
				return
			}
			if e := c.apply(c.pending); e != nil {
				t.Fatal(e)
			}
		}
		t.Fatal("pending loop")
	}
	run := func(c *cloudSync) { runDevice(t, c) }
	edit := func(c *cloudSync, fn func(*State)) {
		s := c.a.store
		st, r, e := s.read()
		if e != nil {
			t.Fatal(e)
		}
		fn(&st)
		if _, e = s.save(st, r); e != nil {
			t.Fatal(e)
		}
	}
	edit(a, func(st *State) {
		st.Projects = []Project{{ID: "p", Name: "test", Color: "#123456", Note: "private note"}}
	})
	a.a.log.AppUsage["app"] = AutoAppUsage{Date: "2026-12-14", App: "app", Slots: map[int64]int64{1800000000: 15}}
	run(a)
	run(b)
	run(a)
	if len(b.a.logs()) != 2 {
		t.Fatal("missing activity")
	}
	t.Run("foreign activity is read only", func(t *testing.T) {
		// Simulate an external folder sync changing our local copy of Mac activity.
		foreign := emptyAutoLog("mac", "mac")
		foreign.Evidence["foreign-only"] = AutoEvidence{ID: "foreign-only", Date: "2026-12-14", Kind: "file", Name: "must not publish"}
		path := storagePath(b.a.store.dir, "自动记录", "mac", "2026-12.json")
		os.MkdirAll(filepath.Dir(path), 0700)
		raw, e := diskJSON(foreign)
		if e != nil {
			t.Fatal(e)
		}
		if e = os.WriteFile(path, raw, 0600); e != nil {
			t.Fatal(e)
		}
		runDevice(t, b)
		progress, e := b.local()
		if e != nil {
			t.Fatal(e)
		}
		if _, ok := progress.Book["log/mac/e/foreign-only"]; ok {
			t.Fatal("published another device's local file changes")
		}
		after, e := os.ReadFile(path)
		if e != nil || string(after) != string(raw) {
			t.Fatal("cloud sync rewrote foreign shared file")
		}
	})
	t.Run("encrypted image on demand", func(t *testing.T) {
		data := []byte("\x89PNG\r\n\x1a\nprivate image payload")
		name := revision(data) + ".png"
		dir := filepath.Join(a.a.store.dir, "images")
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
		runDevice(t, a)
		runDevice(t, b)
		blob := files[imagePath(name)]
		if blob == "" || strings.Contains(blob, "private image payload") {
			t.Fatal("missing or unencrypted image")
		}
		path := filepath.Join(b.a.store.dir, "images", name)
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatal("image fetched before requested")
		}
		if err := b.fetchImage(ctx, name); err != nil {
			t.Fatal(err)
		}
		if got, err := os.ReadFile(path); err != nil || revision(got) != revision(data) {
			t.Fatal("image mismatch", err)
		}
	})
	before := maps.Clone(files)
	run(a)
	run(b)
	if !maps.Equal(files, before) {
		t.Fatal("idle sync rewrote files")
	}
	for _, v := range files {
		if strings.Contains(v, "private note") {
			t.Fatal("plaintext")
		}
	}
	edit(a, func(s *State) { s.Projects[0].Note = "changed" })
	edit(b, func(s *State) { s.Entries = []Entry{{ProjectID: "p", Date: "2026-12-14", Kind: "hours", Hours: 2}} })
	fail = true
	if a.sync(ctx, "") == nil {
		t.Fatal("interrupted head accepted")
	}
	fail = false
	run(a)
	run(b)
	run(a)
	st, _, _ := a.a.store.read()
	if len(st.Entries) != 1 || st.Projects[0].Note != "changed" {
		t.Fatal(st)
	}
	edit(a, func(s *State) { s.Projects[0].Note = "one" })
	edit(b, func(s *State) { s.Projects[0].Note = "two" })
	run(a)
	if b.sync(ctx, "") == nil || len(b.a.store.syncCopies()) != 1 {
		t.Fatal("missing conflict")
	}
	if e := b.sync(ctx, b.conflict); e != nil {
		t.Fatal(e)
	}
	run(b)
	run(a)
	st, _, _ = a.a.store.read()
	if st.Projects[0].Note != "two" {
		t.Fatal("resolve")
	}
	edit(a, func(s *State) { s.Entries = nil })
	run(a)
	// Keep Windows offline across snapshot rotation and cleanup.
	h, e := a.dav.head(ctx, 0)
	if e != nil {
		t.Fatal(e)
	}
	book, e := a.dav.readBook(ctx, 0, h)
	if e != nil {
		t.Fatal(e)
	}
	for _, delta := range []time.Duration{time.Hour, 24 * time.Hour, 8 * 24 * time.Hour, 110 * 24 * time.Hour, 191 * 24 * time.Hour} {
		previous := h
		h, e = a.dav.publish(ctx, 0, a.id, h, book, time.Now().Add(delta))
		if e != nil {
			t.Fatal(e)
		}
		a.dav.cleanup(ctx, 0, previous, h)
		got, e := a.dav.readBook(ctx, 0, h)
		if e != nil || !maps.Equal(got, book) {
			t.Fatal("bad snapshot", e)
		}
	}
	if len(h.Archives) < 3 {
		t.Fatal("retention")
	}
	run(b)
	run(a)
	run(b)
	for _, device := range []*cloudSync{a, b} {
		st, _, err := device.a.store.read()
		if err != nil || len(st.Entries) != 0 {
			t.Fatal("deleted entry returned after 191 days offline", err)
		}
	}
	wrong := device(0)
	wrong.dav, _ = newDAV(wrong.home, cloudAuth{Key: randomKey()})
	wrong.dav.root = "https://example.invalid/"
	wrong.dav.client.Transport = srv
	if wrong.sync(ctx, "") == nil {
		t.Fatal("wrong key")
	}
	data := []byte("image-test")
	name := revision(data) + ".png"
	os.MkdirAll(filepath.Join(a.a.store.dir, "images"), 0700)
	os.WriteFile(filepath.Join(a.a.store.dir, "images", name), data, 0600)
	run(a)
	if e = b.fetchImage(ctx, name); e != nil {
		t.Fatal(e)
	}
}

func TestCloudTimelineFormatCompatibility(t *testing.T) {
	var old cloudHead
	if err := json.Unmarshal([]byte(`{"Version":1,"Device":"mac","Seq":1,"Layers":[{"Period":"2026-12","Hash":"abc"}]}`), &old); err != nil {
		t.Fatal(err)
	}
	if old.Format != 0 {
		t.Fatalf("legacy manifest unexpectedly has format %d", old.Format)
	}
	if !hasFineTimeline(State{TimelineDays: map[string]TimelineDay{"2026-12-14": {
		Blocks: []TimelineBlock{{ID: "x", Start: 5, End: 10}},
	}}}) {
		t.Fatal("five-minute boundary was not detected")
	}
	if hasFineTimeline(State{TimelineDays: map[string]TimelineDay{"2026-12-14": {
		Blocks:  []TimelineBlock{{ID: "x", Start: 0, End: 15}},
		Applied: []TimelineBlock{{ID: "x", Start: 0, End: 15}},
	}}}) {
		t.Fatal("15-minute timeline was classified as fine")
	}
	if !hasFineTimeline(State{TimelineDays: map[string]TimelineDay{"2026-12-14": {
		Dismissed: []TimelineDismissal{{Start: 15, End: 20}},
	}}}) {
		t.Fatal("fine dismissal was not detected")
	}
	many := make([]TimelineBlock, 97)
	for i := range many {
		many[i] = TimelineBlock{ID: fmt.Sprintf("x%d", i), Start: i * 15, End: i*15 + 15}
	}
	if !hasFineTimeline(State{TimelineDays: map[string]TimelineDay{"2026-12-14": {Blocks: many}}}) {
		t.Fatal("large timeline was not detected")
	}
	if err := requireFineTimelinePeers(State{TimelineDays: map[string]TimelineDay{"2026-12-14": {
		Blocks: []TimelineBlock{{ID: "x", Start: 5, End: 10}},
	}}}, [2]cloudHead{{Seq: 1, Format: cloudFormatFineTimeline}, {Seq: 1}}, 0); !errors.Is(err, errCloudFineTimelineBlocked) {
		t.Fatalf("legacy peer did not block fine timeline: %v", err)
	}
	if err := requireFineTimelinePeers(State{TimelineDays: map[string]TimelineDay{"2026-12-14": {
		Blocks: []TimelineBlock{{ID: "x", Start: 5, End: 10}},
	}}}, [2]cloudHead{{Seq: 1, Format: cloudFormatFineTimeline}, {Seq: 1, Format: cloudFormatFineTimeline}}, 0); err != nil {
		t.Fatalf("fine peers blocked compatible timeline: %v", err)
	}
}

func TestCloudReinstallPreservesUntrackedLocalEdit(t *testing.T) {
	local := cloudBook{"week/2026-12-14": {Value: "local", Clock: [2]uint64{1, 0}}}
	old := cloudBook{"week/2026-12-14": {Value: "remote", Clock: [2]uint64{4, 1}}}
	_, conflict := cloudMerge(local, old, 0, "mac", "mac", false, true)
	if !conflict {
		t.Fatal("old checkpoint overwrote untracked local change")
	}
}

func TestCloudMeter(t *testing.T) {
	d, e := newDAV(t.TempDir(), cloudAuth{Key: randomKey()})
	if e != nil {
		t.Fatal(e)
	}
	if d.meter(440000001, 0, true) == nil {
		t.Fatal("upload budget")
	}
	d.usage.Requests = make([]int64, 210)
	for i := range d.usage.Requests {
		d.usage.Requests[i] = time.Now().Unix()
	}
	if d.meter(0, 0, true) == nil {
		t.Fatal("burst limit")
	}
	d.usage.Requests = nil
	d.usage.Down = 1350000000
	if d.meter(0, 0, true) == nil {
		t.Fatal("download budget")
	}
}

func TestCloudIndicatorTracksWritesDuringTransfer(t *testing.T) {
	s := &Store{dir: t.TempDir()}
	c := &cloudSync{a: &AutoCollector{store: s}, dav: &cloudDAV{}, last: "12-14 10:00:00"}
	i := &s.indicator
	check := func(state string) {
		t.Helper()
		if i.view.State != state {
			t.Fatalf("got %q, want %q", i.view.State, state)
		}
	}
	c.report(nil)
	check("synced")
	if _, err := s.save(emptyState(), "new"); err != nil {
		t.Fatal(err)
	}
	check("waiting")
	i.transfer()
	check("syncing")
	captured := i.version()
	i.dirty()
	check("syncing")
	c.sent = captured
	c.report(nil)
	check("waiting")
	c.sent = i.version()
	c.report(nil)
	check("synced")
	c.report(errCloudOffline)
	check("offline")
	c.message = "合并冲突"
	c.report(errConflict)
	check("error")
	c.paused = true
	c.report(nil)
	check("paused")
}

func TestCloudNestedLayout(t *testing.T) {
	ctx := context.Background()
	files := map[string][]byte{}
	server := memoryDAV(func(w http.ResponseWriter, r *http.Request) {
		n := strings.TrimPrefix(r.URL.Path, "/")
		switch r.Method {
		case "MKCOL":
			w.WriteHeader(405)
		case "PUT":
			files[n], _ = io.ReadAll(r.Body)
		case "GET":
			b, ok := files[n]
			if !ok {
				w.WriteHeader(404)
				return
			}
			w.Write(b)
		case "DELETE":
			delete(files, n)
		}
	})
	key := randomKey()
	client := func() *cloudDAV {
		d, e := newDAV(t.TempDir(), cloudAuth{Key: key})
		if e != nil {
			t.Fatal(e)
		}
		d.root = "https://example.invalid/"
		d.client.Transport = server
		return d
	}
	d := client()
	first := time.Date(2026, 12, 14, 9, 0, 0, 0, time.UTC)
	b := cloudChanges(nil, cloudRecords(emptyState(), nil), 0)
	h, e := d.publish(ctx, 0, "mac", cloudHead{}, b, first)
	if e != nil {
		t.Fatal(e)
	}
	if h.Format != cloudFormatFineTimeline {
		t.Fatalf("new manifest format = %d, want %d", h.Format, cloudFormatFineTimeline)
	}
	snap := layerPath(0, 0, h.Layers[0])
	if files["manifest/mac.json.bin"] == nil || files[snap] == nil || !strings.HasPrefix(snap, "snapshots/2026/") {
		t.Fatal("layout")
	}
	for _, n := range []string{headName(0), snap} {
		files[path.Base(n)] = files[n]
		delete(files, n)
	}
	for _, n := range []string{snap, headName(0)} {
		reader := client()
		old, err := reader.head(ctx, 0)
		if err != nil {
			t.Fatal(err)
		}
		got, err := reader.readBook(ctx, 0, old)
		if err != nil || !maps.Equal(got, b) {
			t.Fatal("legacy or partially moved set", err)
		}
		files[n] = files[path.Base(n)]
		delete(files, path.Base(n))
	}
	next, e := d.publish(ctx, 0, "mac", h, b, first.AddDate(0, 4, 0))
	if e != nil {
		t.Fatal(e)
	}
	d.cleanup(ctx, 0, h, next)
	if files[snap] == nil || files["snapshots/2027/"+path.Base(snap)] == nil {
		t.Fatal("cross-year snapshot lost")
	}
	for k, hash := range next.Archives {
		got, e := client().layer(ctx, 0, 0, archiveLayer(k, hash))
		if e != nil || !maps.Equal(got, b) {
			t.Fatal("archive", k, e)
		}
	}
	if imagePath(strings.Repeat("af", 32)+".png") != "images/af/img-"+strings.Repeat("af", 32)+".png.bin" {
		t.Fatal("image shard")
	}
	if layerPath(1, 3, cloudLayer{Hash: "abc"}) != "changes/windows/s1-3-abc.bin" {
		t.Fatal("windows changes")
	}
	for _, bad := range []string{"", "../secret", "a/../b", "a//b", "a/%2e", "/absolute", "a\\b"} {
		if validCloudPath(bad) {
			t.Fatal(bad)
		}
	}
}

func TestCloudStatsRollOverAndPersist(t *testing.T) {
	home := t.TempDir()
	auth := cloudAuth{Key: randomKey()}
	d, e := newDAV(home, auth)
	if e != nil {
		t.Fatal(e)
	}
	d.usage = cloudUsage{Month: "2025-12", Up: 21, Down: 33}
	up, down := d.usage.totals()
	d.usage.rollMonth(time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC))
	if d.usage.Up != 0 || d.usage.Down != 0 {
		t.Fatal("monthly budget not reset")
	}
	d.usage.Up = 70
	d.usage.Down = 190
	c := &cloudSync{dav: d}
	if e = c.recordCheck("启动", up, down, nil); e != nil {
		t.Fatal(e)
	}
	last := d.usage.LastSuccess
	if last == 0 || d.usage.Recent[0].Up != 70 || d.usage.Recent[0].Down != 190 {
		t.Fatal("run traffic")
	}
	for range 13 {
		if e = c.recordCheck("自动", 91, 223, errCloudOffline); e != nil {
			t.Fatal(e)
		}
	}
	loaded, e := newDAV(home, auth)
	if e != nil {
		t.Fatal(e)
	}
	u := loaded.usage
	up, down = u.totals()
	if up != 91 || down != 223 || len(u.Recent) != 12 || u.Recent[0].Result != "离线" || u.LastSuccess != last {
		t.Fatal("stats lost after restart")
	}
}

func TestNextAutoSync(t *testing.T) {
	start := time.Date(2026, 12, 31, 23, 43, 0, 0, time.Local)
	c := &cloudSync{dav: &cloudDAV{}, autoEpoch: start, lastRun: start.Add(2 * time.Minute)}
	check := func(now, want int) {
		t.Helper()
		got := c.nextAutoSync(start.Add(time.Duration(now) * time.Minute))
		if got != start.Add(time.Duration(want)*time.Minute).Unix() {
			t.Fatalf("at +%dm: got %v, want +%dm", now, time.Unix(got, 0), want)
		}
	}
	check(3, 5)
	check(5, 10)
	c.dav.usage = cloudUsage{Month: "2026-12", Up: 350000000}
	c.lastRun = start
	check(3, 15)
	c.lastRun = start.Add(12 * time.Minute)
	check(13, 20) // new month resets the upload threshold
	c.paused = true
	if c.nextAutoSync(start) != 0 {
		t.Fatal("paused sync has no scheduled run")
	}
}
