package main

import "testing"

func TestDailyMenuHoursMatchesEntryTotals(t *testing.T) {
	estimate := 2.5
	st := State{Settings: Settings{Estimates: map[string]*float64{"短": &estimate}}, Entries: []Entry{
		{Date: "2026-10-31", Kind: "hours", Hours: 4, OtherKind: "hours", OtherHours: 1},
		{Date: "2026-10-31", Kind: "短"}, {Date: "2026-10-31", Kind: "中"},
		{Date: "2026-10-31", Kind: "none"}, {Date: "2026-10-30", Kind: "hours", Hours: 8},
	}}
	total, estimated, missing := dailyMenuHours(st, "2026-10-31")
	if total != 6.5 || estimated != 2.5 || missing != 1 {
		t.Fatalf("got %v %v %v", total, estimated, missing)
	}
	total, estimated, missing = dailyMenuHours(st, "2026-11-01")
	if total != 0 || estimated != 0 || missing != 0 {
		t.Fatal("a new day must start at zero")
	}
}

func TestDailyMenuDeadlineCount(t *testing.T) {
	st := State{Projects: []Project{{Deadlines: []Deadline{
		{Date: "2026-11-04", Priority: "高"}, {Date: "2026-11-04", Priority: "中"}, {Date: "2026-11-04", Priority: "低"}, {Date: "2026-11-04", Priority: "高", Done: true}, {Date: "2026-11-05", Priority: "高"},
	}}, {Completed: true, Deadlines: []Deadline{{Date: "2026-11-04", Priority: "中"}}}}}
	if got := dailyMenuDeadlineCount(st, "2026-11-04"); got != 3 {
		t.Fatalf("expected 3 unfinished medium/high deadlines across projects, got %d", got)
	}
	if got := dailyMenuDeadlineCount(st, "2026-11-06"); got != 0 {
		t.Fatalf("expected no deadlines, got %d", got)
	}
}

func TestLeisureDefaultOverrideAndCloudRoundTrip(t *testing.T) {
	st := fixture()
	st.Settings.ProjectGroups = []string{"休闲"}
	st.Projects = append(st.Projects, Project{ID: "p2", Group: "休闲", Name: "娱乐", Completed: true, Color: "#557799"})
	st.Entries = append(st.Entries, Entry{ProjectID: "p2", Date: "2026-10-22", Kind: "hours", Hours: 2})
	check := func(s State, want float64) {
		t.Helper()
		if got, _, _ := dailyMenuHours(s, "2026-10-22"); got != want {
			t.Fatalf("hours %v, want %v", got, want)
		}
	}
	check(st, 1.5)
	for _, include := range []bool{false, true} {
		st.Settings.GroupInvestment = map[string]bool{"休闲": include}
		store := &Store{dir: t.TempDir()}
		if _, err := store.save(st, "new"); err != nil {
			t.Fatal(err)
		}
		local, _, err := store.read()
		if err != nil {
			t.Fatal(err)
		}
		got, _, err := cloudRecords(local, nil).unpack()
		if err != nil {
			t.Fatal(err)
		}
		if val, ok := got.Settings.GroupInvestment["休闲"]; !ok || val != include || len(got.Entries) != 2 {
			t.Fatal("lost setting or entries")
		}
		if include {
			check(got, 3.5)
		} else {
			check(got, 1.5)
		}
	}
	st.Settings.ProjectGroups = nil
	if validate(st) == nil {
		t.Fatal("orphan setting accepted")
	}
}

func TestExplicitPersonalMatchStillStopsContextAfterOptIn(t *testing.T) {
	a := &AutoCollector{home: t.TempDir()}
	v := a.visionLocked()
	v.state.Config.Leisure = "p1"
	v.Unlock()
	st := fixture()
	if st.excludedProjects()["p1"] || !a.contextOptions(st, AutoConfig{})["excluded"].(map[string]bool)["p1"] {
		t.Fatal("personal boundary must be independent of review settings")
	}
}
