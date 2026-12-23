package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestWindowsChatGPTLinkRouting(t *testing.T) {
	for _, u := range []string{"https://chatgpt.com/c/abc", "https://chatgpt.com/g/example/c/abc?x=1#part", "https://chatgpt.com/work/example", "https://chatgpt.com/g/example/project"} {
		if !windowsChatGPTURL(u) {
			t.Fatal(u)
		}
	}
	for _, u := range []string{"https://chatgpt.com.evil.test/c/abc", "https://user@chatgpt.com/c/a", "codex://threads/a", "file:///chatgpt.com", "https://example.com/", "https://chatgpt.com:443/c/a"} {
		if windowsChatGPTURL(u) {
			t.Fatal(u)
		}
	}
	root := t.TempDir()
	t.Setenv("LOCALAPPDATA", root)
	alias := filepath.Join(root, "Microsoft", "WindowsApps", "chatgpt-desktop.exe")
	os.MkdirAll(filepath.Dir(alias), 0700)
	os.WriteFile(alias, []byte("fixture"), 0600)
	original := windowsStartChatGPT
	t.Cleanup(func() { windowsStartChatGPT = original })
	address := "https://chatgpt.com/c/abc?name=hello%20world&x=1"
	called := false
	windowsStartChatGPT = func(exe, url string) error {
		called = true
		if exe != alias || url != address {
			t.Fatal("URL changed or wrong client")
		}
		return nil
	}
	if !windowsLaunchChatGPT(address) || !called {
		t.Fatal("client was not selected")
	}
	windowsStartChatGPT = func(string, string) error { return errors.New("unavailable") }
	if windowsLaunchChatGPT(address) {
		t.Fatal("failed client launch must allow browser fallback")
	}
}
