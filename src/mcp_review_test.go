package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMCPHistoryScopesAndPaging(t *testing.T) {
	m, rev := mcpFixture(t)
	st, _, _ := m.store.read()
	st.Entries = append(st.Entries, Entry{ProjectID: "p1", Date: "2026-10-23", Kind: "none", Note: strings.Repeat("长", 900) + "中英 aBC 实验"})
	st.Weekly = map[string]WeekJournal{"2026-10-19": {Title: "周进展", Note: "复盘", Goals: []WeekGoal{{ID: "goal", Text: "验证", Done: true}}}}
	if _, err := m.store.save(st, rev); err != nil {
		t.Fatal(err)
	}
	grant := func(scopes mcpTestJSON) {
		mcpPost(t, m, "/api/mcp", "", mcpTestJSON{"projectIds": []string{"p1"}, "scopes": scopes}, 200)
	}
	grant(mcpTestJSON{})
	daily := mcpTestJSON{"source": "daily", "projectId": "p1", "limit": 1}
	weekly := mcpTestJSON{"source": "weekly"}
	work := mcpTestJSON{"source": "work", "projectId": "p1"}
	for _, args := range []mcpTestJSON{daily, weekly, work} {
		mcpTool(t, m, "search_history", args, 403)
	}
	if len(m.reads) != 0 {
		t.Fatal("denied reads leaked to audit")
	}
	grant(mcpTestJSON{"history": true})
	mcpTool(t, m, "search_history", weekly, 403)
	mcpTool(t, m, "search_history", work, 403)
	mcpTool(t, m, "search_history", mcpTestJSON{"projectId": "other", "source": "daily"}, 403)
	mcpTool(t, m, "search_history", mcpTestJSON{"projectId": "p1", "from": "2026-02-31"}, 400)
	mcpTool(t, m, "search_history", mcpTestJSON{"projectId": "p1", "limit": 31}, 400)
	mcpTool(t, m, "search_history", mcpTestJSON{"projectId": "p1", "source": "deadline", "unknown": true}, 400)
	page := mcpTool(t, m, "search_history", daily, 200)
	if page["nextOffset"] != float64(1) {
		t.Fatal("missing cursor")
	}
	daily["offset"] = 1
	page = mcpTool(t, m, "search_history", daily, 200)
	if page["hasMore"] != false || page["items"].([]any)[0].(mcpTestJSON)["date"] != "2026-10-22" {
		t.Fatal("bad order", page)
	}
	daily["offset"] = 0
	daily["query"] = "实验 ABC"
	hit := mcpTool(t, m, "search_history", daily, 200)["items"].([]any)[0].(mcpTestJSON)
	if hit["truncated"] != true || !strings.Contains(hit["text"].(string), "aBC 实验") {
		t.Fatal("wrong excerpt", hit)
	}
	grant(mcpTestJSON{"weekly": true, "work": true})
	if len(m.reads) != 0 {
		t.Fatal("retained previous scope log")
	}
	mcpTool(t, m, "search_history", daily, 403)
	if len(mcpTool(t, m, "search_history", weekly, 200)["items"].([]any)) != 2 {
		t.Fatal("missing weekly goals")
	}
	b, _ := json.Marshal(mcpTool(t, m, "search_history", work, 200))
	if strings.Contains(string(b), "/private") || !strings.Contains(string(b), "机密资料") {
		t.Fatal("wrong work projection", string(b))
	}
	mcpTool(t, m, "search_history", mcpTestJSON{"source": "work", "projectId": "other"}, 403)
	if len(m.reads) != 2 {
		t.Fatal("bad audit size")
	}
	m.close()
	if len(m.reads) > 0 || m.scopes != (mcpScopes{}) {
		t.Fatal("grant residue")
	}
}

func TestMCPPeriodSummary(t *testing.T) {
	m, rev := mcpFixture(t)
	st, _, _ := m.store.read()
	x := 2.0
	st.Settings.Estimates["中"] = &x
	st.Entries = append(st.Entries, Entry{Date: "2026-10-23", ProjectID: "p1", Kind: "中"}, Entry{Date: "2026-11-01", ProjectID: "p1", Kind: "短"})
	if _, err := m.store.save(st, rev); err != nil {
		t.Fatal(err)
	}
	mcpPost(t, m, "/api/mcp", "", mcpTestJSON{"projectIds": []string{"p1"}, "scopes": mcpTestJSON{"history": true}}, 200)
	args := mcpTestJSON{"projectId": "p1", "from": "2026-10-22", "to": "2026-12-01"}
	result := mcpTool(t, m, "review_period", args, 200)
	total := result["total"].(mcpTestJSON)
	if len(result["months"].(mcpTestJSON)) != 3 || total["recordedDays"] != float64(3) || total["noteDays"] != float64(1) || total["exactHours"] != 1.5 || total["estimatedHours"] != 2.0 || total["unestimatedDays"] != 1.0 || total["due"] != 1.0 {
		t.Fatal(result)
	}
	args["projectId"] = "other"
	mcpTool(t, m, "review_period", args, 403)
	args["to"] = "2026-10-20"
	mcpTool(t, m, "review_period", args, 400)
}
