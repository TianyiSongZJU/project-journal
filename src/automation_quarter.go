package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"sync"
	"time"
)

// This cursor belongs to the collector, not to a window or a saved version.
// Undo, re-opening a window and a second host cannot run a finished tick again.
type quarterClock struct {
	sync.Mutex
	next time.Time
}

func automaticEnabled(c AutoConfig) bool {
	return c.Enabled && c.Activity && (c.SuggestionRules["autoStrong"] || c.SuggestionRules["autoMedium"])
}
func (q *quarterClock) reset(now time.Time) {
	t := now.Truncate(time.Minute)
	q.next = t.Add(time.Duration(15-t.Minute()%15) * time.Minute)
	if now.Equal(t) && t.Minute()%15 == 0 {
		q.next = t
	}
}

type quarterWindow struct {
	Date           string `json:"date"`
	Start          int    `json:"start"`
	End            int    `json:"end"`
	ConfigRevision string `json:"configRevision"`
	Revision       string `json:"revision"`
}
type quarterAddition struct {
	Start      int    `json:"start"`
	End        int    `json:"end"`
	ProjectID  string `json:"projectId"`
	Confidence string `json:"confidence"`
}
type quarterResult struct {
	quarterWindow
	Additions []quarterAddition `json:"additions"`
}

// A save can refer back to an active minute. Its supporting project match
// can itself depend on a later observation (at most five minutes). Wait for
// these dependencies and for idle/bulk reconciliation before committing.
func quarterDelay(c AutoConfig) time.Duration {
	c = autoRules(c)
	enabled := func(key string) bool { value, set := c.SuggestionRules[key]; return !set || value }
	ahead := 0
	if enabled("vision") || enabled("crossApp") {
		ahead = 5
	}
	settle := c.IdleMinutes + 1
	if enabled("files") {
		if enabled("fileBack") {
			ahead += c.FileGapMinutes
		}
		if enabled("ignoreBulk") {
			settle = max(settle, (c.BurstWindowSeconds+59)/60)
		}
	}
	return time.Duration(ahead+settle) * time.Minute
}

func (a *AutoCollector) dueLocked(now time.Time, c AutoConfig, cr string) (quarterWindow, bool) {
	q := &a.quarters
	if !automaticEnabled(c) || q.next.IsZero() {
		return quarterWindow{}, false
	}
	// Keep the previous evening's final quarter through its idle grace period.
	ready := now.Add(-quarterDelay(c))
	if q.next.Before(ready.AddDate(0, 0, -1)) {
		q.next = time.Date(ready.Year(), ready.Month(), ready.Day(), 0, 0, 0, 0, ready.Location())
	}
	if ready.Before(q.next.Add(15 * time.Minute)) {
		return quarterWindow{}, false
	}
	start := q.next.Hour()*60 + q.next.Minute()
	return quarterWindow{Date: q.next.Format("2006-01-02"), Start: start, End: start + 15, ConfigRevision: cr}, true
}

func (a *AutoCollector) prepareQuarter(now time.Time, native bool) (map[string]any, error) {
	a.quarters.Lock()
	c, cr := a.configSnapshot()
	window, due := a.dueLocked(now, c, cr)
	a.quarters.Unlock()
	if !due {
		return nil, nil
	}
	list, _, warnings := a.timelineEvidence(c, window.Date)
	if len(warnings) > 0 {
		return nil, errors.New("线索尚未同步完整")
	}
	// No minute telemetry means no automatic credit. Skip empty quarters
	// (including a sleep gap) without starting a WebView or reading the journal.
	first := 1440
	for _, e := range list {
		if e.Kind != "activity" || len(e.MinuteSeconds) != 15 {
			continue
		}
		ts := time.Unix(e.BucketStart, 0).In(now.Location())
		minute := ts.Hour()*60 + ts.Minute()
		if minute >= window.Start && minute < first {
			first = minute
		}
	}
	if first >= window.End {
		a.quarters.Lock()
		defer a.quarters.Unlock()
		latest, revision := a.configSnapshot()
		if check, ok := a.dueLocked(now, latest, revision); ok && check == window {
			for {
				w, ok := a.dueLocked(now, latest, revision)
				if !ok || w.Date != window.Date || w.End > first {
					break
				}
				a.quarters.next = a.quarters.next.Add(15 * time.Minute)
			}
		}
		return nil, nil
	}
	a.store.mu.Lock()
	st, rev, err := a.store.read()
	a.store.mu.Unlock()
	if err != nil {
		return nil, err
	}
	ids := []string{}
	names := map[string]string{}
	for _, p := range st.Projects {
		ids = append(ids, p.ID)
		names[p.ID] = p.Name
	}
	nowEnd := 1440
	if now.Format("2006-01-02") == window.Date {
		nowEnd = now.Hour()*60 + now.Minute()
	}
	job := map[string]any{"date": window.Date, "start": window.Start, "end": window.End, "nowEnd": nowEnd, "revision": rev, "configRevision": cr, "day": st.TimelineDays[window.Date], "evidence": list, "rules": c.SuggestionRules, "projectNames": names, "projectIds": ids, "gapMinutes": c.FileGapMinutes}
	if native {
		job["engine"] = suggestionEngine
	}
	return job, nil
}

// Only additions are accepted. Re-read the day and append to the exact
// revision used by the classifier, retaining the normal delta and undo path.
func (a *AutoCollector) finishQuarter(now time.Time, result quarterResult) (*Envelope, error) {
	a.quarters.Lock()
	defer a.quarters.Unlock()
	c, cr := a.configSnapshot()
	w, ok := a.dueLocked(now, c, cr)
	w.Revision = result.Revision
	if !ok || w != result.quarterWindow {
		return nil, errConflict
	}
	a.store.mu.Lock()
	st, rev, err := a.store.read()
	a.store.mu.Unlock()
	if err != nil {
		return nil, err
	}
	if result.Additions == nil {
		return nil, errors.New("缺少自动记录结果")
	}
	if rev != result.Revision {
		return nil, errConflict
	}
	advance := func() { a.quarters.next = a.quarters.next.Add(15 * time.Minute) }
	d := st.TimelineDays[w.Date]
	assigned := slices.DeleteFunc(slices.Clone(d.Blocks), func(b TimelineBlock) bool { return b.ProjectID == "" })
	// Never implicitly confirm an outstanding manual draft.
	if len(result.Additions) == 0 || !slices.Equal(assigned, d.Applied) {
		advance()
		return nil, nil
	}
	blocks := slices.Clone(d.Blocks)
	for _, b := range result.Additions {
		enabled := b.Confidence == "strong" && c.SuggestionRules["autoStrong"] || b.Confidence == "medium" && c.SuggestionRules["autoMedium"]
		if !enabled || b.ProjectID == "" || b.Start < w.Start || b.End > w.End || b.Start >= b.End {
			return nil, errors.New("自动计入范围或依据无效")
		}
		for _, x := range d.Dismissed {
			if x.ProjectID == b.ProjectID && x.Start < b.End && b.Start < x.End {
				return nil, errConflict
			}
		}
		blocks = append(blocks, TimelineBlock{ID: randomKey(), ProjectID: b.ProjectID, Start: b.Start, End: b.End})
	}
	st, rev, err = a.saveTimeline(TimelineRequest{Revision: rev, Date: w.Date, Blocks: blocks, Apply: true})
	if err != nil {
		var needsReview timelineAccountingError
		if errors.As(err, &needsReview) {
			advance()
		}
		return nil, err
	}
	advance()
	return &Envelope{Revision: rev, State: st, DataPath: a.store.dir}, nil
}

func (a *AutoCollector) handleQuarter(w http.ResponseWriter, r *http.Request) {
	var err error
	switch r.Method {
	case http.MethodGet:
		var job map[string]any
		job, err = a.prepareQuarter(time.Now(), r.URL.Query().Get("native") == "1")
		if err == nil && job != nil {
			autoJSON(w, job)
			return
		}
	case http.MethodPut:
		var result quarterResult
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
		decoder.DisallowUnknownFields()
		if err = decoder.Decode(&result); err == nil {
			var saved *Envelope
			saved, err = a.finishQuarter(time.Now(), result)
			if err == nil && saved != nil {
				autoJSON(w, saved)
				return
			}
		}
	default:
		w.WriteHeader(405)
		return
	}
	if errors.Is(err, errConflict) {
		autoFail(w, err, 409)
		return
	}
	if err != nil {
		autoFail(w, err, 400)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
