package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestCloudActivityCacheDoesNotRewriteSharedDevices(t *testing.T) {
	a, _, _, _ := autoFixture(t)
	peer := emptyAutoLog("peer", "Mac")
	peer.Evidence["file"] = AutoEvidence{ID: "file", Date: "2026-12-14", Kind: "file", Name: "before"}
	paths := map[string][]byte{}
	for name, p := range partitionAutoLog(peer) {
		data, e := diskJSON(p)
		if e != nil {
			t.Fatal(e)
		}
		path := storagePath(a.store.dir, "自动记录", "peer", name+".json")
		os.MkdirAll(filepath.Dir(path), 0700)
		if e = os.WriteFile(path, data, 0600); e != nil {
			t.Fatal(e)
		}
		paths[path] = data
	}
	item := peer.Evidence["file"]
	item.Name = "received"
	peer.Evidence["file"] = item
	if e := a.importCloudLogs(map[string]*AutoLog{"peer": &peer}, a.log.DeviceID); e != nil {
		t.Fatal(e)
	}
	for path, want := range paths {
		got, e := os.ReadFile(path)
		if e != nil || !bytes.Equal(got, want) {
			t.Fatal("remote import changed shared device file", path)
		}
	}
	// Restarting keeps remote activity available without writing to shared storage.
	reader := &AutoCollector{store: a.store, home: a.home, log: emptyAutoLog(a.log.DeviceID, "local")}
	logs, w := reader.collectLogs(false)
	if len(w) > 0 {
		t.Fatal(w)
	}
	found := false
	for _, l := range logs {
		if l.DeviceID == "peer" {
			found = l.Evidence["file"].Name == "received"
		}
	}
	if !found {
		t.Fatal("remote cache not visible after restart")
	}
	fresh := emptyAutoLog("fresh", "Other")
	if e := a.importCloudLogs(map[string]*AutoLog{"fresh": &fresh}, a.log.DeviceID); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(storagePath(a.store.dir, "自动记录", "fresh")); !os.IsNotExist(e) {
		t.Fatal("created foreign shared directory")
	}
	// Import cannot alter the running collector's cache or records.
	own := emptyAutoLog(a.log.DeviceID, "spoof")
	if e := a.importCloudLogs(map[string]*AutoLog{a.log.DeviceID: &own}, "different"); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(a.home, "cloud-activity", a.log.DeviceID+".json")); !os.IsNotExist(e) {
		t.Fatal("cached own device")
	}
}
func TestCloudPeerCannotReviseOwnerActivityWithNewerClock(t *testing.T) {
	k := "log/mac/e/file"
	local := cloudBook{k: {Value: "owner", Clock: [2]uint64{1, 0}}}
	remote := cloudBook{k: {Value: "stale relay", Clock: [2]uint64{2, 5}}}
	got, _ := cloudMerge(local, remote, 0, "mac", "win", false, false)
	if got[k].Value != "owner" {
		t.Fatal("peer overwrote owner's activity")
	}
}
