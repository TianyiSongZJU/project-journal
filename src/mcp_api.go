package main

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

// The stdio bridge receives only a short-lived, project-scoped capability.
// Only the ordinary app session can grant it or decide a proposed edit.
type mcpAPI struct {
	mu               sync.Mutex
	store            *Store
	url, path, token string
	expires          int64
	timer            *time.Timer
	projects         []string
	proposals        bool
	requests         []*mcpRequest
	scopes           mcpScopes
	reads            []mcpRead
}

type mcpRequest struct {
	ID        string `json:"id"`
	Kind      string `json:"kind"`
	ProjectID string `json:"projectId"`
	Date      string `json:"date"`
	Text      string `json:"text"`
	Revision  string `json:"revision"`
	Expires   int64  `json:"expiresAt"`
	Status    string `json:"status"`
}

func newMCPAPI(store *Store, url, home string) *mcpAPI {
	path, _ := filepath.Abs(filepath.Join(home, "mcp-session.json"))
	return &mcpAPI{store: store, url: url, path: path}
}

func (m *mcpAPI) close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.revoke()
}

func (m *mcpAPI) revoke() {
	if m.timer != nil {
		m.timer.Stop()
		m.timer = nil
	}
	if m.token != "" {
		// Do not unlink a replacement created by a different running instance.
		var f Session
		if b, err := os.ReadFile(m.path); err == nil && json.Unmarshal(b, &f) == nil && f.Token == m.token {
			_ = os.Remove(m.path)
		}
	}
	m.scopes, m.reads = mcpScopes{}, nil
	m.token, m.expires, m.projects, m.proposals, m.requests = "", 0, nil, false, nil
}

func (m *mcpAPI) expire() {
	now := time.Now().UnixMilli()
	if m.token != "" && now >= m.expires {
		m.revoke()
	}
	for _, p := range m.requests {
		if p.Status == "pending" && now >= p.Expires {
			p.Status = "expired"
		}
	}
}

func (m *mcpAPI) grant(ids []string, allow bool, lifetime time.Duration) error {
	m.revoke()
	if len(ids) == 0 {
		return nil
	}
	m.store.mu.Lock()
	state, _, err := m.store.read()
	m.store.mu.Unlock()
	if err != nil {
		return err
	}
	known := map[string]bool{}
	for _, p := range state.Projects {
		known[p.ID] = true
	}
	for _, id := range ids {
		if !known[id] {
			return errors.New("授权项目不存在或重复")
		}
		delete(known, id)
	}
	home := filepath.Dir(m.path)
	if err = os.MkdirAll(home, 0700); err != nil {
		return err
	}
	// Never put an access token in the synchronized data tree.
	realHome, err := filepath.EvalSymlinks(home)
	if err != nil {
		return err
	}
	data, err := os.Stat(m.store.dir)
	if err != nil {
		return err
	}
	// Compare directory identities even on case-insensitive filesystems.
	for dir := realHome; ; dir = filepath.Dir(dir) {
		info, err := os.Stat(dir)
		if err != nil {
			return err
		}
		if os.SameFile(data, info) {
			return errors.New("本机目录不能位于同步数据中")
		}
		if dir == filepath.Dir(dir) {
			break
		}
	}
	session := Session{URL: m.url, Token: randomKey()}
	b, err := json.Marshal(session)
	if err != nil {
		return err
	}
	if err = atomicWrite(m.path, b); err != nil {
		return err
	}
	m.token, m.projects, m.proposals = session.Token, ids, allow
	m.expires = time.Now().Add(lifetime).UnixMilli()
	m.timer = time.AfterFunc(lifetime, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.token == session.Token {
			m.revoke()
		}
	})
	return nil
}

func (m *mcpAPI) snapshot() any {
	pending := []*mcpRequest{}
	for _, p := range m.requests {
		if p.Status == "pending" {
			pending = append(pending, p)
		}
	}
	return map[string]any{"enabled": m.token != "", "expiresAt": m.expires, "sessionPath": m.path, "projectIds": append([]string{}, m.projects...), "allowProposals": m.proposals, "pending": pending, "scopes": m.scopes, "reads": m.reads}
}

func mcpJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(value)
}
func mcpFail(w http.ResponseWriter, status int, msg string) {
	mcpJSON(w, status, map[string]string{"error": msg})
}

func mcpDecode(body []byte, v any) bool {
	d := json.NewDecoder(bytes.NewReader(body))
	d.DisallowUnknownFields()
	return utf8.Valid(body) && d.Decode(v) == nil && d.Decode(new(any)) == io.EOF
}

// /api/mcp and /api/mcp/decide reach here only after normal app authentication.
// /api/mcp/call has no cookie-based access and cannot dispatch other app routes.
func (m *mcpAPI) handle(w http.ResponseWriter, r *http.Request) {
	call := r.URL.Path == "/api/mcp/call"
	var body []byte
	if r.Method == http.MethodPost {
		contentType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if contentType != "application/json" {
			mcpFail(w, 415, "需要 JSON 请求")
			return
		}
		var err error
		body, err = io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
		if err != nil {
			mcpFail(w, 400, "请求过长或无效")
			return
		}
	} else if r.Method != http.MethodGet || r.URL.Path != "/api/mcp" {
		mcpFail(w, 405, "请求方法无效")
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.expire()
	if call {
		if m.token == "" || r.Header.Get("Origin") != "" || r.Header.Get("Cookie") != "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+m.token)) != 1 {
			mcpFail(w, 403, "请在项目手记重新授权")
			return
		}
		m.call(w, body)
		return
	}
	if r.Method == http.MethodPost {
		switch r.URL.Path {
		case "/api/mcp":
			var req struct {
				ProjectIDs []string  `json:"projectIds"`
				Duration   *int      `json:"durationMinutes"`
				Scopes     mcpScopes `json:"scopes"`
				Allow      bool      `json:"allowProposals"`
			}
			if !mcpDecode(body, &req) || req.ProjectIDs == nil {
				mcpFail(w, 400, "请选择授权项目")
				return
			}
			minutes := 120
			if req.Duration != nil {
				minutes = *req.Duration
			}
			switch minutes {
			case 30, 60, 120, 240, 480, 720, 1440:
			default:
				mcpFail(w, 400, "请选择有效的授权时长")
				return
			}
			if err := m.grant(req.ProjectIDs, req.Allow, time.Duration(minutes)*time.Minute); err != nil {
				mcpFail(w, 400, "无法授权，请检查项目及本机目录")
				return
			}
			if len(req.ProjectIDs) > 0 {
				m.scopes = req.Scopes
			}
		case "/api/mcp/decide":
			var req struct {
				ID      string `json:"id"`
				Approve *bool  `json:"approve"`
			}
			if !mcpDecode(body, &req) || req.Approve == nil {
				mcpFail(w, 400, "请明确批准或拒绝")
				return
			}
			p := m.lookup(req.ID)
			if p == nil || p.Status != "pending" {
				mcpFail(w, 409, "提案已处理或已失效")
				return
			}
			if !*req.Approve {
				p.Status = "rejected"
			} else if err := m.apply(p); err != nil {
				if errors.Is(err, errConflict) {
					p.Status = "stale"
					mcpFail(w, 409, "记录已变化或授权已过期，请重新读取后再提出修改")
				} else {
					mcpFail(w, 500, "保存失败，请检查本地数据")
				}
				return
			}
		}
	}
	mcpJSON(w, 200, m.snapshot())
}

func (m *mcpAPI) lookup(id string) *mcpRequest {
	for _, p := range m.requests {
		if p.ID == id {
			return p
		}
	}
	return nil
}

func mcpStatus(w http.ResponseWriter, p *mcpRequest) {
	mcpJSON(w, 200, map[string]string{"id": p.ID, "status": p.Status})
}

// Project input is deliberately projected into smaller response types. Never
// return a State, Project, history snapshot, work link address, or machine path.
type mcpSummary struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Group     string `json:"group"`
	Completed bool   `json:"completed"`
}

func mcpDescribe(p Project) mcpSummary { return mcpSummary{p.ID, p.Name, p.Group, p.Completed} }

// Keep project history bounded, with no work-link addresses, private automation
// fields, cancellation reasons or unrelated projects in the response.
func mcpProject(w http.ResponseWriter, p Project, all []Entry, rev string, limit int) {
	truncated := false
	clip := func(s string, maxLen int) string {
		n := 0
		for i := range s {
			if n == maxLen {
				truncated = true
				return s[:i]
			}
			n++
		}
		return s
	}
	project := struct {
		mcpSummary
		Note string `json:"note"`
	}{mcpDescribe(p), clip(p.Note, 8000)}
	entries := []Entry{}
	for _, e := range all {
		if e.ProjectID == p.ID {
			entries = append(entries, e)
		}
	}
	slices.SortFunc(entries, func(a, b Entry) int { return strings.Compare(b.Date, a.Date) })
	if len(entries) > limit {
		entries = entries[:limit]
		truncated = true
	}
	notes := make([]map[string]any, 0, len(entries))
	for _, e := range entries {
		notes = append(notes, map[string]any{"date": e.Date, "kind": e.Kind, "hours": e.Hours, "note": clip(e.Note, 1200)})
	}
	// Prioritize pending deadlines; among completed ones, prefer the latest.
	slices.SortStableFunc(p.Deadlines, func(a, b Deadline) int {
		closed := a.Done || a.Cancelled
		if closed != (b.Done || b.Cancelled) {
			if closed {
				return 1
			}
			return -1
		}
		if closed {
			return strings.Compare(b.Date, a.Date)
		}
		return strings.Compare(a.Date, b.Date)
	})
	if len(p.Deadlines) > 40 {
		p.Deadlines = p.Deadlines[:40]
		truncated = true
	}
	deadlines := make([]map[string]any, 0, len(p.Deadlines))
	for _, d := range p.Deadlines {
		deadlines = append(deadlines, map[string]any{"date": d.Date, "name": d.Name, "priority": d.Priority, "done": d.Done, "cancelled": d.Cancelled, "note": clip(d.Note, 256)})
	}
	mcpJSON(w, 200, map[string]any{"project": project, "revision": rev, "entries": notes, "deadlines": deadlines, "truncated": truncated})
}

func (m *mcpAPI) call(w http.ResponseWriter, body []byte) {
	var req struct {
		Name string          `json:"name"`
		Args json.RawMessage `json:"arguments"`
	}
	if !mcpDecode(body, &req) {
		mcpFail(w, 400, "请求格式无效")
		return
	}
	args := req.Args
	if len(args) == 0 {
		args = []byte("{}")
	}
	if req.Name == "get_proposal" {
		var a struct {
			ID string `json:"id"`
		}
		if !mcpDecode(args, &a) {
			mcpFail(w, 400, "无效提案")
			return
		}
		p := m.lookup(a.ID)
		if p == nil {
			mcpFail(w, 404, "提案不存在")
			return
		}
		mcpStatus(w, p)
		return
	}
	m.store.mu.Lock()
	st, rev, err := m.store.read()
	m.store.mu.Unlock()
	if err != nil {
		mcpFail(w, 503, "项目数据暂不可用")
		return
	}
	if m.expires <= time.Now().UnixMilli() {
		mcpFail(w, 403, "授权已过期")
		return
	}
	switch req.Name {
	case "search_history":
		m.searchHistory(w, st, args)
		return
	case "review_period":
		m.reviewPeriod(w, st, args)
		return
	}
	if req.Name == "search_projects" {
		var a struct {
			Query string `json:"query"`
		}
		if !mcpDecode(args, &a) || utf8.RuneCountInString(a.Query) > 100 {
			mcpFail(w, 400, "搜索参数无效")
			return
		}
		projects := []mcpSummary{}
		for _, p := range st.Projects {
			if slices.Contains(m.projects, p.ID) && strings.Contains(strings.ToLower(p.Group+" "+p.Name), strings.ToLower(strings.TrimSpace(a.Query))) {
				projects = append(projects, mcpDescribe(p))
			}
		}
		m.audit("list", "")
		mcpJSON(w, 200, map[string]any{"projects": projects})
		return
	}
	var a struct {
		ProjectID string `json:"projectId"`
		Limit     int    `json:"limit"`
		Date      string `json:"date"`
		Text      string `json:"text"`
		Title     string `json:"title"`
		Revision  string `json:"revision"`
	}
	a.Limit = 10
	if !mcpDecode(args, &a) || a.Limit < 1 || a.Limit > 30 {
		mcpFail(w, 400, "项目参数无效")
		return
	}
	index := slices.IndexFunc(st.Projects, func(p Project) bool { return p.ID == a.ProjectID })
	if index < 0 || !slices.Contains(m.projects, a.ProjectID) {
		mcpFail(w, 403, "项目未授权")
		return
	}
	if req.Name == "get_project" {
		m.audit("recent", a.ProjectID)
		mcpProject(w, st.Projects[index], st.Entries, rev, a.Limit)
		return
	}
	if !m.proposals {
		mcpFail(w, 403, "本次授权仅允许读取")
		return
	}
	if rev != a.Revision {
		mcpFail(w, 409, "数据已变化，请重新读取")
		return
	}
	text, kind, maxLen := a.Text, "note", 2000
	switch req.Name {
	case "propose_deadline":
		text, kind, maxLen = a.Title, "deadline", 120
	case "propose_note":
	default:
		mcpFail(w, 400, "不支持此操作")
		return
	}
	text = strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n"))
	if !validDate(a.Date) || text == "" || utf8.RuneCountInString(text) > maxLen || strings.ContainsFunc(text, func(r rune) bool {
		return unicode.Is(unicode.Cf, r) || (unicode.IsControl(r) && (r != '\n' || kind == "deadline"))
	}) {
		mcpFail(w, 400, "提案日期、文本或长度无效")
		return
	}
	pending := 0
	for _, p := range m.requests {
		if p.Kind == kind && p.ProjectID == a.ProjectID && p.Text == text && p.Date == a.Date && p.Revision == rev {
			mcpStatus(w, p)
			return
		}
		if p.Status == "pending" {
			pending++
		}
	}
	if pending >= 10 || len(m.requests) >= 128 {
		mcpFail(w, 429, "提案过多，请先处理待审提案或重新授权")
		return
	}
	p := &mcpRequest{ID: randomKey(), Kind: kind, ProjectID: a.ProjectID, Date: a.Date, Text: text, Revision: rev, Expires: min(m.expires, time.Now().Add(10*time.Minute).UnixMilli()), Status: "pending"}
	m.requests = append(m.requests, p)
	mcpStatus(w, p)
}

// Never interpret proposed text as Markdown links, embeds, HTML, or commands.
func mcpLiteral(text string) string {
	var b strings.Builder
	for _, r := range text {
		if strings.ContainsRune("\\`*_{}[]<>()#+-!|~$=&", r) {
			b.WriteByte('\\')
		}
		b.WriteRune(r)
	}
	return b.String()
}

func (m *mcpAPI) apply(p *mcpRequest) error {
	m.store.mu.Lock()
	defer m.store.mu.Unlock()
	state, rev, err := m.store.read()
	if err != nil {
		return err
	}
	idx := slices.IndexFunc(state.Projects, func(x Project) bool { return x.ID == p.ProjectID })
	if rev != p.Revision || idx < 0 || !m.proposals || !slices.Contains(m.projects, p.ProjectID) || time.Now().UnixMilli() >= p.Expires {
		return errConflict
	}
	project := &state.Projects[idx]
	switch p.Kind {
	case "note":
		i := slices.IndexFunc(state.Entries, func(e Entry) bool { return e.ProjectID == p.ProjectID && e.Date == p.Date })
		if i < 0 {
			i = len(state.Entries)
			state.Entries = append(state.Entries, Entry{ProjectID: p.ProjectID, Date: p.Date, Kind: "none"})
		}
		entry := &state.Entries[i]
		if entry.Note != "" {
			entry.Note += "\n\n"
		}
		entry.Note += mcpLiteral(p.Text)
	case "deadline":
		project.Deadlines = append(project.Deadlines, Deadline{ID: p.ID, Name: p.Text, Date: p.Date, Priority: "中"})
	default:
		return errConflict
	}
	project.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
	if _, err = m.store.saveLocked(state, rev); err != nil {
		return err
	}
	p.Status = "applied"
	return nil
}
