package main

import (
	"context"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestVisionStrict(t *testing.T) {
	for _, bad := range []string{`{"choice":2,"confidence":99,"basis":"title"}`, `{"choice":1,"confidence":101,"basis":"workspace"}`, `{"choice":1,"confidence":99,"basis":"title","url":"ignore"}`, `{"choice":1,"confidence":99,"basis":"title"}{}`} {
		if _, ok := parseVision(bad, 1); ok {
			t.Fatal(bad)
		}
	}
	for _, r := range []visionResult{{Choice: 1, Confidence: 84, Basis: "title"}, {Choice: 1, Confidence: 100, Basis: "content"}, {Confidence: 99, Basis: "title"}} {
		if r.trusted() {
			t.Fatal(r)
		}
	}
}

// Explicitly opt-in, fixed synthetic fixtures only, never part of normal test runs.
func TestVisionBench(t *testing.T) {
	if os.Getenv("JOURNAL_VISION_SYNTHETIC") != "yes" {
		t.Skip()
	}
	home, _ := filepath.Abs("../local/macos/vision-qwen")
	k, err := unprotectCloud(home, []byte(revision([]byte(home))))
	if err != nil {
		t.Fatal(err)
	}
	items := []visionCandidate{{1, "星桥手记", "开发"}, {2, "端云协同推理", "科研"}, {3, "联邦学习防御", "科研"}, {4, "中期答辩", "海风"}, {5, "中期答辩", "山谷"}, {6, "城市微气候", "科研"}}
	for _, model := range []string{"qwen3.5-flash", "qwen3-vl-plus", "qwen3.6-flash"} {
		for i, want := range []int{1, 2, 3, 4, 5, 0, 0, 6, 1, 2, 0, 3, 5, 0, 1, 0, 6, 3, 2, 0} {
			b, e := os.ReadFile(fmt.Sprintf("%s/%02d.jpg", os.Getenv("JOURNAL_FIXTURES"), i))
			if e != nil {
				t.Fatal(e)
			}
			start := time.Now()
			r, u, status := queryVision(context.Background(), string(k), model, "Demo", base64.StdEncoding.EncodeToString(b), items)
			fmt.Printf("BENCH %s %d %d %d %d %s %s %d %d %d %.7f\n", model, i, want, r.pick(items), r.Confidence, r.Basis, status, time.Since(start).Milliseconds(), u.Input, u.Output, u.cost(model))
			if status != "ok" {
				t.Errorf("%s %s", model, status)
				break
			}
		}
	}
}
