package main

import (
	"math"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Additional capabilities must be granted from the local UI, never by a tool.
// Weekly journals are global and need their own opt-in even for a single project.
type mcpScopes struct {
	History bool `json:"history"`
	Work    bool `json:"work"`
	Weekly  bool `json:"weekly"`
}

type mcpRead struct {
	At        int64  `json:"at"`
	Kind      string `json:"kind"`
	ProjectID string `json:"projectId,omitempty"`
}

func (m *mcpAPI) audit(kind, id string) {
	if len(m.reads) >= 30 {
		m.reads = m.reads[1:]
	}
	m.reads = append(m.reads, mcpRead{time.Now().UnixMilli(), kind, id})
}

type mcpRange struct {
	From string `json:"from"`
	To   string `json:"to"`
}

func (r mcpRange) valid() bool {
	return (r.From == "" || validDate(r.From)) && (r.To == "" || validDate(r.To)) && (r.From == "" || r.To == "" || r.From <= r.To)
}

func (r mcpRange) contains(day string) bool {
	return day >= r.From && (r.To == "" || day <= r.To)
}

type mcpHit struct {
	Source    string `json:"source"`
	Date      string `json:"date,omitempty"`
	Title     string `json:"title,omitempty"`
	Text      string `json:"text"`
	Truncated bool   `json:"truncated,omitempty"`
	Status    string `json:"status,omitempty"`
}

// Search operates only on approved text projections. Truncate around the
// first keyword, not at the start of a possibly very long note.
func mcpExcerpt(s string, terms []string) (string, bool, bool) {
	start := 0
	if len(terms) > 0 {
		lower := strings.ToLower(s)
		for i, t := range terms {
			pos := strings.Index(lower, t)
			if pos < 0 {
				return "", false, false
			}
			if i == 0 {
				start = max(0, utf8.RuneCountInString(lower[:pos])-100)
			}
		}
	}
	text := []rune(s)
	end := min(len(text), start+800)
	return string(text[start:end]), start != 0 || end < len(text), true
}

func (m *mcpAPI) searchHistory(w http.ResponseWriter, st State, raw []byte) {
	var a struct {
		mcpRange
		ProjectID string `json:"projectId"`
		Query     string `json:"query"`
		Source    string `json:"source"`
		Limit     int    `json:"limit"`
		Offset    int    `json:"offset"`
	}
	a.Limit = 10
	if !mcpDecode(raw, &a) || !a.valid() || a.Limit < 1 || a.Limit > 30 || a.Offset < 0 || a.Offset > 1000000 || utf8.RuneCountInString(a.Query) > 100 {
		mcpFail(w, 400, "请检查日期、关键词和分页参数")
		return
	}
	switch a.Source {
	case "daily", "deadline", "weekly", "project", "work":
	default:
		mcpFail(w, 400, "不支持的检索范围")
		return
	}
	if (a.Source == "project" || a.Source == "work") && (a.From != "" || a.To != "") {
		mcpFail(w, 400, "总体笔记和工作入口不支持按日期筛选")
		return
	}
	scope := m.scopes
	if (a.Source == "work" && !scope.Work) || (a.Source == "weekly" && !scope.Weekly) || (a.Source != "work" && a.Source != "weekly" && !scope.History) {
		mcpFail(w, 403, "该检索范围未授权")
		return
	}
	var project Project
	if a.Source == "weekly" {
		if a.ProjectID != "" {
			mcpFail(w, 400, "周记不属于单个项目")
			return
		}
	} else {
		i := slices.IndexFunc(st.Projects, func(p Project) bool { return p.ID == a.ProjectID })
		if i < 0 || !slices.Contains(m.projects, a.ProjectID) {
			mcpFail(w, 403, "项目未授权")
			return
		}
		project = st.Projects[i]
	}
	terms := strings.Fields(strings.ToLower(a.Query))
	// Sort lightweight references before allocating excerpts. Neither the
	// caller nor the plugin gets raw objects or the dedicated address field.
	matches := []mcpHit{}
	switch a.Source {
	case "daily":
		for _, e := range st.Entries {
			if e.ProjectID == project.ID && a.contains(e.Date) && e.Note != "" {
				matches = append(matches, mcpHit{Source: a.Source, Date: e.Date, Text: e.Note})
			}
		}
	case "project":
		if project.Note != "" {
			matches = append(matches, mcpHit{Source: a.Source, Title: project.Name, Text: project.Note})
		}
	case "deadline":
		for _, d := range project.Deadlines {
			if !a.contains(d.Date) {
				continue
			}
			status := "pending"
			if d.Done {
				status = "done"
			}
			if d.Cancelled {
				status = "cancelled"
			}
			matches = append(matches, mcpHit{Source: a.Source, Date: d.Date, Title: d.Name, Text: d.Note, Status: status})
		}
	case "work":
		for _, link := range project.WorkLinks {
			status := "active"
			if link.Done {
				status = "done"
			}
			matches = append(matches, mcpHit{Source: a.Source, Title: link.Name, Text: link.Note, Status: status})
		}
	case "weekly":
		for date, week := range st.Weekly {
			if !a.contains(date) {
				continue
			}
			matches = append(matches, mcpHit{Source: "weekly", Date: date, Title: week.Title, Text: week.Note})
			for _, goal := range week.Goals {
				status := "pending"
				if goal.Done {
					status = "done"
				}
				matches = append(matches, mcpHit{Source: "goal", Date: date, Text: goal.Text, Status: status})
			}
		}
	}
	slices.SortStableFunc(matches, func(a, b mcpHit) int { return strings.Compare(b.Date, a.Date) })
	hits := []mcpHit{}
	skip := a.Offset
	more := false
	for _, hit := range matches {
		text := hit.Text
		if hit.Title != "" && len(terms) > 0 {
			text = hit.Title + "\n" + text
		}
		excerpt, short, ok := mcpExcerpt(text, terms)
		if !ok {
			continue
		}
		if skip > 0 {
			skip--
			continue
		}
		if len(hits) >= a.Limit {
			more = true
			break
		}
		if text != hit.Text && !short {
			excerpt = hit.Text
		}
		hit.Text, hit.Truncated = excerpt, short
		hits = append(hits, hit)
	}
	m.audit(a.Source, a.ProjectID)
	result := map[string]any{"items": hits, "hasMore": more}
	if more {
		result["nextOffset"] = a.Offset + a.Limit
	}
	mcpJSON(w, 200, result)
}

type mcpTotals struct {
	RecordedDays int     `json:"recordedDays"`
	Exact        float64 `json:"exactHours"`
	Estimated    float64 `json:"estimatedHours"`
	Unestimated  int     `json:"unestimatedDays"`
	Notes        int     `json:"noteDays"`
	Due          int     `json:"due"`
	Done         int     `json:"done"`
	Cancelled    int     `json:"cancelled"`
}

func (t *mcpTotals) add(e Entry, estimates map[string]*float64) {
	t.RecordedDays++
	if e.Note != "" {
		t.Notes++
	}
	switch e.Kind {
	case "none":
		return
	case "hours":
		t.Exact += e.Hours
		// A combined entry already includes its applied timeline. Reclassify
		// only the estimated portion instead of double-counting that time.
		if x := estimates[e.OtherKind]; x != nil && e.OtherKind != "hours" && e.OtherKind != "none" && e.OtherKind != "" {
			amount := min(e.Hours, *x)
			t.Exact -= amount
			t.Estimated += amount
		}
	default:
		if x := estimates[e.Kind]; x != nil {
			t.Estimated += *x
		} else {
			t.Unestimated++
		}
	}
	t.Exact = math.Round(t.Exact*1e8) / 1e8
	t.Estimated = math.Round(t.Estimated*1e8) / 1e8
}

func (m *mcpAPI) reviewPeriod(w http.ResponseWriter, st State, raw []byte) {
	var a struct {
		mcpRange
		ProjectID string `json:"projectId"`
	}
	if !mcpDecode(raw, &a) || !a.valid() || a.From == "" || a.To == "" {
		mcpFail(w, 400, "请指定有效的起止日期")
		return
	}
	idx := slices.IndexFunc(st.Projects, func(p Project) bool { return p.ID == a.ProjectID })
	if !m.scopes.History || idx < 0 || !slices.Contains(m.projects, a.ProjectID) {
		mcpFail(w, 403, "该项目的历史未授权")
		return
	}
	months := map[string]*mcpTotals{}
	total := mcpTotals{}
	month := func(date string) *mcpTotals {
		key := date[:7]
		if months[key] == nil {
			months[key] = &mcpTotals{}
		}
		return months[key]
	}
	for _, e := range st.Entries {
		if e.ProjectID == a.ProjectID && a.contains(e.Date) {
			total.add(e, st.Settings.Estimates)
			month(e.Date).add(e, st.Settings.Estimates)
		}
	}
	for _, d := range st.Projects[idx].Deadlines {
		if !a.contains(d.Date) {
			continue
		}
		for _, t := range []*mcpTotals{&total, month(d.Date)} {
			t.Due++
			if d.Cancelled {
				t.Cancelled++
			} else if d.Done {
				t.Done++
			}
		}
	}
	m.audit("review", a.ProjectID)
	mcpJSON(w, 200, map[string]any{"from": a.From, "to": a.To, "project": mcpDescribe(st.Projects[idx]), "total": total, "months": months})
}
