package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type visionTransport func(*http.Request) (*http.Response, error)

func (f visionTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestVisionCustomPolicy(t *testing.T) {
	a := AutoCollector{home: t.TempDir()}
	c := visionConfig{Endpoint: "https://example.org/v1", Model: "demo", Limit: 1, Budget: 20, Interval: 60, Enabled: true, Apps: []string{"editor.exe"}, Blocked: []string{"other.exe"}, Projects: []string{"p"}}
	if !c.valid() || !c.policy(true).allows("Editor.exe") || c.policy(true).allows("other.exe") {
		t.Fatal("allow")
	}
	c.Exclude = true
	if !c.policy(true).allows("new.exe") || c.policy(true).allows("Other.exe") || c.policy(true).allows("1password.exe") || c.policy(false).allows("editor.exe") {
		t.Fatal("exclude")
	}
	if (visionState{Config: c, CustomCalls: 1}).withinLimit() {
		t.Fatal("custom limit")
	}
	if a.visionCredential(c.Endpoint) == a.visionCredential("") || a.visionCredential(c.Endpoint) == a.visionCredential("https://example.net") {
		t.Fatal("key scope")
	}
	for _, url := range []string{"http://bad", "https://secret@example.org", "https://example.org/?key=test", "https://example.org/#fragment"} {
		if visionEndpoint(url) != "" {
			t.Fatal(url)
		}
	}
	v := a.visionLocked()
	v.state.Config = c
	v.Unlock()
	if !strings.Contains(a.visionStatus(), "排除") {
		t.Fatal("missing status")
	}
}

func TestVisionPreviewAndResponse(t *testing.T) {
	a := AutoCollector{home: t.TempDir()}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 20, 20)), nil); err != nil {
		t.Fatal(err)
	}
	img := base64.StdEncoding.EncodeToString(buf.Bytes())
	request := func(confirm string) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]any{"image": img, "demo": true, "confirm": confirm})
		w := httptest.NewRecorder()
		a.handleVision(w, httptest.NewRequest("POST", "/api/auto/vision/test", bytes.NewReader(body)))
		return w
	}
	w := request("")
	var p struct{ Digest, URL string }
	if json.Unmarshal(w.Body.Bytes(), &p) != nil || p.URL != visionURL || p.Digest == "" || strings.Contains(w.Body.String(), img) || !strings.Contains(w.Body.String(), "星桥手记") {
		t.Fatal("preview")
	}
	v := a.visionLocked()
	if v.state.Calls != 0 {
		t.Fatal("charged for preview")
	}
	v.state.Config.Model = "qwen3-vl-plus"
	v.Unlock()
	if request(p.Digest).Code != 409 {
		t.Fatal("stale preview")
	}
	old := visionClient
	defer func() { visionClient = old }()
	visionClient = &http.Client{Transport: visionTransport(func(r *http.Request) (*http.Response, error) {
		body, _ := io.ReadAll(r.Body)
		if r.URL.String() != "https://example.org/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer mock-key" || bytes.Contains(body, []byte("enable_thinking")) || !bytes.Contains(body, []byte(img)) {
			t.Fatal("outgoing request")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"{\"choice\":1,\"confidence\":97,\"basis\":\"title\"}"},"finish_reason":"stop"}]}`))}, nil
	})}
	var reply string
	r, _, status := callVision(context.Background(), "mock-key", visionConfig{Endpoint: "https://example.org", Model: "demo"}, "Demo", img, []visionCandidate{{1, "test", "group"}}, &reply)
	if status != "ok" || r.Choice != 1 || !strings.Contains(reply, "97") {
		t.Fatal(status, reply)
	}
}
