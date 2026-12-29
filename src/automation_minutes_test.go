package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestMinuteAppSwitchesAndIdle(t *testing.T) {
	a, _, _, _ := autoFixture(t)
	a.config.Activity = true
	a.config.IdleMinutes = 1
	base := time.Date(2026, 12, 28, 23, 59, 0, 0, time.Local)
	sample := func(at time.Duration, id, app string, idle float64) {
		a.ingestActivity(AutoActivity{At: base.Add(at).Format(time.RFC3339Nano), App: app, JournalProject: id, Title: "do-not-persist", IdleSeconds: idle})
	}
	sample(0, "a", "项目手记", 0)
	sample(20400*time.Millisecond, "b", "项目手记", 0)
	sample(49500*time.Millisecond, "a", "项目手记", 0)
	sample(75*time.Second, "invalid", "Word", 0)
	sample(115*time.Second, "invalid", "Word", 30)
	sample(160*time.Second, "invalid", "Word", 75)
	if err := a.flush(); err != nil {
		t.Fatal(err)
	}
	totals := map[string]int64{}
	for _, e := range a.logs()[0].Evidence {
		if e.Kind != "activity" {
			continue
		}
		var seconds int64
		for _, n := range e.MinuteSeconds {
			seconds += n
		}
		if seconds != e.Seconds || len(e.MinuteSeconds) != 15 || len(e.CellSeconds) != 3 {
			t.Fatal(e)
		}
		totals[e.ProjectID] += seconds
		if e.App == "Word" && e.ProjectID != "" {
			t.Fatal("foreign project")
		}
		if e.ProjectID != "" && e.Attribution["journal"] != seconds {
			t.Fatal("direct time lost")
		}
	}
	if totals["a"] != 46 || totals["b"] != 29 || totals[""] != 10 {
		t.Fatal(totals)
	}
	if len(a.log.AppUsage["2026-12-29/idle"].Idle) == 0 {
		t.Fatal("idle mask missing")
	}
	raw, _ := json.Marshal(a.log.AppUsage)
	if strings.Contains(string(raw), "do-not-persist") {
		t.Fatal("title leaked")
	}
}
func TestMinuteSummaryCloudRoundTrip(t *testing.T) {
	log := emptyAutoLog("mac", "Mac")
	const bucket int64 = 1800000000
	when := time.Unix(bucket, 0).Format(time.DateOnly)
	parts := make([]byte, 15)
	parts[0] = 60
	parts[1] = 35
	log.AppUsage["sample"] = AutoAppUsage{App: "Editor", Date: when, Slots: map[int64]int64{bucket: 95}, Parts: map[int64][]byte{bucket: parts}}
	votes := visionState{Votes: map[string]visionVote{}}
	votes.vote(bucket+10, "Editor", "a", 90, 93)
	logs := []AutoLog{log}
	attachMinuteMatches(logs, "other", votes.Votes)
	if len(log.AppUsage["sample"].Matches) > 0 {
		t.Fatal("modified another device")
	}
	attachMinuteMatches(logs, "mac", votes.Votes)
	book := cloudRecords(emptyState(), logs)
	_, out, err := book.unpack()
	if err != nil {
		t.Fatal(err)
	}
	u := out["mac"].AppUsage["sample"]
	if !validMinutes(u.Parts[bucket], 95) || u.Matches[bucket][0].Minutes[0].Confidence != 93 {
		t.Fatal(u)
	}
	if validMinutes([]byte{60}, 60) || validMinutes(parts, 90) {
		t.Fatal("malformed minute row")
	}
	st := State{TimelineDays: map[string]TimelineDay{when: {Dismissed: []TimelineDismissal{{Start: 1, End: 3}}}}}
	heads := [2]cloudHead{{Seq: 1, Format: 3}, {Seq: 1, Format: 2}}
	if requireFineTimelinePeers(st, heads, 0) == nil {
		t.Fatal("old reader accepted minutes")
	}
	heads[1].Format = 3
	if err := requireFineTimelinePeers(st, heads, 0); err != nil {
		t.Fatal(err)
	}
}
func TestMinuteGroupDismissal(t *testing.T) {
	a, _, rev, _ := autoFixture(t)
	req := TimelineDismissalRequest{Revision: rev, Date: "2026-10-23", Ranges: []TimelineDismissal{{Start: 540, End: 542, ProjectID: "a"}, {Start: 544, End: 548, ProjectID: "b"}}}
	st, rev, err := a.saveTimelineDismissal(req)
	if err != nil || len(st.TimelineDays[req.Date].Dismissed) != 2 {
		t.Fatal(err)
	}
	req.Revision = rev
	req.Restore = true
	req.Ranges = req.Ranges[:1]
	st, _, err = a.saveTimelineDismissal(req)
	if err != nil || len(st.TimelineDays[req.Date].Dismissed) != 1 || st.TimelineDays[req.Date].Dismissed[0].ProjectID != "b" {
		t.Fatal(err)
	}
}

func TestIdleAtStartupDoesNotBackfill(t *testing.T) {
	a, _, _, _ := autoFixture(t)
	a.config.Activity = true
	a.config.IdleMinutes = 1
	base := time.Date(2026, 12, 29, 9, 0, 0, 0, time.Local)
	for i := 0; i <= 1; i++ {
		a.ingestActivity(AutoActivity{At: base.Add(time.Duration(i) * time.Minute).Format(time.RFC3339Nano), App: "Editor", IdleSeconds: float64(86400 + i*60)})
	}
	if len(a.log.AppUsage) != 1 || a.log.AppUsage["2026-12-29/idle"].Idle[base.Unix()] != 1 {
		t.Fatal("idle before collector startup", a.log.AppUsage)
	}
}
