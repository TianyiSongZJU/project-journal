package main

import "testing"

func TestTaskOutcomesValidationAndStorage(t *testing.T) {
	for _, tc := range []struct {
		name  string
		d     Deadline
		valid bool
	}{
		{"legacy completed", Deadline{Done: true}, true},
		{"dated completion", Deadline{Done: true, CompletedDate: "2026-12-07"}, true},
		{"cancelled", Deadline{Cancelled: true, CancelReason: "计划调整"}, true},
		{"two outcomes", Deadline{Done: true, Cancelled: true}, false},
		{"pending completion date", Deadline{CompletedDate: "2026-12-07"}, false},
		{"invalid completion date", Deadline{Done: true, CompletedDate: "2026-02-30"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			st := fixture()
			d := tc.d
			d.ID = "d1"
			d.Name = "初稿"
			d.Date = "2026-12-05"
			d.Priority = "高"
			st.Projects[0].Deadlines[0] = d
			s := &Store{dir: t.TempDir()}
			_, err := s.save(st, "new")
			if !tc.valid {
				if err == nil {
					t.Fatal("invalid task accepted")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			got, _, err := s.read()
			if err != nil {
				t.Fatal(err)
			}
			if got.Projects[0].Deadlines[0] != d {
				t.Fatal("task outcome lost in storage", got.Projects[0].Deadlines[0])
			}
		})
	}
}
func TestCancelledDeadlineNotInMenu(t *testing.T) {
	st := fixture()
	st.Projects[0].Deadlines[0].Cancelled = true
	if dailyMenuDeadlineCount(st, "2026-12-01") != 0 {
		t.Fatal("cancelled task in today's deadline count")
	}
}
func TestSyncShowsTaskOutcomeDifferences(t *testing.T) {
	fields := deadlineFields(Deadline{Done: true, CompletedDate: "2026-12-07"})
	found := false
	for _, f := range fields {
		if f.Label == "实际完成日期" {
			found = true
		}
	}
	if !found {
		t.Fatal("actual completion date missing from sync differences")
	}
}

func TestTaskOutcomeHistoryRestoresActualDateAndCancellation(t *testing.T) {
	s := &Store{dir: t.TempDir()}
	st := fixture()
	d := &st.Projects[0].Deadlines[0]
	d.Done = true
	d.CompletedDate = "2026-12-07"
	rev, err := s.save(st, "new")
	if err != nil {
		t.Fatal(err)
	}
	first, _, err := s.read()
	if err != nil {
		t.Fatal(err)
	}
	cursor := first.History.Cursor
	d.Done = false
	d.CompletedDate = ""
	d.Cancelled = true
	d.CancelReason = "计划调整"
	rev, err = s.save(st, rev)
	if err != nil {
		t.Fatal(err)
	}
	undone, _, err := s.restoreHistory(rev, cursor)
	if err != nil {
		t.Fatal(err)
	}
	got := undone.Projects[0].Deadlines[0]
	if !got.Done || got.CompletedDate != "2026-12-07" || got.Cancelled || got.CancelReason != "" {
		t.Fatal("history lost outcome", got)
	}
}
