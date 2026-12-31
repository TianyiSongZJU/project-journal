package main

import (
	"os"
	"slices"
	"time"
)

// The strip is local UI metadata, kept out of activity, review stamps and sync.
type unmatchedMinutes struct {
	DeviceID string           `json:"deviceId"`
	Days     map[string][]int `json:"days"`
}

// Older votes retained no timestamp for an unsuccessful match. Recover only
// what today's opt-in metadata confirms, never infer a miss from a blank minute.
// Called once per process with the vision lock held. JPEGs are not read.
func (a *AutoCollector) restoreUnmatchedToday(v *visionManager, today string) {
	if v.checkedPriorFrames || !v.state.Config.KeepToday || v.broken {
		return
	}
	v.checkedPriorFrames = true
	files, err := os.ReadDir(a.frameDir())
	if err != nil {
		return
	}
	for _, f := range files {
		name := f.Name()
		if !frameName.MatchString(name) || name[:10] != today {
			continue
		}
		stamp, err := time.ParseInLocation("2006-01-02_150405", name[:17], time.Local)
		if err != nil {
			continue
		}
		bucket := stamp.Unix() / 900 * 900
		r, _, err := a.readFrame(name, false)
		if err != nil || r.Status != "ok" || r.Project != "" {
			continue
		}
		key := visionSlot(bucket, r.App)
		vote, ok := v.state.Votes[key]
		if !ok || vote.Bucket != bucket {
			continue
		}
		vote.Unmatched |= 1 << ((stamp.Unix() - bucket) / 60)
		v.state.Votes[key] = vote
	}
}

func (a *AutoCollector) unmatchedVision() unmatchedMinutes {
	v := a.visionLocked()
	defer v.Unlock()
	now := time.Now()
	a.restoreUnmatchedToday(v, now.Format(time.DateOnly))
	out := unmatchedMinutes{DeviceID: a.log.DeviceID, Days: map[string][]int{}}
	for _, vote := range v.state.Votes {
		if vote.Unmatched == 0 || vote.Bucket < now.Unix()-30*86400 {
			continue
		}
		for i := 0; i < 15; i++ {
			if vote.Unmatched&(1<<i) == 0 {
				continue
			}
			at := time.Unix(vote.Bucket+int64(i)*60, 0)
			day := at.Format(time.DateOnly)
			out.Days[day] = append(out.Days[day], at.Hour()*60+at.Minute())
		}
	}
	for day, minutes := range out.Days {
		slices.Sort(minutes)
		out.Days[day] = slices.Compact(minutes)
	}
	return out
}
