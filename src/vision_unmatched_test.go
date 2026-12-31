package main

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestUnmatchedOnlySuccessfulLocalSamples(t *testing.T) {
	a, _, _, _ := autoFixture(t)
	now := time.Now()
	day := now.Format(time.DateOnly)
	minute := now.Hour()*60 + now.Minute()
	v := a.visionLocked()
	v.state.vote(now.Unix(), "ChatGPT", "", 120)
	v.state.vote(now.Unix(), "ChatGPT", "", 120)
	v.state.vote(now.Unix(), "Other", "", 120)
	v.state.vote(now.Unix(), "Other", "p1", 120, 98)
	v.Unlock()
	got := a.unmatchedVision()
	if !slices.Equal(got.Days[day], []int{minute}) || got.DeviceID != a.log.DeviceID {
		t.Fatal(got)
	}
	votes := a.localVisionVotes()
	bucket := now.Unix() / 900 * 900
	if votes[visionSlot(bucket, "ChatGPT")].Clues[minute%15/5].Count != 0 ||
		votes[visionSlot(bucket, "Other")].Clues[minute%15/5].Count != 1 {
		t.Fatal("match count changed")
	}
	log := emptyAutoLog(a.log.DeviceID, "Mac")
	parts := make([]byte, 15)
	parts[minute%15] = 60
	log.AppUsage["sample"] = AutoAppUsage{Date: day, App: "ChatGPT", Slots: map[int64]int64{bucket: 60}, Parts: map[int64][]byte{bucket: parts}}
	attachMinuteMatches([]AutoLog{log}, a.log.DeviceID, votes)
	raw, _ := json.Marshal(log)
	if strings.Contains(string(raw), "unmatched") {
		t.Fatal("local metadata entered sync")
	}
}

func TestRestoreOnlyVerifiedUnmatchedHeaders(t *testing.T) {
	a, _, _, _ := autoFixture(t)
	v := a.visionLocked()
	block, _ := aes.NewCipher(make([]byte, 32))
	v.seal, _ = cipher.NewGCMWithRandomNonce(block)
	v.state.Config.KeepToday = true
	stamp := time.Now().Truncate(time.Hour)
	for i, r := range []visionRecord{{Status: "ok"}, {Status: "error"}, {Status: "ok", Project: "p1"}, {Status: "ok"}} {
		instant := stamp.Add(time.Duration(i) * time.Minute)
		r.App = "sample"
		if i == 3 {
			r.App = "no-vote"
		}
		if err := a.keepFrame(instant, r, []byte("not an image")); err != nil {
			t.Fatal(err)
		}
	}
	bucket := stamp.Unix() / 900 * 900
	v.state.Votes[visionSlot(bucket, "sample")] = visionVote{Bucket: bucket}
	v.Unlock()
	got := a.unmatchedVision()
	if !slices.Equal(got.Days[stamp.Format(time.DateOnly)], []int{stamp.Hour() * 60}) {
		t.Fatal(got)
	}
}
