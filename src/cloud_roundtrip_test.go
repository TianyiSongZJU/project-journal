package main

import (
	"maps"
	"os"
	"path/filepath"
	"testing"
)

func TestCloudRoundtripCopy(t *testing.T) {
	root := os.Getenv("JOURNAL_TEST_COPY")
	if root == "" {
		t.Skip("requires isolated copy")
	}
	s := &Store{dir: root}
	a, e := newAutoCollector(s, t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	st, _, e := s.read()
	if e != nil {
		t.Fatal(e)
	}
	logs, w := a.collectLogs(false)
	if len(w) > 0 {
		t.Fatal("invalid activity")
	}
	records := cloudRecords(st, logs)
	restored, other, e := records.unpack()
	if e != nil {
		t.Fatal(e)
	}
	var copyLogs []AutoLog
	for _, l := range other {
		copyLogs = append(copyLogs, *l)
	}
	if !maps.Equal(records, cloudRecords(restored, copyLogs)) {
		t.Fatal("roundtrip mismatch")
	}
	fresh := &Store{dir: filepath.Join(t.TempDir(), "data")}
	ensureStorageLayout(fresh.dir)
	if _, e = fresh.save(restored, "new"); e != nil {
		t.Fatal(e)
	}
	second := &AutoCollector{home: t.TempDir(), store: fresh, log: emptyAutoLog("test", "test")}
	if e = second.importCloudLogs(other, "test"); e != nil {
		t.Fatal(e)
	}
	read, _, e := fresh.read()
	if e != nil {
		t.Fatal(e)
	}
	copyLogs, w = second.collectLogs(false)
	if len(w) > 0 {
		t.Fatal(w)
	}
	result := cloudRecords(read, copyLogs)
	for k, v := range records {
		if result[k] != v {
			t.Fatal("changed after save", revision([]byte(k)))
		}
	}
	t.Log(len(st.Projects), len(st.Entries), len(st.Weekly), len(logs), len(records), len(packCloud([]byte(encoded(cloudChanges(nil, records, 0))))))
}
