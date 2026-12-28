package main

import "testing"

func TestVisionWindowOptIn(t *testing.T) {
	allowed := []string{"codex.exe", "chrome.exe"}
	for _, tc := range []struct {
		app, title string
		want       bool
	}{
		{"code.exe", "Paper", false},
		{"chrome.exe", "Research", true},
		{"codex.exe", "", false},
		{"codex.exe", "Private Browsing", false},
		{"codex.exe", "API Key 管理", false},
		{"codex.exe", "验证码", false},
		{"codex.exe", "演示项目", true},
	} {
		w := activeVisionWindow{exe: tc.app, title: tc.title}
		if w.allowed(nativeVisionPolicy{}) || w.allowed(nativeVisionPolicy{Enabled: true, Apps: allowed}) != tc.want {
			t.Errorf("unexpected capture decision for %q %q", tc.app, tc.title)
		}
	}
}
