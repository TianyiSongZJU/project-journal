package main

import (
	"bytes"
	"encoding/json"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestQuarterMacDay(t *testing.T) {
	if os.Getenv("JOURNAL_TEST_JSC") != "1" {
		t.Skip("optional macOS full-day replay")
	}
	dir := t.TempDir()
	host := filepath.Join(dir, "host")
	build := exec.Command("swiftc", "-module-cache-path", filepath.Join(dir, "cache"), "tests/quarter-host.swift", "-o", host)
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatal(err, string(out))
	}
	a, st, rev, _ := autoFixture(t)
	a.config.Activity = true
	a.config.SuggestionRules = map[string]bool{"autoStrong": true, "autoMedium": true}
	st.Entries = nil
	st.Projects = append(st.Projects, Project{ID: "p2", Name: "插图", Color: "#734626"})
	if _, err := a.store.save(st, rev); err != nil {
		t.Fatal(err)
	}
	start := time.Date(2026, 12, 28, 0, 0, 0, 0, time.Local)
	a.quarters.reset(start)
	// One day with four minutes on p2, eight on p1 and three locked per quarter.
	costs := []time.Duration{}
	var total time.Duration
	for i := 0; i <= 1440+26; i++ {
		now := start.Add(time.Duration(i) * time.Minute)
		v := AutoActivity{At: now.Format(time.RFC3339Nano), App: "项目手记", JournalProject: "p1"}
		if i%15 >= 2 && i%15 < 6 {
			v.JournalProject = "p2"
		}
		if i%15 >= 12 {
			v.Paused = true
		}
		a.ingestActivity(v)
		if i < 41 || (i-41)%15 != 0 {
			continue
		}
		begin := time.Now()
		job, err := a.prepareQuarter(now, true)
		if err != nil || job == nil {
			t.Fatal(i, err)
		}
		raw, err := json.Marshal(job)
		if err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(host)
		cmd.Stdin = bytes.NewReader(raw)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatal(err, string(out))
		}
		var decision quarterResult
		if err = json.Unmarshal(out, &decision); err != nil {
			t.Fatal(err)
		}
		result, err := a.finishQuarter(now, decision)
		if err != nil || result == nil {
			t.Fatal(i, decision, err)
		}
		elapsed := time.Since(begin)
		total += elapsed
		costs = append(costs, elapsed)
		got := timelineTotals(result.State.TimelineDays["2026-12-28"].Applied)
		n := len(costs)
		if got["p1"] != n*8 || got["p2"] != n*4 {
			t.Fatal(n, got)
		}
		if len(result.State.Entries) != 2 {
			t.Fatal(n, result.State.Entries)
		}
		for _, entry := range result.State.Entries {
			if math.Abs(entry.Hours*60-float64(got[entry.ProjectID])) > 0.001 {
				t.Fatal(entry, got)
			}
		}
	}
	slices.Sort(costs)
	if len(costs) != 96 {
		t.Fatal(len(costs))
	}
	t.Logf("96 ticks including Swift host startup and save: total %s, median %s, p95 %s, max %s", total, costs[47], costs[91], costs[95])
}
