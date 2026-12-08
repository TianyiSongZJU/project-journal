package main

import (
	"os"
	"path/filepath"
	"strings"
)

// Re-evaluate local file clues against current bindings without altering the
// observations stored on disk. Other devices keep their own path conventions.
func currentBindingLogs(logs []AutoLog, c AutoConfig, localDevice string) []AutoLog {
	c.Bindings = append([]AutoBinding(nil), c.Bindings...)
	aliases := []folderMove{}
	for i := range c.Bindings {
		b := &c.Bindings[i]
		resolved := resolveFolderAncestors(b.Path)
		if pathKey(resolved) != pathKey(b.Path) {
			aliases = append(aliases, folderMove{From: b.Path, To: resolved})
		}
		b.Path = resolved
		if b.SourceRoot != "" {
			resolved = resolveFolderAncestors(b.SourceRoot)
			if pathKey(resolved) != pathKey(b.SourceRoot) {
				aliases = append(aliases, folderMove{From: b.SourceRoot, To: resolved})
			}
			b.SourceRoot = resolved
		}
	}
	bound := map[string]bool{}
	for _, b := range c.Bindings {
		bound[b.ProjectID] = true
	}
	fileAvailability := map[string]bool{}
	checked := map[string]bool{}
	fileExists := func(path string) bool {
		key := pathKey(path)
		if !checked[key] {
			info, err := os.Stat(path)
			fileAvailability[key] = err == nil && info.Mode().IsRegular()
			checked[key] = true
		}
		return fileAvailability[key]
	}
	result := make([]AutoLog, 0, len(logs))
	for _, log := range logs {
		if log.DeviceID != localDevice {
			result = append(result, log)
			continue
		}
		copy := log
		copy.Evidence = make(map[string]AutoEvidence, len(log.Evidence))
		for id, e := range log.Evidence {
			if e.Kind != "file" || e.Source == journalNoteSource || e.Path == "" {
				copy.Evidence[id] = e
				continue
			}
			observedPath := e.Path
			var alias *folderMove
			for i := range aliases {
				if under(observedPath, aliases[i].From) && (alias == nil || len(aliases[i].From) > len(alias.From)) {
					alias = &aliases[i]
				}
			}
			if alias != nil {
				if path, ok := rebaseFolderPath(observedPath, alias.From, alias.To); ok {
					observedPath = path
				}
			}
			if b := matchBinding(observedPath, c); b != nil {
				rel, err := filepath.Rel(b.Path, observedPath)
				if err == nil {
					// A changed binding boundary can contain a now-missing old subfolder.
					// Keep its raw history, but do not surface it as a current file clue.
					if e.RelativePath != "" && pathKey(filepath.FromSlash(e.RelativePath)) != pathKey(rel) && !fileExists(e.Path) {
						continue
					}
					e.RelativePath = filepath.ToSlash(rel)
				}
				e.ProjectID = b.ProjectID
				copy.Evidence[id] = e
				continue
			}
			// A relocation explicitly retains identity; a replacement binding does not.
			var moved *AutoBinding
			var relative string
			for i := range c.Bindings {
				b := &c.Bindings[i]
				if b.ProjectID != e.ProjectID || b.SourceRoot == "" {
					continue
				}
				rel := e.RelativePath
				if under(observedPath, b.SourceRoot) {
					v, err := filepath.Rel(b.SourceRoot, observedPath)
					if err != nil {
						continue
					}
					rel = filepath.ToSlash(v)
				} else {
					if rel == "" || !strings.HasSuffix(e.ID, "/"+shortHash(b.ProjectID+"/"+pathKey(filepath.Join(b.SourceRoot, filepath.FromSlash(rel))))) {
						continue
					}
				}
				clean := filepath.Clean(filepath.FromSlash(rel))
				if filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
					continue
				}
				if moved == nil || len(b.SourceRoot) > len(moved.SourceRoot) {
					moved = b
					relative = clean
				}
			}
			if moved != nil {
				e.Path = filepath.Join(moved.Path, relative)
				e.RelativePath = filepath.ToSlash(relative)
				copy.Evidence[id] = e
				continue
			}
			if !bound[e.ProjectID] {
				copy.Evidence[id] = e
			}
		}
		result = append(result, copy)
	}
	return result
}
