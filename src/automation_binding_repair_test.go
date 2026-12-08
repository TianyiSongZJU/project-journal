package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func repairFixture(t *testing.T) (*AutoCollector, string, string) {
	t.Helper()
	a, st, rev, _ := autoFixture(t)
	st.Projects = append(st.Projects, Project{ID: "p2", Name: "其他项目", Color: "#879E86", Deadlines: []Deadline{}})
	if _, err := a.store.save(st, rev); err != nil {
		t.Fatal(err)
	}
	other := filepath.Join(t.TempDir(), "History")
	if err := os.MkdirAll(other, 0700); err != nil {
		t.Fatal(err)
	}
	c, base := a.configSnapshot()
	c = copyFolderConfig(c)
	c.Enabled = false
	c.Bindings = append(c.Bindings, AutoBinding{ProjectID: "p2", Path: other})
	if err := a.saveConfig(c, base); err != nil {
		t.Fatal(err)
	}
	cfg, _ := a.configSnapshot()
	return a, cfg.Bindings[0].Path, cfg.Bindings[1].Path
}
func TestMissingOtherFolderDoesNotBlockUnbindAndNewBinding(t *testing.T) {
	a, _, other := repairFixture(t)
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	added := c.Bindings[1].AddedAt
	if err := os.RemoveAll(other); err != nil {
		t.Fatal(err)
	}
	c.Bindings = c.Bindings[1:]
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal("unrelated missing folder blocked removal", err)
	}
	got, rev := a.configSnapshot()
	if len(got.Bindings) != 1 || got.Bindings[0].ProjectID != "p2" || got.Bindings[0].AddedAt != added {
		t.Fatal("removed binding returned or untouched binding changed", got.Bindings)
	}
	target := t.TempDir()
	c = copyFolderConfig(got)
	c.Bindings = append(c.Bindings, AutoBinding{ProjectID: "p1", Path: target})
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal("unrelated missing folder blocked new binding", err)
	}
	reopened, err := newAutoCollector(a.store, a.home)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.close()
	persisted, _ := reopened.configSnapshot()
	if len(persisted.Bindings) != 2 || persisted.Bindings[0].Path != other {
		t.Fatal("binding changes not persisted", persisted.Bindings)
	}
	issues := autoBindingIssues(persisted)
	if len(issues) != 1 || issues[0].ProjectID != "p2" || issues[0].Path != other || issues[0].Message != "资料夹不存在" {
		t.Fatal("missing folder not identified in its own project", issues)
	}
}
func TestMissingOtherFolderDoesNotBlockRelocation(t *testing.T) {
	a, root, other := repairFixture(t)
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	added := c.Bindings[0].AddedAt
	target := root + "-moved"
	if err := os.Rename(root, target); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(target) })
	os.RemoveAll(other)
	c.Bindings[0].Path = target
	c.Bindings[0].RelocateFrom = root
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal(err)
	}
	got, _ := a.configSnapshot()
	if got.Bindings[0].SourceRoot != root || got.Bindings[0].AddedAt != added || got.Bindings[1].Path != other {
		t.Fatal("relocation identity or unrelated binding changed", got.Bindings)
	}
}
func TestNewUnavailableFolderStillRejectedWithoutPublishingConfig(t *testing.T) {
	a, _, other := repairFixture(t)
	os.RemoveAll(other)
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	bad := filepath.Join(t.TempDir(), "does-not-exist")
	c.Bindings[0].Path = bad
	if err := a.saveConfig(c, rev); err == nil || !strings.Contains(err.Error(), bad) {
		t.Fatal("new invalid path accepted or wrong path reported", err)
	}
	_, after := a.configSnapshot()
	if after != rev {
		t.Fatal("failed save published config")
	}
}
func TestUnavailableBindingsCanBeRemovedOneAtATime(t *testing.T) {
	a, root, other := repairFixture(t)
	os.RemoveAll(root)
	os.RemoveAll(other)
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	c.Bindings = c.Bindings[1:]
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal(err)
	}
	c, rev = a.configSnapshot()
	c = copyFolderConfig(c)
	c.Bindings = nil
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal(err)
	}
	got, _ := a.configSnapshot()
	if len(got.Bindings) != 0 {
		t.Fatal("deleted binding resurrected")
	}
}
func TestMissingPathCannotBeGrandfatheredAcrossProjects(t *testing.T) {
	a, root, _ := repairFixture(t)
	os.RemoveAll(root)
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	c.Bindings[0].ProjectID = "p2"
	if err := a.saveConfig(c, rev); err == nil {
		t.Fatal("new owner bypassed validation")
	}
}
func TestUnavailableBindingIssuesIncludeNonDirectories(t *testing.T) {
	file := filepath.Join(t.TempDir(), "file")
	os.WriteFile(file, []byte("test"), 0600)
	c := AutoConfig{Bindings: []AutoBinding{{ProjectID: "p1", Path: file}}}
	issues := autoBindingIssues(c)
	if availableBindingFolder(file) || len(issues) != 1 || issues[0].Message != "路径不是资料夹" {
		t.Fatal("file treated as a folder", issues)
	}
}

func TestRelocateParentPreservesUnavailableNestedBinding(t *testing.T) {
	a, root, _ := repairFixture(t)
	child := filepath.Join(root, "课程", "History")
	if err := os.MkdirAll(child, 0700); err != nil {
		t.Fatal(err)
	}
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	c.Bindings[1].Path = child
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal(err)
	}
	c, rev = a.configSnapshot()
	c = copyFolderConfig(c)
	added := c.Bindings[1].AddedAt
	os.RemoveAll(child)
	target := root + "-relocated"
	if err := os.Rename(root, target); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(target) })
	newChild := filepath.Join(target, "课程", "History")
	c.Bindings[0].Path = target
	c.Bindings[0].RelocateFrom = root
	c.Bindings[1].Path = newChild
	c.Bindings[1].RelocateFrom = child
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal("missing nested binding blocked parent relocation", err)
	}
	got, _ := a.configSnapshot()
	b := got.Bindings[1]
	if b.Path != newChild || b.SourceRoot != child || b.AddedAt != added {
		t.Fatal("nested binding lineage changed", b)
	}
	issues := autoBindingIssues(got)
	if len(issues) != 1 || issues[0].ProjectID != "p2" {
		t.Fatal(issues)
	}
}
func TestRelocateParentCannotIntroduceUnrelatedMissingChildPath(t *testing.T) {
	a, root, _ := repairFixture(t)
	child := filepath.Join(root, "child")
	os.MkdirAll(child, 0700)
	c, rev := a.configSnapshot()
	c = copyFolderConfig(c)
	c.Bindings[1].Path = child
	if err := a.saveConfig(c, rev); err != nil {
		t.Fatal(err)
	}
	c, rev = a.configSnapshot()
	c = copyFolderConfig(c)
	target := root + "-relocated"
	if err := os.Rename(root, target); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(target) })
	c.Bindings[0].Path = target
	c.Bindings[0].RelocateFrom = root
	c.Bindings[1].Path = filepath.Join(target, "unrelated-missing")
	c.Bindings[1].RelocateFrom = child
	if err := a.saveConfig(c, rev); err == nil {
		t.Fatal("arbitrary invalid child path accepted")
	}
}
