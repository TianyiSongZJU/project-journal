package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func bindingTimeline(t *testing.T, a *AutoCollector) ([]AutoEvidence, map[string]string) {
	t.Helper()
	w := httptest.NewRecorder()
	a.handleTimeline(w, httptest.NewRequest("GET", "/api/auto/timeline", nil))
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var v struct {
		Evidence   []AutoEvidence    `json:"evidence"`
		DateStamps map[string]string `json:"dateStamps"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v.Evidence, v.DateStamps
}
func TestBindingCorrectionExcludesWrongLocalFilesWithoutDeletingHistory(t *testing.T) {
	a, _, _, root := autoFixture(t)
	file := filepath.Join(root, "误绑定文件.pptx")
	os.WriteFile(file, []byte("old"), 0600)
	a.ingestPaths([]string{file})
	before, _ := json.Marshal(a.log.Evidence)
	a.config.Bindings[0].Path = t.TempDir()
	visible, _ := bindingTimeline(t, a)
	if len(visible) != 0 {
		t.Fatal("wrong folder remains in visible clues", visible)
	}
	after, _ := json.Marshal(a.log.Evidence)
	if string(before) != string(after) {
		t.Fatal("correcting bindings rewrote raw history")
	}
	w := httptest.NewRecorder()
	a.handle(w, httptest.NewRequest("GET", "/api/auto", nil))
	var v struct {
		Drafts []AutoDraft `json:"drafts"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	if len(v.Drafts) != 0 {
		t.Fatal("wrong clues remain in suggestions")
	}
}
func TestCurrentBindingsCanReassignFilesAndPreserveOtherDevicesAndNotes(t *testing.T) {
	local := "mac"
	old := "/old/files"
	e := AutoEvidence{ID: "mac/file", Kind: "file", ProjectID: "p1", Path: old + "/a.pptx", RelativePath: "a.pptx"}
	note := e
	note.ID = "mac/note"
	note.Source = journalNoteSource
	own := AutoLog{DeviceID: local, Evidence: map[string]AutoEvidence{e.ID: e, note.ID: note}}
	remote := AutoLog{DeviceID: "windows", Evidence: map[string]AutoEvidence{e.ID: e}}
	c := AutoConfig{Bindings: []AutoBinding{{ProjectID: "p1", Path: "/correct/files"}, {ProjectID: "p2", Path: old}}}
	got := currentBindingLogs([]AutoLog{own, remote}, c, local)
	if got[0].Evidence[e.ID].ProjectID != "p2" || got[0].Evidence[note.ID].ProjectID != "p1" || got[1].Evidence[e.ID].ProjectID != "p1" || own.Evidence[e.ID].ProjectID != "p1" {
		t.Fatal("scope, journal notes or raw ownership changed", got)
	}
}
func TestRelocatedClueUsesCurrentPathWithoutChangingReviewStamp(t *testing.T) {
	a, _, _, root := autoFixture(t)
	root, _ = filepath.EvalSymlinks(root)
	a.config.Bindings[0].Path = root
	file := filepath.Join(root, "汇报.pptx")
	os.WriteFile(file, []byte("same file"), 0600)
	a.ingestPaths([]string{file})
	before, stamps := bindingTimeline(t, a)
	raw, _ := json.Marshal(a.log.Evidence)
	target := root + "-moved"
	if err := os.Rename(root, target); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(target) })
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	c.Enabled = false
	c.Bindings[0].Path = target
	c.Bindings[0].RelocateFrom = root
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal(err)
	}
	after, next := bindingTimeline(t, a)
	if len(before) != 1 || len(after) != 1 || after[0].Path != filepath.Join(target, "汇报.pptx") || !reflect.DeepEqual(stamps, next) {
		t.Fatal("relocation created unread evidence or retained old displayed path", after, stamps, next)
	}
	got, _ := json.Marshal(a.log.Evidence)
	if string(raw) != string(got) {
		t.Fatal("history rewritten")
	}
}
func TestScopedHistoryScanRebuildsNewFolderDatesWithoutInventingWork(t *testing.T) {
	a, _, _, root := autoFixture(t)
	wrong := filepath.Join(root, "wrong.pptx")
	os.WriteFile(wrong, []byte("wrong"), 0600)
	a.ingestPaths([]string{wrong})
	correct := t.TempDir()
	file := filepath.Join(correct, "correct.pptx")
	os.WriteFile(file, []byte("correct"), 0600)
	past := time.Now().Add(-time.Hour)
	os.Chtimes(file, past, past)
	other := t.TempDir()
	os.WriteFile(filepath.Join(other, "other.pptx"), []byte("other"), 0600)
	a.config.Bindings = []AutoBinding{{ProjectID: "p1", Path: correct, AddedAt: time.Now().UTC().Format(time.RFC3339Nano)}, {ProjectID: "p2", Path: other}}
	state, _, _ := a.store.read()
	a.inspectFile(file, false, true)
	for _, e := range a.log.Evidence {
		if e.Path == file {
			t.Fatal("normal baseline became work")
		}
	}
	a.scanProjects(true, make(chan struct{}), "p1")
	found := false
	for _, e := range a.log.Evidence {
		if e.Path == file {
			found = true
			if len(e.Touches) != 0 || e.Source != "文件日期" {
				t.Fatal("history scan invented live modifications", e)
			}
		}
		if e.ProjectID == "p2" {
			t.Fatal("scoped scan imported unrelated files")
		}
	}
	if !found {
		t.Fatal("new folder's older files not imported")
	}
	after, _, _ := a.store.read()
	if !reflect.DeepEqual(state.Entries, after.Entries) || !reflect.DeepEqual(state.Projects, after.Projects) {
		t.Fatal("rescan changed confirmed records")
	}
	visible, _ := bindingTimeline(t, a)
	for _, e := range visible {
		if e.Path == wrong {
			t.Fatal("old wrong binding remains visible")
		}
	}
}
func TestScopedScanCanReplaceBackgroundScanAndRejectUnknownProjects(t *testing.T) {
	a, _, _, _ := autoFixture(t)
	old := make(chan struct{})
	a.scanCancel = old
	a.stats.Status = "正在核对文件日期"
	w := httptest.NewRecorder()
	a.handle(w, httptest.NewRequest("POST", "/api/auto/scan", strings.NewReader(`{"projectIds":["p1"]}`)))
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	select {
	case <-old:
	default:
		t.Fatal("background scan not replaced")
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		a.mu.Lock()
		running := strings.HasPrefix(a.stats.Status, "正在")
		a.mu.Unlock()
		if !running {
			break
		}
		time.Sleep(time.Millisecond * 10)
	}
	w = httptest.NewRecorder()
	a.handle(w, httptest.NewRequest("POST", "/api/auto/scan", strings.NewReader(`{"projectIds":["unknown"]}`)))
	if w.Code != 400 {
		t.Fatal("unbound project accepted", w.Code)
	}
}
func TestHistoryRescanRetainsExistingObservationMetadata(t *testing.T) {
	a, _, _, root := autoFixture(t)
	file := filepath.Join(root, "same.pptx")
	os.WriteFile(file, []byte("same"), 0600)
	a.ingestPaths([]string{file})
	before, _ := json.Marshal(a.log.Evidence)
	a.scanProjects(true, make(chan struct{}), "p1")
	after, _ := json.Marshal(a.log.Evidence)
	if string(before) != string(after) {
		t.Fatal("unchanged file observations were rewritten")
	}
}

func TestCorrectedParentBindingHidesMissingWrongHistorySubfolder(t *testing.T) {
	a, _, _, parent := autoFixture(t)
	child := filepath.Join(parent, "History")
	os.MkdirAll(child, 0700)
	child, _ = filepath.EvalSymlinks(child)
	file := filepath.Join(child, "misbound-document.pptx")
	os.WriteFile(file, []byte("old"), 0600)
	a.config.Bindings[0].Path = child
	a.ingestPaths([]string{file})
	os.RemoveAll(child)
	parent, _ = filepath.EvalSymlinks(parent)
	a.config.Bindings[0].Path = parent
	visible, _ := bindingTimeline(t, a)
	if len(visible) != 0 {
		t.Fatal("missing old History files still shown under corrected parent", visible)
	}
	if len(a.log.Evidence) != 1 {
		t.Fatal("raw evidence was deleted")
	}
	if pid := a.matchActivity(AutoActivity{Title: "misbound-document - PowerPoint"}, a.config); pid != "" {
		t.Fatal("stale filename cache still matches the wrong file", pid)
	}
}

func TestMultipleRelocationsUseStableFileIdentity(t *testing.T) {
	original := "/original/project"
	rel := "report.pptx"
	id := "mac/2026-12-08/" + shortHash("p1/"+pathKey(filepath.Join(original, rel)))
	e := AutoEvidence{ID: id, Date: "2026-12-08", ProjectID: "p1", Kind: "file", Path: "/intermediate/project/report.pptx", RelativePath: rel}
	c := AutoConfig{Bindings: []AutoBinding{{ProjectID: "p1", Path: "/final/project", SourceRoot: original}}}
	got := currentBindingLogs([]AutoLog{{DeviceID: "mac", Evidence: map[string]AutoEvidence{id: e}}}, c, "mac")
	if got[0].Evidence[id].Path != filepath.Join(c.Bindings[0].Path, rel) || e.Path != "/intermediate/project/report.pptx" {
		t.Fatal("repeated relocation did not resolve current path", got)
	}
}
