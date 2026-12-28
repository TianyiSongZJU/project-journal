package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func mcpFixture(t *testing.T) (*mcpAPI, string) {
	t.Helper()
	st := fixture()
	st.Projects[0].Note = "准备论文"
	st.Projects[0].WorkLinks = []WorkLink{{ID: "link", Name: "机密资料", Address: "/private/do-not-read"}}
	st.Projects[0].Deadlines[0].CancelReason = "机密"
	st.Projects = append(st.Projects, Project{ID: "other", Name: "机密", Note: "不应返回", Color: "#000000"})
	st.Entries = append(st.Entries, Entry{ProjectID: "other", Date: "2026-11-05", Kind: "none", Note: "机密"})
	store := &Store{dir: t.TempDir()}
	rev, err := store.save(st, "new")
	if err != nil {
		t.Fatal(err)
	}
	m := newMCPAPI(store, "http://127.0.0.1:3333", t.TempDir())
	t.Cleanup(m.close)
	return m, rev
}

type mcpTestJSON = map[string]any

func mcpPost(t *testing.T, m *mcpAPI, path, token string, body mcpTestJSON, code int) mcpTestJSON {
	t.Helper()
	data, _ := json.Marshal(body)
	r := httptest.NewRequest("POST", path, bytes.NewReader(data))
	r.Header.Set("Content-Type", "application/json")
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	m.handle(w, r)
	if w.Code != code {
		t.Fatalf("%s status %d want %d: %s", path, w.Code, code, w.Body)
	}
	var result mcpTestJSON
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	return result
}
func mcpTool(t *testing.T, m *mcpAPI, name string, args mcpTestJSON, status int) mcpTestJSON {
	t.Helper()
	return mcpPost(t, m, "/api/mcp/call", m.token, mcpTestJSON{"name": name, "arguments": args}, status)
}
func TestMCPScopeAndRevocation(t *testing.T) {
	m, rev := mcpFixture(t)
	if _, err := os.Stat(m.path); !os.IsNotExist(err) {
		t.Fatal("authorization file present by default")
	}
	mcpTool(t, m, "search_projects", mcpTestJSON{}, 403)
	result := mcpPost(t, m, "/api/mcp", "", mcpTestJSON{"projectIds": []string{"p1"}}, 200)
	if result["allowProposals"] != false {
		t.Fatal("expected read-only default")
	}
	b, err := os.ReadFile(m.path)
	if err != nil {
		t.Fatal(err)
	}
	var session Session
	if json.Unmarshal(b, &session) != nil || session.URL != m.url || len(session.Token) != 64 || session.Token != m.token {
		t.Fatal("bad scoped session")
	}
	if runtime.GOOS != "windows" {
		if info, err := os.Stat(m.path); err != nil || info.Mode().Perm() != 0600 {
			t.Fatal("bad session permissions")
		}
	}
	mcpPost(t, m, "/api/mcp/call", "wrong", mcpTestJSON{"name": "search_projects"}, 403)
	for _, name := range []string{"search_projects", "get_project"} {
		args := mcpTestJSON{}
		if name == "get_project" {
			args["projectId"] = "p1"
		}
		got := mcpTool(t, m, name, args, 200)
		raw, _ := json.Marshal(got)
		for _, secret := range []string{"机密", "/private/", "workLinks", m.path, session.Token, "other"} {
			if strings.Contains(string(raw), secret) {
				t.Errorf("unexpected field in %s", name)
			}
		}
	}
	mcpTool(t, m, "get_project", mcpTestJSON{"projectId": "other"}, 403)
	mcpTool(t, m, "propose_note", mcpTestJSON{"projectId": "p1", "date": "2026-10-22", "text": "不允许写入", "revision": rev}, 403)
	mcpPost(t, m, "/api/mcp", "", mcpTestJSON{"projectIds": []string{"p1"}}, 200)
	mcpPost(t, m, "/api/mcp/call", session.Token, mcpTestJSON{"name": "search_projects"}, 403)
	mcpPost(t, m, "/api/mcp", "", mcpTestJSON{"projectIds": []string{}}, 200)
	if _, err := os.Stat(m.path); !os.IsNotExist(err) {
		t.Fatal("session remains after revocation")
	}
}
func TestMCPAppendAndDeadline(t *testing.T) {
	m, rev := mcpFixture(t)
	if err := m.grant([]string{"p1"}, true, 2*time.Hour); err != nil {
		t.Fatal(err)
	}
	args := mcpTestJSON{"projectId": "p1", "date": "2026-10-22", "text": "测试\n![图](https://example.org)", "revision": rev}
	p := mcpTool(t, m, "propose_note", args, 200)
	if p["status"] != "pending" || p["id"] != mcpTool(t, m, "propose_note", args, 200)["id"] || len(m.requests) != 1 {
		t.Fatal("non-idempotent proposal")
	}
	if _, check, _ := m.store.read(); check != rev {
		t.Fatal("draft changed storage")
	}
	approve := mcpTestJSON{"id": p["id"], "approve": true}
	mcpPost(t, m, "/api/mcp/decide", "", approve, 200)
	mcpPost(t, m, "/api/mcp/decide", "", approve, 409)
	if mcpTool(t, m, "get_proposal", mcpTestJSON{"id": p["id"]}, 200)["status"] != "applied" {
		t.Fatal("not applied")
	}
	st, next, err := m.store.read()
	if err != nil || next == rev || st.History == nil || st.Entries[0].Kind != "hours" || st.Entries[0].Hours != 1.5 || st.Entries[0].Note != "实验\n\n测试\n\\!\\[图\\]\\(https://example.org\\)" {
		t.Fatal("append changed unrelated data", err, st.Entries)
	}
	mcpTool(t, m, "propose_note", args, 409)
	p = mcpTool(t, m, "propose_deadline", mcpTestJSON{"projectId": "p1", "date": "2026-10-25", "title": "提交", "revision": next}, 200)
	mcpPost(t, m, "/api/mcp/decide", "", mcpTestJSON{"id": p["id"], "approve": true}, 200)
	st, _, err = m.store.read()
	if err != nil || len(st.Projects[0].Deadlines) != 2 || st.Projects[0].Deadlines[1].Name != "提交" || st.Projects[0].Deadlines[0].Name != "初稿" {
		t.Fatal("deadline not appended")
	}
}
func TestMCPSafety(t *testing.T) {
	m, rev := mcpFixture(t)
	if err := m.grant([]string{"p1"}, true, 2*time.Hour); err != nil {
		t.Fatal(err)
	}
	args := mcpTestJSON{"projectId": "p1", "date": "2026-02-30", "text": "尝试", "revision": rev}
	mcpTool(t, m, "propose_note", args, 400)
	args["date"] = "2026-10-22"
	mcpTool(t, m, "delete_project", args, 400)
	p := mcpTool(t, m, "propose_note", args, 200)
	mcpPost(t, m, "/api/mcp/decide", "", mcpTestJSON{"id": p["id"], "approve": false}, 200)
	mcpPost(t, m, "/api/mcp/decide", "", mcpTestJSON{"id": p["id"], "approve": true}, 409)
	args["text"] = "超时"
	p = mcpTool(t, m, "propose_note", args, 200)
	m.requests[1].Expires = 0
	mcpPost(t, m, "/api/mcp/decide", "", mcpTestJSON{"id": p["id"], "approve": true}, 409)
	args["text"] = "并发"
	p = mcpTool(t, m, "propose_note", args, 200)
	st, _, _ := m.store.read()
	st.Entries[0].Note = "桌面已修改"
	if _, err := m.store.save(st, rev); err != nil {
		t.Fatal(err)
	}
	mcpPost(t, m, "/api/mcp/decide", "", mcpTestJSON{"id": p["id"], "approve": true}, 409)
	st, _, _ = m.store.read()
	if st.Entries[0].Note != "桌面已修改" {
		t.Fatal("stale approval overwrote local edit")
	}
	m.expires = 0
	mcpTool(t, m, "search_projects", mcpTestJSON{}, 403)
	if len(m.requests) != 0 {
		t.Fatal("old proposals retained")
	}
}

func TestMCPRejectSynchronizedSession(t *testing.T) {
	m, _ := mcpFixture(t)
	m.path = filepath.Join(m.store.dir, "local", "mcp-session.json")
	if err := m.grant([]string{"p1"}, false, 2*time.Hour); err == nil || m.token != "" {
		t.Fatal("session allowed in data directory")
	}
	if _, err := os.Stat(m.path); !os.IsNotExist(err) {
		t.Fatal("session written to data directory")
	}
}

func TestMCPSummaryLimit(t *testing.T) {
	p := Project{ID: "p1", Note: strings.Repeat("文", 8001)}
	w := httptest.NewRecorder()
	mcpProject(w, p, []Entry{
		{ProjectID: "p1", Date: "2026-11-03"},
		{ProjectID: "p1", Date: "2026-11-04"},
		{ProjectID: "p2", Date: "2026-11-05"},
	}, "rev", 1)
	var result struct {
		Project   Project
		Entries   []Entry
		Truncated bool
	}
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if !result.Truncated || len(result.Entries) != 1 || result.Entries[0].Date != "2026-11-04" || result.Project.Note != strings.Repeat("文", 8000) {
		t.Fatal("expected most recent authorized entry and bounded summary")
	}
}

func TestMCPGrantDuration(t *testing.T) {
	m, _ := mcpFixture(t)
	req := mcpTestJSON{"projectIds": []string{"p1"}}
	for _, n := range []int{0, 30, 60, 120, 240, 480, 720, 1440} {
		if n == 0 {
			n = 120
		} else {
			req["durationMinutes"] = n
		}
		r := mcpPost(t, m, "/api/mcp", "", req, 200)
		delta := time.Until(time.UnixMilli(int64(r["expiresAt"].(float64)))) - time.Duration(n)*time.Minute
		if delta < -2*time.Second || delta > time.Second {
			t.Fatal(n, delta)
		}
	}
	token := m.token
	for _, n := range []int{-1, 0, 13, 1441} {
		req["durationMinutes"] = n
		mcpPost(t, m, "/api/mcp", "", req, 400)
		if m.token != token {
			t.Fatal("invalid duration replaced a live grant")
		}
	}
}
