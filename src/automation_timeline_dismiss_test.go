package main

import (
	"errors"
	"testing"
)

func TestTimelineDismissalPreservesAccountingAndPersists(t *testing.T) {
	a, st, rev, _ := autoFixture(t)
	pid := st.Projects[0].ID
	date := "2026-10-23"
	st.Entries = []Entry{{ProjectID: pid, Date: date, Kind: "hours", Hours: 2, Note: "keep"}}
	var err error
	rev, err = a.store.save(st, rev)
	if err != nil {
		t.Fatal(err)
	}
	req := TimelineDismissalRequest{Revision: rev, Date: date, Start: 540, End: 555, ProjectID: pid}
	saved, next, err := a.saveTimelineDismissal(req)
	if err != nil {
		t.Fatal(err)
	}
	if len(saved.TimelineDays[date].Dismissed) != 1 || len(saved.TimelineDays[date].Blocks) != 0 || len(saved.TimelineDays[date].Applied) != 0 || saved.Entries[0].Hours != 2 || saved.Entries[0].Note != "keep" {
		t.Fatal("dismissal altered allocation or notes")
	}
	if _, _, err = a.saveTimelineDismissal(req); !errors.Is(err, errConflict) {
		t.Fatal("stale revision accepted")
	}
	req.Revision = next
	saved, next, err = a.saveTimelineDismissal(req)
	if err != nil || len(saved.TimelineDays[date].Dismissed) != 1 {
		t.Fatal("duplicate dismissal", err)
	}
	block := TimelineBlock{ID: "later", Start: 600, End: 615, ProjectID: pid}
	saved, next, err = a.saveTimeline(TimelineRequest{Revision: next, Date: date, Blocks: []TimelineBlock{block}, Apply: true})
	if err != nil || len(saved.TimelineDays[date].Dismissed) != 1 || saved.Entries[0].Hours != 2.25 {
		t.Fatal("allocation lost dismissals", err)
	}
	req.Revision = next
	req.Restore = true
	saved, _, err = a.saveTimelineDismissal(req)
	if err != nil || len(saved.TimelineDays[date].Dismissed) != 0 || saved.Entries[0].Hours != 2.25 || len(saved.TimelineDays[date].Blocks) != 1 {
		t.Fatal("restore changed allocation", err)
	}
}
func TestTimelineDismissalValidation(t *testing.T) {
	for _, r := range []TimelineDismissal{{Start: 16, End: 15}, {Start: 0, End: 0}, {Start: 0, End: 1441}, {Start: -15, End: 15}} {
		if validateTimelineDismissals([]TimelineDismissal{r}) == nil {
			t.Fatal("invalid range accepted", r)
		}
	}
	if validateTimelineDismissals([]TimelineDismissal{{Start: 0, End: 15, ProjectID: ""}, {Start: 0, End: 15, ProjectID: "other"}}) != nil {
		t.Fatal("overlapping suggestions for different projects must be allowed")
	}
}
