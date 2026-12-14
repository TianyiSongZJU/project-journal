package main

import (
	"context"
	"errors"
	"path"
	"strings"
)

// The basename remains the authenticated object identity across layouts.
// Local cache keys are also basenames, independent of the remote layout.
func headName(slot int) string {
	return "manifest/" + []string{"mac.json.bin", "windows.json.bin"}[slot]
}
func layerPath(slot, i int, l cloudLayer) string {
	name := layerName(slot, i, l.Hash)
	if i != 0 {
		return "changes/" + []string{"mac", "windows"}[slot] + "/" + name
	}
	if len(l.Period) < 4 || !validDate(l.Period[:4]+"-01-01") {
		return ""
	}
	return "snapshots/" + l.Period[:4] + "/" + name
}
func archiveLayer(key, hash string) cloudLayer {
	_, date, _ := strings.Cut(key, "-")
	return cloudLayer{Period: date, Hash: hash}
}
func imagePath(name string) string {
	if !noteImageName.MatchString(name) {
		return ""
	}
	return "images/" + name[:2] + "/img-" + name + ".bin"
}
func validCloudPath(name string) bool {
	for _, part := range strings.Split(name, "/") {
		if part == "." || part == ".." || !cloudName.MatchString(part) {
			return false
		}
	}
	return true
}

// Create only the folders needed by this session. A missing parent after a
// manual folder move is retried on the following sync.
func (d *cloudDAV) ensureParents(ctx context.Context, name string) error {
	if !validCloudPath(name) {
		return errors.New("云端路径无效")
	}
	if d.dirs == nil {
		d.dirs = map[string]bool{}
	}
	dir := ""
	parts := strings.Split(name, "/")
	for _, part := range parts[:len(parts)-1] {
		dir = path.Join(dir, part)
		if d.dirs[dir] {
			continue
		}
		if _, err := d.request(ctx, "MKCOL", dir, nil); err != nil {
			return err
		}
		d.dirs[dir] = true
	}
	return nil
}
func (d *cloudDAV) readObject(ctx context.Context, method, name string) ([]byte, error) {
	b, e := d.request(ctx, method, name, nil)
	if errors.Is(e, missingCloud) && strings.Contains(name, "/") {
		return d.request(ctx, method, path.Base(name), nil)
	}
	return b, e
}
