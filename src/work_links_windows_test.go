package main

import (
	"errors"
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
	originalID := windowsChatGPTClient
	t.Cleanup(func() { windowsChatGPTClient = originalID })
	alias := "C:\\Program Files\\WindowsApps\\Test\\app\\ChatGPT.exe"
	windowsChatGPTClient = func() (string, error) { return alias, nil }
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
