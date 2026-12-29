package main

import "time"

func validMinutes(parts []byte, seconds int64) bool {
	if len(parts) != 15 {
		return false
	}
	total := int64(0)
	for _, s := range parts {
		if s > 60 {
			return false
		}
		total += int64(s)
	}
	return total == seconds
}

// Sparse masks distinguish unavailable telemetry from known inactivity.
// These rows have no Slots, so they never create app activity or billable time.
func (a *AutoCollector) markIdle(start, end time.Time) {
	if start.IsZero() || !end.After(start) {
		return
	}
	if end.Sub(start) > 30*24*time.Hour {
		start = end.Add(-30 * 24 * time.Hour)
	}
	if a.log.AppUsage == nil {
		a.log.AppUsage = map[string]AutoAppUsage{}
	}
	for t := start.Unix() / 60 * 60; t < end.Unix(); t += 60 {
		date := time.Unix(t, 0).In(time.Local).Format("2006-01-02")
		key := date + "/idle"
		row := a.log.AppUsage[key]
		if row.Idle == nil {
			row.Date = date
			row.Idle = map[int64]uint16{}
		}
		bucket := t / 900 * 900
		bit := uint16(1) << ((t - bucket) / 60)
		if row.Idle[bucket]&bit == 0 {
			row.Idle[bucket] |= bit
			a.log.AppUsage[key] = row
			a.dirty = true
			a.scheduleLocked()
		}
	}
}

// Only enrich the detached cloud copy. Older data stays local. Votes contain
// counts and project IDs, never model text, window titles or image data.
func attachMinuteMatches(logs []AutoLog, device string, votes map[string]visionVote) {
	for _, l := range logs {
		if l.DeviceID != device {
			continue
		}
		for k, u := range l.AppUsage {
			if u.ProjectID != "" {
				continue
			}
			for bucket, parts := range u.Parts {
				if !validMinutes(parts, u.Slots[bucket]) {
					continue
				}
				v, ok := votes[visionSlot(bucket, u.App)]
				if !ok {
					continue
				}
				if u.Matches == nil {
					u.Matches = map[int64][3]visionClue{}
				}
				u.Matches[bucket] = v.Clues
			}
			l.AppUsage[k] = u
		}
	}
}
