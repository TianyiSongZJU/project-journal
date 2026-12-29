package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

type cloudLayer struct{ Period, Hash string }

// cloudFormatFineTimeline marks manifests written by clients that understand
// five-minute timeline boundaries. Older clients ignore unknown JSON fields,
// so this remains an additive compatibility marker.
const cloudFormatFineTimeline = 2
const cloudFormatMinutes = 3

type cloudHead struct {
	Version  int
	Device   string
	Seq      uint64
	Layers   [4]cloudLayer
	Archives map[string]string
	Format   int `json:"format,omitempty"`
}

func (d *cloudDAV) head(ctx context.Context, slot int) (cloudHead, error) {
	var h cloudHead
	b, e := d.get(ctx, headName(slot))
	if e != nil {
		return h, e
	}
	if json.Unmarshal(b, &h) != nil || h.Version != 1 || !validID.MatchString(h.Device) || h.Seq == 0 || h.Layers[0].Hash == "" {
		return h, errors.New("云端版本异常，拒绝覆盖")
	}
	return h, nil
}
func layerName(slot, i int, hash string) string { return fmt.Sprintf("s%d-%d-%s.bin", slot, i, hash) }
func (d *cloudDAV) layer(ctx context.Context, slot, i int, l cloudLayer) (cloudBook, error) {
	if l.Hash == "" {
		return cloudBook{}, nil
	}
	name := layerName(slot, i, l.Hash)
	if !cloudName.MatchString(name) {
		return nil, errors.New("无效数据包")
	}
	path := filepath.Join(d.home, name)
	b, e := os.ReadFile(path)
	if e != nil || revision(b) != l.Hash {
		b, e = d.get(ctx, layerPath(slot, i, l))
		if e != nil {
			return nil, e
		}
		if revision(b) != l.Hash {
			return nil, errors.New("数据包校验失败")
		}
		if e = atomicWrite(path, b); e != nil {
			return nil, e
		}
	}
	var book cloudBook
	e = json.Unmarshal(b, &book)
	return book, e
}
func (d *cloudDAV) readBook(ctx context.Context, slot int, h cloudHead) (cloudBook, error) {
	out := cloudBook{}
	for i, l := range h.Layers {
		b, e := d.layer(ctx, slot, i, l)
		if e != nil {
			return nil, e
		}
		maps.Copy(out, b)
	}
	return out, nil
}

// A full weekly base plus day, hour and live increments. Publish the small
// authenticated head last so interrupted writes cannot expose a partial set.
func (d *cloudDAV) publish(ctx context.Context, slot int, id string, h cloudHead, book cloudBook, t time.Time) (cloudHead, error) {
	y, w := t.ISOWeek()
	month := t.Format("2006-01")
	periods := [4]string{fmt.Sprintf("%s-%04dW%02d", month, y, w), t.Format("2006-01-02"), t.Format("2006-01-02-15"), ""}
	if h.Layers[0].Period == periods[0] {
		previous, e := d.readBook(ctx, slot, h)
		if e != nil {
			return h, e
		}
		if maps.Equal(previous, book) && h.Format >= cloudFormatMinutes {
			return h, nil
		}
	}
	next := h
	next.Device = id
	next.Version = 1
	if next.Format < cloudFormatMinutes {
		next.Format = cloudFormatMinutes
	}
	next.Archives = maps.Clone(h.Archives)
	if next.Archives == nil {
		next.Archives = map[string]string{}
	}
	base := cloudBook{}
	for i, p := range periods {
		if i < 3 && p == h.Layers[i].Period {
			b, e := d.layer(ctx, slot, i, h.Layers[i])
			if e != nil {
				return h, e
			}
			maps.Copy(base, b)
			continue
		}
		delta := cloudBook{}
		for k, v := range book {
			if v != base[k] {
				delta[k] = v
			}
		}
		next.Layers[i] = cloudLayer{Period: p}
		if len(delta) > 0 {
			data := []byte(encoded(delta))
			hash := revision(data)
			next.Layers[i].Hash = hash
			if layerPath(slot, i, next.Layers[i]) != layerPath(slot, i, h.Layers[i]) {
				name := layerName(slot, i, hash)
				if e := d.put(ctx, layerPath(slot, i, next.Layers[i]), data); e != nil {
					return h, e
				}
				if e := atomicWrite(filepath.Join(d.home, name), data); e != nil {
					return h, e
				}
			}
			if i == 0 {
				next.Archives["week-"+t.Format("2006-01-02")] = hash
				if next.Archives["month-"+month] == "" {
					next.Archives["month-"+month] = hash
				}
			}
		}
		base = book
	}
	if next.Layers == h.Layers && h.Format == next.Format {
		return h, nil
	}
	for k := range next.Archives {
		if strings.HasPrefix(k, "week-") && k < "week-"+t.AddDate(0, -3, 0).Format("2006-01-02") {
			delete(next.Archives, k)
		}
	}
	next.Seq++
	if e := d.put(ctx, headName(slot), []byte(encoded(next))); e != nil {
		return h, e
	}
	check, e := d.head(ctx, slot)
	if e != nil {
		return h, e
	}
	if encoded(check) != encoded(next) {
		return h, errors.New("云端写入未确认，下次重试")
	}
	return next, nil
}

// Only remove this writer's superseded, content-addressed files after a
// verified commit. A reader racing cleanup can retry from the current head.
func (d *cloudDAV) cleanup(ctx context.Context, slot int, old, h cloudHead) {
	keep := headObjects(slot, h)
	for name := range headObjects(slot, old) {
		if keep[name] || name == "" {
			continue
		}
		if _, e := d.request(ctx, "DELETE", name, nil); e != nil {
			continue
		}
		os.Remove(filepath.Join(d.home, path.Base(name)))
	}
}
func headObjects(slot int, h cloudHead) map[string]bool {
	names := map[string]bool{}
	for k, hash := range h.Archives {
		names[layerPath(slot, 0, archiveLayer(k, hash))] = true
	}
	for i, l := range h.Layers {
		if l.Hash != "" {
			names[layerPath(slot, i, l)] = true
		}
	}
	return names
}

// The peer's old deltas can be discarded locally after a complete read.
func (d *cloudDAV) trimCache(slot int, h cloudHead) {
	keep := map[string]bool{}
	for i, l := range h.Layers {
		keep[layerName(slot, i, l.Hash)] = true
	}
	files, _ := os.ReadDir(d.home)
	for _, f := range files {
		n := f.Name()
		if strings.HasPrefix(n, fmt.Sprintf("s%d-", slot)) && strings.HasSuffix(n, ".bin") && !keep[n] && len(n) == 73 && f.Type().IsRegular() {
			os.Remove(filepath.Join(d.home, n))
		}
	}
}
