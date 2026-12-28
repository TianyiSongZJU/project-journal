package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestVisionDynamicCandidates(t *testing.T) {
	projects := []Project{{ID: "a"}, {ID: "b", Completed: true}, {ID: "c", Completed: true}}
	c := visionConfig{Projects: []string{"a", "b"}, Unfinished: true}
	check := func(want ...string) {
		t.Helper()
		items, ids := c.candidates(projects)
		if !slices.Equal(ids, want) || len(items) != len(ids) {
			t.Fatal(ids, want)
		}
		for i, item := range items {
			if item.N != i+1 {
				t.Fatal("numbering")
			}
		}
	}
	check("a", "b")
	projects = append(projects, Project{ID: "d"})
	projects[2].Completed = false
	check("a", "b", "c", "d")
	projects[0].Completed = true
	projects[3].Completed = true
	check("a", "b", "c")
	c.Unfinished = false
	check("a", "b")
}
func TestTodayFrameExpiry(t *testing.T) {
	a := AutoCollector{home: t.TempDir()}
	block, _ := aes.NewCipher(make([]byte, 32))
	a.vision.seal, _ = cipher.NewGCMWithRandomNonce(block)
	stamp := time.Now()
	raw := []byte("private foreground jpeg")
	record := visionRecord{App: "private application", Project: "p", Status: "ok", Reply: "private response"}
	describeFrame([]visionCandidate{{1, "private project", ""}}, visionResult{Choice: 1, Confidence: 98, Basis: "title"}, &record)
	if e := a.keepFrame(stamp, record, raw); e != nil {
		t.Fatal(e)
	}
	entries, e := os.ReadDir(a.frameDir())
	if e != nil || len(entries) != 1 {
		t.Fatal(entries, e)
	}
	id := entries[0].Name()
	path := filepath.Join(a.frameDir(), id)
	data, _ := os.ReadFile(path)
	if bytes.Contains(data, []byte("private")) {
		t.Fatal("unencrypted")
	}
	row, b, e := a.readFrame(id, true)
	if e != nil || row.Choice != "private project" || row.Reply != record.Reply || !bytes.Equal(b, raw) {
		t.Fatal(row, e)
	}
	if _, _, e = a.readFrame("../"+id, true); e == nil {
		t.Fatal("path")
	}
	other := filepath.Join(a.frameDir(), "notes.txt")
	if e = os.WriteFile(other, []byte("leave"), 0600); e != nil {
		t.Fatal(e)
	}
	if e = a.cleanFrames(stamp, false); e != nil {
		t.Fatal(e)
	}
	data[len(data)-1] ^= 1
	if e = os.WriteFile(path, data, 0600); e != nil {
		t.Fatal(e)
	}
	if _, _, e = a.readFrame(id, true); e == nil {
		t.Fatal("accepted modified frame")
	}
	if e = a.cleanFrames(stamp.AddDate(0, 0, 1), false); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(path); !os.IsNotExist(e) {
		t.Fatal("expired screenshot still present")
	}
	if _, e = os.Stat(other); e != nil {
		t.Fatal("removed unrelated file")
	}
}
