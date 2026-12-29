package main

import (
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestVisionSupportsWithoutIncreasingHours(t *testing.T) {
	s := visionState{Votes: map[string]visionVote{}}
	e := AutoEvidence{Kind: "activity", App: "Word", BucketStart: 900, Seconds: 490}
	for i := int64(900); i < 1200; i += 60 {
		s.vote(i, "word", "a", 60)
	}
	if visionMatch(e, s.Votes).ProjectID != "" {
		t.Fatal("insufficient evidence")
	}
	s.vote(1200, "word", "a", 60)
	if r := visionMatch(e, s.Votes); r.ProjectID != "a" || r.Seconds != 490 || r.Attribution["vision"] != 300 {
		t.Fatal(r)
	}
	x := e
	x.ProjectID = "existing"
	if visionMatch(x, s.Votes).ProjectID != "existing" {
		t.Fatal("overrode path")
	}
	s.vote(1260, "word", "b", 60)
	if visionMatch(e, s.Votes).ProjectID != "" {
		t.Fatal("ambiguous")
	}
	s.vote(40*86400, "word", "c", 60)
	if len(s.Votes) != 1 {
		t.Fatal("expired evidence")
	}
	if uniqueVisionName([]Project{{Name: "Test"}, {Name: " test"}}, "Test") {
		t.Fatal("duplicate")
	}
}
func TestVisionDisabledAndBudget(t *testing.T) {
	a := AutoCollector{home: t.TempDir(), config: AutoConfig{Enabled: true, Activity: true}}
	if a.visionNative().Enabled {
		t.Fatal("must opt in")
	}
	v := a.visionLocked()
	v.state.Config.Enabled = true
	v.state.Spend = 19.96
	if v.ready() {
		t.Fatal("budget")
	}
	v.state.Spend = 0
	v.next = time.Now().Add(time.Hour)
	if v.ready() {
		t.Fatal("backoff")
	}
	v.Unlock()
	for _, body := range []string{`{"config":{"model":"custom","enabled":true}}`, `{"config":{"model":"qwen3.5-flash","enabled":true,"apps":["browser"],"interval":60,"budget":1,"projects":["a"]}}`} {
		w := httptest.NewRecorder()
		a.handleVision(w, httptest.NewRequest(http.MethodPut, "/api/auto/vision/settings", strings.NewReader(body)))
		if w.Code != 400 {
			t.Fatal(w.Code)
		}
	}
}

func TestVisionImageSettings(t *testing.T) {
	c := visionConfig{Budget: 20, Interval: 60, Model: "qwen3.5-flash"}
	if p := c.policy(true); !c.valid() || p.Quality != 78 || p.MaxWidth != 1440 {
		t.Fatal(p)
	}
	c.Quality = 95
	c.MaxWidth = 2880
	if p := c.policy(true); !c.valid() || p.Quality != 95 || p.MaxWidth != 2880 {
		t.Fatal(p)
	}
	u := visionUsage{Input: 2000, Output: 50}
	if price := visionEstimate(c, "ok", u); price == nil || *price != 0.0005 {
		t.Fatal(price)
	}
	c.Quality = 96
	if c.valid() {
		t.Fatal("quality")
	}
	c.Quality = 40
	c.MaxWidth = 5760
	if c.valid() {
		t.Fatal("dimensions")
	}
	c.Endpoint = "https://example.org"
	if visionEstimate(c, "ok", u) != nil {
		t.Fatal("unknown rates")
	}
}

func TestVisionIntervalAndResourceStats(t *testing.T) {
	c := visionConfig{Budget: 20, Interval: 90, Model: "qwen3.5-flash"}
	if !c.valid() {
		t.Fatal("90 second interval should be valid")
	}
	c.Interval = 1800
	if !c.valid() {
		t.Fatal("30 minute interval should be valid")
	}
	c.Interval = 75
	if !c.valid() {
		t.Fatal("75 seconds is a valid step")
	}
	c.Interval = 76
	if c.valid() {
		t.Fatal("interval must use 15 second steps")
	}
	var stats visionResourceStats
	f := visionFrame{CaptureMs: 20, RSSBytes: 64 << 20, CPUUserMs: 4, CPUSystemMs: 2}
	const day = "2026-12-28"
	for i := 0; i < 201; i++ {
		stats.add(day, f, 300*time.Millisecond)
	}
	if stats.Samples != 201 || stats.CaptureMs != 4020 || stats.ModelMs != 60300 || stats.CPUMs != 1206 || stats.MaxRSSBytes != 64<<20 {
		t.Fatalf("unexpected resource stats: %+v", stats)
	}
	const tomorrow = "2026-12-29"
	if stats.forDay(tomorrow).Samples != 0 {
		t.Fatal("stale stats")
	}
	stats.add(tomorrow, visionFrame{}, time.Second)
	if stats.Samples != 201 {
		t.Fatal("missing diagnostics changed samples")
	}
	f.RSSBytes = 32 << 20
	stats.add(tomorrow, f, time.Second)
	if stats.Samples != 1 || stats.MaxRSSBytes != 32<<20 || stats.ModelMs != 1000 {
		t.Fatal(stats)
	}
}

func TestVisionFiveMinuteCluesAreIndependentOfAccounting(t *testing.T) {
	s := visionState{Votes: map[string]visionVote{}}
	e := AutoEvidence{Kind: "activity", App: "Word", BucketStart: 900, Seconds: 800}
	s.vote(920, "Word", "a", 180)
	s.vote(1199, "Word", "a", 180)
	s.vote(1200, "Word", "b", 180)
	s.vote(1500, "Word", "a", 180)
	s.vote(1545, "Word", "b", 180)
	s.vote(1575, "Word", "", 180)
	s.vote(1605, "Word", "a", 180)
	s.vote(1800, "Word", "b", 180)
	s.vote(1180, "Excel", "other", 180)
	parts := visionClues(e, s.Votes)
	want := []visionClue{
		{Project: "a", Count: 2, First: 21, Last: 300, Minutes: []visionMinute{{At: 0, Project: "a", Count: 1}, {At: 4, Project: "a", Count: 1}}},
		{Project: "b", Count: 1, First: 1, Last: 1, Minutes: []visionMinute{{At: 0, Project: "b", Count: 1}}},
		{Count: 3, Conflict: true, First: 1, Last: 106, Minutes: []visionMinute{{At: 0, Project: "a", Count: 1}, {At: 0, Project: "b", Count: 1}, {At: 1, Project: "a", Count: 1}}},
	}
	if !reflect.DeepEqual(parts, want) {
		t.Fatal(parts)
	}
	s.vote(1610, "Word", "a", 180)
	if !reflect.DeepEqual(parts, want) || visionClues(e, s.Votes)[2].Minutes[2].Count != 2 {
		t.Fatal("minute samples changed a previous snapshot")
	}
	if got := visionMatch(e, s.Votes); got.ProjectID != "" || got.Seconds != 800 || got.Attribution != nil {
		t.Fatal(got)
	}
	e.ProjectID = "old"
	if visionClues(e, s.Votes) != nil {
		t.Fatal("overrode existing evidence")
	}
	e.ProjectID = ""
	if visionClues(e, map[string]visionVote{visionSlot(900, "Word"): {Bucket: 900, Project: "a", Support: 500}}) != nil {
		t.Fatal("invented finer data for an old quarter")
	}
}

func TestVisionSettleSeconds(t *testing.T) {
	a := AutoCollector{home: t.TempDir()}
	if p := a.visionNative(); p.SettleSeconds != 5 || p.Interval != 180 {
		t.Fatal(p)
	}
	c := visionConfig{Model: "qwen3.5-flash", Interval: 60, Budget: 20}
	if !c.valid() || c.policy(true).SettleSeconds != 5 {
		t.Fatal("old config")
	}
	for _, seconds := range []int{1, 5, 25, 60, -1, 61} {
		c.SettleSeconds = seconds
		if c.valid() != (seconds > 0 && seconds <= 60) || c.policy(true).SettleSeconds != seconds {
			t.Fatal(seconds)
		}
	}
}
