package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"os/exec"
	"testing"
	"time"
)

func testQuarter(t *testing.T) (*AutoCollector, time.Time, string) {
	t.Helper()
	a, _, rev, _ := autoFixture(t)
	a.config.Activity = true
	a.config.SuggestionRules = map[string]bool{"autoStrong": true}
	start := time.Date(2026, 12, 28, 23, 45, 0, 0, time.Local)
	a.quarters.reset(start)
	return a, start, rev
}

func TestQuarterClockRulesAndRollover(t *testing.T) {
	a, start, _ := testQuarter(t)
	if quarterDelay(a.config) != 26*time.Minute {
		t.Fatal("missing lookahead")
	}
	if automaticEnabled(AutoConfig{Enabled: true, Activity: true}) {
		t.Fatal("opt-in required")
	}
	a.quarters.reset(start.Add(time.Second))
	if !a.quarters.next.Equal(start.Add(15 * time.Minute)) {
		t.Fatal("partial quarter included")
	}
	a.quarters.reset(start)
	for i := 0; i < 96; i++ {
		from := start.Add(time.Duration(i) * 15 * time.Minute)
		now := from.Add(41 * time.Minute)
		if _, ok := a.dueLocked(now.Add(-time.Second), a.config, ""); ok {
			t.Fatal("early", i)
		}
		w, ok := a.dueLocked(now, a.config, "")
		if !ok || w.Date != from.Format(time.DateOnly) || w.Start != from.Hour()*60+from.Minute() || w.End != w.Start+15 {
			t.Fatal(i, w)
		}
		if job, err := a.prepareQuarter(now, true); err != nil || job != nil {
			t.Fatal("empty quarter launched engine", err)
		}
		if !a.quarters.next.Equal(from.Add(15 * time.Minute)) {
			t.Fatal("clock drift", i)
		}
	}
	a.config.SuggestionRules["files"] = false
	if quarterDelay(a.config) != 11*time.Minute {
		t.Fatal("files off")
	}
	a.config.SuggestionRules["vision"] = false
	a.config.SuggestionRules["crossApp"] = false
	if quarterDelay(a.config) != 6*time.Minute {
		t.Fatal("idle only")
	}
	a.config.Enabled = false
	if _, ok := a.dueLocked(start.Add(48*time.Hour), a.config, ""); ok {
		t.Fatal("disabled")
	}
	a.config.Enabled = true
	a.config.Activity = false
	if _, ok := a.dueLocked(start.Add(48*time.Hour), a.config, ""); ok {
		t.Fatal("paused")
	}
}

func TestQuarterLiveSamplesAndEmbeddedEngine(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("requires node to run the native classifier")
	}
	a, start, rev := testQuarter(t)
	date := start.Format(time.DateOnly)
	st, _, err := a.store.read()
	if err != nil {
		t.Fatal(err)
	}
	st.Entries = []Entry{{ProjectID: "p1", Date: date, Kind: "hours", Hours: 2, Note: "保留"}}
	rev, err = a.store.save(st, rev)
	if err != nil {
		t.Fatal(err)
	}
	_, rev, err = a.saveTimelineDismissal(TimelineDismissalRequest{Date: date, Revision: rev, ProjectID: "p1", Start: 1428, End: 1429})
	if err != nil {
		t.Fatal(err)
	}
	manual := TimelineBlock{ID: "manual", Start: 1425, End: 1427, ProjectID: "p1"}
	_, _, err = a.saveTimeline(TimelineRequest{Revision: rev, Date: date, Blocks: []TimelineBlock{manual}, Apply: true})
	if err != nil {
		t.Fatal(err)
	}
	// Sample each minute on both sides of midnight. Minutes 6–8 are locked,
	// 9–14 are unrelated, 15–29 are a second project-journal session.
	for i := 0; i <= 56; i++ {
		v := AutoActivity{At: start.Add(time.Duration(i) * time.Minute).Format(time.RFC3339), App: "项目手记", JournalProject: "p1"}
		if i >= 6 && i < 9 || i >= 30 {
			v.Paused = true
		}
		if i >= 9 && i < 15 {
			v.App = "Other"
		}
		a.ingestActivity(v)
		if i != 41 && i != 56 {
			continue
		}
		now := start.Add(time.Duration(i) * time.Minute)
		job, err := a.prepareQuarter(now, true)
		if err != nil || job == nil {
			t.Fatal(i, err)
		}
		raw, err := json.Marshal(job)
		if err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(node, "-e", `const j=JSON.parse(require("node:fs").readFileSync(0,"utf8"));process.stdout.write(JSON.stringify(require("node:vm").runInNewContext(j.engine+"\nquarterDecision(job)",{job:j})))`)
		cmd.Stdin = bytes.NewReader(raw)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatal(err, string(out))
		}
		var update quarterResult
		if err = json.Unmarshal(out, &update); err != nil {
			t.Fatal(err)
		}
		saved, err := a.finishQuarter(now, update)
		if err != nil || saved == nil {
			t.Fatal(update, err)
		}
		if _, err = a.finishQuarter(now, update); !errors.Is(err, errConflict) {
			t.Fatal("replayed")
		}
		if i == 41 {
			if update.End != 1440 || len(update.Additions) != 2 || saved.State.Entries[0].Hours != 2+5.0/60 || saved.State.Entries[0].Note != "保留" {
				t.Fatal(update, saved.State.Entries)
			}
			d := saved.State.TimelineDays[date]
			if len(d.Dismissed) != 1 || d.Applied[0] != manual {
				t.Fatal(d)
			}
			restored, _, err := a.store.restoreHistory(saved.Revision, saved.State.History.Cursor-1)
			if err != nil || len(restored.TimelineDays[date].Applied) != 1 {
				t.Fatal(err)
			}
			if j, err := a.prepareQuarter(now.Add(time.Minute), true); err != nil || j != nil {
				t.Fatal("undo repeated", err)
			}
		} else if update.Start != 0 || update.Date == date || len(update.Additions) != 1 || update.Additions[0].End != 15 || len(saved.State.TimelineDays[date].Applied) != 1 {
			t.Fatal(update)
		}
	}
}

func TestQuarterGuards(t *testing.T) {
	a, start, rev := testQuarter(t)
	now := start.Add(41 * time.Minute)
	w, _ := a.dueLocked(now, a.config, a.configRev)
	w.Revision = rev
	check := func(name string, result quarterResult) {
		t.Helper()
		if saved, err := a.finishQuarter(now, result); err == nil || saved != nil || a.quarters.next != start {
			t.Fatal(name, err)
		}
	}
	b := quarterAddition{1425, 1430, "p1", "strong"}
	result := quarterResult{w, []quarterAddition{b}}
	stale := result
	stale.ConfigRevision = "outdated"
	check("config", stale)
	stale = result
	stale.Revision = "outdated"
	check("store", stale)
	check("missing result", quarterResult{w, nil})
	check("overlap", quarterResult{w, []quarterAddition{b, b}})
	for _, bad := range []quarterAddition{{1424, 1430, "p1", "strong"}, {1425, 1441, "p1", "strong"}, {1425, 1430, "p1", "medium"}, {1425, 1430, "p1", "low"}, {1425, 1430, "gone", "strong"}} {
		check("range or confidence", quarterResult{w, []quarterAddition{bad}})
	}
	_, next, err := a.saveTimelineDismissal(TimelineDismissalRequest{Date: w.Date, Revision: rev, ProjectID: "p1", Start: 1428, End: 1429})
	if err != nil {
		t.Fatal(err)
	}
	result.Revision = next
	check("dismissed", result)
	_, next, err = a.saveTimeline(TimelineRequest{Revision: next, Date: w.Date, Blocks: []TimelineBlock{{ID: "draft", Start: 1435, End: 1440, ProjectID: "p1"}}})
	if err != nil {
		t.Fatal(err)
	}
	result.Revision = next
	if saved, err := a.finishQuarter(now, result); err != nil || saved != nil {
		t.Fatal("confirmed a draft", err)
	}
}
