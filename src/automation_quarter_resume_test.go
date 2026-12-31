package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func seedQuarterSettings(t *testing.T, a *AutoCollector, since time.Time) {
	t.Helper()
	a.config.FileGapMinutes = 60
	a.config.SuggestionRules["autoMedium"] = true
	b, err := json.MarshalIndent(a.config, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(a.home, "自动记录设置.json")
	if err = atomicWrite(p, b); err != nil {
		t.Fatal(err)
	}
	if err = os.Chtimes(p, since, since); err != nil {
		t.Fatal(err)
	}
	a.configRev = revision(b)
}

func reopenQuarter(t *testing.T, a *AutoCollector) *AutoCollector {
	t.Helper()
	a.close()
	b, err := newAutoCollector(a.store, a.home)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(b.close)
	return b
}

func TestQuarterRestartBacklog(t *testing.T) {
	a, _, _ := testQuarter(t)
	day := time.Now().AddDate(0, 0, -4)
	start := time.Date(day.Year(), day.Month(), day.Day(), 23, 45, 0, 0, time.Local)
	seedQuarterSettings(t, a, start.Add(-time.Hour))
	a.quarters.reset(start)
	if err := a.persistQuarterLocked(); err != nil {
		t.Fatal(err)
	}
	for i := 0; i <= 30; i++ {
		a.ingestActivity(AutoActivity{At: start.Add(time.Duration(i) * time.Minute).Format(time.RFC3339), App: "项目手记", JournalProject: "p1"})
	}
	a = reopenQuarter(t, a)
	if !a.quarters.next.Equal(start) || quarterDelay(a.config) != 71*time.Minute {
		t.Fatal(a.quarters.next, quarterDelay(a.config))
	}
	due := start.Add(86 * time.Minute)
	if job, err := a.prepareQuarter(due.Add(-time.Second), false); err != nil || job != nil {
		t.Fatal("early", err)
	}
	job, err := a.prepareQuarter(due, false)
	if err != nil || job == nil || job["start"] != 1425 {
		t.Fatal("missing pending job", err)
	}
	// Exit in the middle of classification. Reopen several days later.
	a = reopenQuarter(t, a)
	now := time.Now()
	job, err = a.prepareQuarter(now, true)
	if err != nil || job == nil || job["start"] != 1425 || job["date"] != start.Format(time.DateOnly) {
		t.Fatal("dispatched job skipped", err)
	}
	w, _ := a.dueLocked(now, a.config, a.configRev)
	w.Revision = job["revision"].(string)
	result := quarterResult{w, []quarterAddition{{1425, 1430, "p1", "medium"}}}
	saved, err := a.finishQuarter(now, result)
	if err != nil || saved == nil {
		t.Fatal(err)
	}
	a = reopenQuarter(t, a)
	if !a.quarters.next.Equal(start.Add(15 * time.Minute)) {
		t.Fatal("did not resume at midnight", a.quarters.next)
	}
	if _, err := a.finishQuarter(now, result); err == nil {
		t.Fatal("replayed")
	}
	if _, _, err := a.store.restoreHistory(saved.Revision, saved.State.History.Cursor-1); err != nil {
		t.Fatal(err)
	}
	a = reopenQuarter(t, a)
	job, err = a.prepareQuarter(now, false)
	if err != nil || job == nil || job["start"] != 0 || job["date"] == w.Date {
		t.Fatal("undo replayed or next quarter missing", err)
	}
	w, _ = a.dueLocked(now, a.config, a.configRev)
	w.Revision = job["revision"].(string)
	if saved, err := a.finishQuarter(now, quarterResult{w, []quarterAddition{}}); err != nil || saved != nil {
		t.Fatal("empty verdict", err)
	}
	a = reopenQuarter(t, a)
	if !a.quarters.next.Equal(start.Add(30 * time.Minute)) {
		t.Fatal("empty decision replayed", a.quarters.next)
	}
	if job, err = a.prepareQuarter(now, false); job != nil || err != nil {
		t.Fatal("empty day", err)
	}
	a = reopenQuarter(t, a)
	if !a.quarters.next.Equal(start.Add(24*time.Hour + 15*time.Minute)) {
		t.Fatal("empty stretch not saved", a.quarters.next)
	}
}

func TestQuarterUpgradeAndPause(t *testing.T) {
	a, _, _ := testQuarter(t)
	now := time.Date(2026, 12, 30, 12, 20, 0, 0, time.Local)
	seedQuarterSettings(t, a, now.Add(-24*time.Hour))
	if err := a.resumeQuarters(now); err != nil {
		t.Fatal(err)
	}
	want := now.Add(-80 * time.Minute)
	if !a.quarters.next.Equal(want) {
		t.Fatal("first run should pick 11:00, still waiting", a.quarters.next)
	}
	if err := a.resumeQuarters(now.Add(48 * time.Hour)); err != nil || !a.quarters.next.Equal(want) {
		t.Fatal("lost backlog", err, a.quarters.next)
	}
	c := a.config
	c.DeviceName = "改名"
	if err := a.saveConfig(c, a.configRev); err != nil {
		t.Fatal(err)
	}
	if err := a.resumeQuarters(now.Add(48 * time.Hour)); err != nil || !a.quarters.next.Equal(want) {
		t.Fatal("unrelated settings change", err, a.quarters.next)
	}
	c.Activity = false
	if err := a.saveConfig(c, a.configRev); err != nil {
		t.Fatal(err)
	}
	if _, ok := a.dueLocked(now.Add(48*time.Hour), c, a.configRev); ok {
		t.Fatal("pause ignored")
	}
	c.Activity = true
	if err := a.saveConfig(c, a.configRev); err != nil {
		t.Fatal(err)
	}
	next := a.quarters.next
	a = reopenQuarter(t, a)
	if !a.quarters.next.Equal(next) || next.Before(time.Now().Truncate(time.Minute)) {
		t.Fatal("pause was backfilled", next, a.quarters.next)
	}
}

func TestQuarterUpgradeRespectsRecentOptIn(t *testing.T) {
	a, _, _ := testQuarter(t)
	now := time.Date(2026, 12, 30, 12, 20, 0, 0, time.Local)
	seedQuarterSettings(t, a, now.Add(-13*time.Minute))
	if err := a.resumeQuarters(now); err != nil || !a.quarters.next.Equal(now.Add(-5*time.Minute)) {
		t.Fatal("included a partial quarter before opt-in", err, a.quarters.next)
	}
}
