package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"sort"
)

// Dismissals acknowledge individual project suggestions without allocating time or deleting evidence.
type TimelineDismissalRequest struct {
	Revision  string `json:"revision"`
	Date      string `json:"date"`
	Start     int    `json:"start"`
	End       int    `json:"end"`
	ProjectID string `json:"projectId"`
	Restore   bool   `json:"restore,omitempty"`
}

func validateTimelineDismissals(ranges []TimelineDismissal) error {
	if len(ranges) > 2048 {
		return errors.New("一天忽略的建议过多")
	}
	for _, r := range ranges {
		if r.Start < 0 || r.End > 1440 || r.End <= r.Start || r.Start%15 != 0 || r.End%15 != 0 || len(r.ProjectID) > 100 {
			return errors.New("建议时段需按15分钟对齐")
		}
	}
	return nil
}
func (a *AutoCollector) saveTimelineDismissal(req TimelineDismissalRequest) (State, string, error) {
	target := TimelineDismissal{Start: req.Start, End: req.End, ProjectID: req.ProjectID}
	if !validDate(req.Date) {
		return State{}, "", errors.New("日期无效")
	}
	if err := validateTimelineDismissals([]TimelineDismissal{target}); err != nil {
		return State{}, "", err
	}
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	st, rev, err := a.store.read()
	if err != nil {
		return st, rev, err
	}
	if rev != req.Revision {
		return st, rev, errConflict
	}
	if st.TimelineDays == nil {
		st.TimelineDays = map[string]TimelineDay{}
	}
	day := st.TimelineDays[req.Date]
	next := []TimelineDismissal{}
	found := false
	for _, r := range day.Dismissed {
		if r == target {
			found = true
			if req.Restore {
				continue
			}
		}
		next = append(next, r)
	}
	if !req.Restore && !found {
		next = append(next, target)
	}
	if err := validateTimelineDismissals(next); err != nil {
		return State{}, "", err
	}
	sort.Slice(next, func(i, j int) bool {
		if next[i].Start != next[j].Start {
			return next[i].Start < next[j].Start
		}
		if next[i].End != next[j].End {
			return next[i].End < next[j].End
		}
		return next[i].ProjectID < next[j].ProjectID
	})
	day.Dismissed = next
	st.TimelineDays[req.Date] = day
	rev, err = a.store.saveLocked(st, req.Revision)
	if err != nil {
		return State{}, "", err
	}
	st, _, err = a.store.read()
	return st, rev, err
}
func (a *AutoCollector) handleTimelineDismissal(w http.ResponseWriter, r *http.Request) {
	if r.Method != "PUT" {
		w.WriteHeader(405)
		return
	}
	var req TimelineDismissalRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		autoFail(w, errors.New("建议时段格式无效"), 400)
		return
	}
	st, rev, err := a.saveTimelineDismissal(req)
	if err != nil {
		code := 400
		if errors.Is(err, errConflict) {
			code = 409
		}
		autoFail(w, err, code)
		return
	}
	autoJSON(w, Envelope{Revision: rev, State: st, DataPath: a.store.dir})
}
