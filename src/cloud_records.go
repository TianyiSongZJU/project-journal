package main

import (
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Two independent writers. A blank value is a durable tombstone.
type cloudItem struct {
	Clock [2]uint64
	Value string `json:",omitempty"`
}
type cloudBook map[string]cloudItem

func encoded(v any) string              { b, _ := json.Marshal(v); return string(b) }
func (b cloudBook) add(k string, v any) { b[k] = cloudItem{Value: encoded(v)} }
func cloudRecords(s State, logs []AutoLog) cloudBook {
	b := cloudBook{}
	order := []string{}
	for _, p := range s.Projects {
		order = append(order, p.ID)
		ids := []string{}
		for _, d := range p.Deadlines {
			ids = append(ids, d.ID)
			b.add("deadline/"+p.ID+"/"+d.ID, d)
		}
		b.add("tasks/"+p.ID, ids)
		p.Deadlines = nil
		b.add("project/"+p.ID, p)
	}
	b.add("order", order)
	for _, e := range s.Entries {
		b.add("entry/"+entryKey(e), e)
	}
	for k, v := range s.Weekly {
		b.add("week/"+k, v)
	}
	for k, v := range s.AutoReviewed {
		b.add("review/"+k, v)
	}
	for k, v := range s.TimelineDays {
		b.add("day/"+k, v)
	}
	for k, v := range s.TimelineRead {
		b.add("read/"+k, v)
	}
	b.add("settings", s.Settings)
	for _, l := range logs {
		prefix := "log/" + l.DeviceID + "/"
		b.add(prefix+"name", l.DeviceName)
		for k, v := range l.Evidence {
			b.add(prefix+"e/"+k, v)
		}
		for k, v := range l.AppUsage {
			b.add(prefix+"a/"+k, v)
		}
		for k, v := range l.Index {
			b.add(prefix+"i/"+k, v)
		}
		for k, v := range l.Edits {
			b.add(prefix+"d/"+k, v)
		}
	}
	return b
}
func cloudOrdered[T any](m map[string]T, order []string) []T {
	out := []T{}
	for _, k := range order {
		if v, ok := m[k]; ok {
			out = append(out, v)
			delete(m, k)
		}
	}
	for _, k := range slices.Sorted(maps.Keys(m)) {
		out = append(out, m[k])
	}
	return out
}
func cloudDecode[T any](m map[string]T, k, v string) error {
	var x T
	if err := json.Unmarshal([]byte(v), &x); err != nil {
		return err
	}
	m[k] = x
	return nil
}
func (b cloudBook) unpack() (State, map[string]*AutoLog, error) {
	s := emptyState()
	s.Weekly = map[string]WeekJournal{}
	s.AutoReviewed = map[string]AutoMark{}
	s.TimelineDays = map[string]TimelineDay{}
	s.TimelineRead = map[string]string{}
	projects := map[string]Project{}
	tasks := map[string]map[string]Deadline{}
	ids := map[string][]string{}
	entries := map[string]Entry{}
	logs := map[string]*AutoLog{}
	var order []string
	bad := errors.New("云端记录不完整或不兼容，已停止合并")
	for key, r := range b {
		v := r.Value
		if v == "" {
			continue
		}
		kind, k, _ := strings.Cut(key, "/")
		var err error
		switch kind {
		case "order":
			err = json.Unmarshal([]byte(v), &order)
		case "settings":
			err = json.Unmarshal([]byte(v), &s.Settings)
		case "project":
			err = cloudDecode(projects, k, v)
		case "entry":
			err = cloudDecode(entries, k, v)
		case "week":
			err = cloudDecode(s.Weekly, k, v)
		case "read":
			err = cloudDecode(s.TimelineRead, k, v)
		case "review":
			err = cloudDecode(s.AutoReviewed, k, v)
		case "day":
			err = cloudDecode(s.TimelineDays, k, v)
		case "tasks":
			err = cloudDecode(ids, k, v)
		case "deadline":
			p, id, _ := strings.Cut(k, "/")
			if tasks[p] == nil {
				tasks[p] = map[string]Deadline{}
			}
			err = cloudDecode(tasks[p], id, v)
		case "log":
			id, rest, _ := strings.Cut(k, "/")
			if !validID.MatchString(id) {
				return s, nil, bad
			}
			l := logs[id]
			if l == nil {
				x := emptyAutoLog(id, "")
				l = &x
				logs[id] = l
			}
			part, n, _ := strings.Cut(rest, "/")
			switch part {
			case "name":
				err = json.Unmarshal([]byte(v), &l.DeviceName)
			case "e":
				err = cloudDecode(l.Evidence, n, v)
			case "a":
				err = cloudDecode(l.AppUsage, n, v)
			case "d":
				err = cloudDecode(l.Edits, n, v)
			case "i":
				err = cloudDecode(l.Index, n, v)
			default:
				return s, nil, bad
			}
		default:
			return s, nil, bad
		}
		if err != nil {
			return s, nil, bad
		}
	}
	for id := range tasks {
		if _, ok := projects[id]; !ok {
			return s, nil, bad
		}
	}
	for id, p := range projects {
		p.Deadlines = cloudOrdered(tasks[id], ids[id])
		projects[id] = p
	}
	s.Projects = cloudOrdered(projects, order)
	s.Entries = cloudOrdered(entries, nil)
	return s, logs, validate(s)
}
func cloudChanges(base, now cloudBook, slot int) cloudBook {
	out := maps.Clone(base)
	if out == nil {
		out = cloudBook{}
	}
	for k, r := range now {
		old := base[k]
		if old.Value != r.Value {
			old.Value = r.Value
			old.Clock[slot]++
			out[k] = old
		}
	}
	for k, r := range base {
		if _, ok := now[k]; !ok && r.Value != "" && !strings.HasPrefix(k, "log/") {
			r.Clock[slot]++
			r.Value = ""
			out[k] = r
		}
	}
	return out
}
func cloudMerge(local, peer cloudBook, slot int, own, other string, resolve, rejoin bool) (cloudBook, bool) {
	out := maps.Clone(local)
	conflict := false
	for k, r := range peer {
		l := local[k]
		if r == l {
			continue
		}
		// A peer may relay a stale copy of our activity, but cannot revise it.
		if own != other && strings.HasPrefix(k, "log/"+own+"/") && l.Value != "" {
			l.Clock = [2]uint64{max(l.Clock[0], r.Clock[0]), max(l.Clock[1], r.Clock[1])}
			out[k] = l
			continue
		}
		a, b := l.Clock, r.Clock
		if a[0] >= b[0] && a[1] >= b[1] && a != b {
			continue
		}
		// A reinstallation has no shared checkpoint for its own existing records.
		independent := rejoin && l.Value != "" && l.Value != r.Value && !strings.HasPrefix(k, "log/")
		if !independent && b[0] >= a[0] && b[1] >= a[1] && a != b {
			out[k] = r
			continue
		}
		if l.Value != r.Value {
			switch {
			case strings.HasPrefix(k, "log/"+other+"/"):
				l.Value = r.Value
			case strings.HasPrefix(k, "log/"+own+"/"):
			case strings.HasPrefix(k, "log/"):
				if r.Value > l.Value {
					l.Value = r.Value
				}
			case k == "order" || strings.HasPrefix(k, "tasks/"):
				var x, y []string
				json.Unmarshal([]byte(l.Value), &x)
				json.Unmarshal([]byte(r.Value), &y)
				if slot == 1 {
					x, y = y, x
				}
				seen := map[string]bool{}
				z := []string{}
				for _, id := range append(x, y...) {
					if !seen[id] {
						z = append(z, id)
						seen[id] = true
					}
				}
				l.Value = encoded(z)
			case strings.HasPrefix(k, "project/"):
				var x, y Project
				json.Unmarshal([]byte(l.Value), &x)
				json.Unmarshal([]byte(r.Value), &y)
				x.UpdatedAt = max(x.UpdatedAt, y.UpdatedAt)
				y.UpdatedAt = x.UpdatedAt
				if encoded(x) == encoded(y) && l.Value != "" && r.Value != "" {
					l.Value = encoded(x)
				} else {
					conflict = true
				}
			default:
				conflict = true
			}
		}
		l.Clock = [2]uint64{max(a[0], b[0]), max(a[1], b[1])}
		if resolve && l.Value != r.Value {
			l.Clock[slot]++
		}
		out[k] = l
	}
	return out, conflict && !resolve
}

// Remote activity is a local cache, never a second writer in the shared device directory.
func (a *AutoCollector) importCloudLogs(logs map[string]*AutoLog, own string) error {
	if a.home == "" {
		return errors.New("本机线索缓存目录未配置")
	}
	for id, l := range logs {
		if id == own || id == a.log.DeviceID {
			continue
		}
		if !validID.MatchString(id) || l == nil || l.DeviceID != id || l.Version != 1 {
			return errConflict
		}
		path := filepath.Join(a.home, "cloud-activity", id+".json")
		data, e := diskJSON(l)
		if e != nil {
			return e
		}
		if old, e := os.ReadFile(path); e == nil && string(old) == string(data) {
			continue
		} else if e != nil && !os.IsNotExist(e) {
			return e
		}
		if e = os.MkdirAll(filepath.Dir(path), 0700); e != nil {
			return e
		}
		if e = atomicWrite(path, data); e != nil {
			return e
		}
	}
	return nil
}
