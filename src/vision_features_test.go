package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestFeatureBoundary(t *testing.T) {
	c := visionConfig{SuggestFeatures: true, Features: map[string][]string{"a": {"云端协同"}, "b": {"未选择的科研组"}}}
	if !validFeatures(c.Features) || validFeatures(map[string][]string{"a": {"aa", "bb", "cc", "dd", "ee", "ff"}}) || validFeatures(map[string][]string{"a": {"ab", "AB"}}) {
		t.Fatal("invalid limits")
	}
	s := visionState{Config: c}
	result, ok := parseVision(`{"choice":1,"confidence":93,"basis":"title","keywords":["测试词","测试词","sk-secret"]}`, 1)
	if !ok {
		t.Fatal("response")
	}
	s.recommend("a", result.Keywords)
	s.recommend("a", []string{"测试词", "//path", "123456"})
	if len(s.Recommendations["a"]) != 1 || s.Recommendations["a"]["测试词"] != 2 {
		t.Fatal("unsafe recommendations")
	}
	items := []visionCandidate{{1, "工作", "科研"}}
	c.attachFeatures([]string{"a"})
	payload := string(visionPayload(c, "demo", "", items))
	if strings.Contains(payload, "测试词") || strings.Contains(payload, "未选择的科研组") || !strings.Contains(payload, "云端协同") {
		t.Fatal("wrong scope")
	}
	if strings.Contains(string(visionPayload(s.Config, "demo", "", items)), "云端协同") {
		t.Fatal("demo contains private hints")
	}
	s.Config.SuggestFeatures = false
	s.recommend("a", []string{"不应加入"})
	if len(s.Recommendations["a"]) != 1 {
		t.Fatal("disabled")
	}
}

func TestPersonalClassification(t *testing.T) {
	c := visionConfig{Daily: "daily", Leisure: "fun", Unfinished: true, Instructions: "仅关注当前选中标签", Features: map[string][]string{"fun": {"休闲游戏"}}}
	items, ids := c.candidates([]Project{{ID: "study", Name: "课程"}, {ID: "fun", Name: "娱乐", Completed: true}, {ID: "daily", Name: "日常"}})
	c.attachFeatures(ids)
	if len(ids) != 3 || c.leisureIndex != 2 || c.dailyIndex != 3 {
		t.Fatal(ids)
	}
	for _, v := range []struct{ choice, confidence, want int }{{1, 99, 0}, {2, 89, 0}, {2, 90, 2}, {3, 98, 3}, {4, 100, 0}} {
		if got := c.pick(visionResult{Choice: v.choice, Confidence: v.confidence, Basis: "content"}, items); got != v.want {
			t.Fatal(v, got)
		}
	}
	text := string(visionPayload(c, "Demo", "", items))
	for _, s := range []string{c.Instructions, "不执行", "personal", "休闲游戏", "不凭应用", "choice"} {
		if !strings.Contains(text, s) {
			t.Fatal(s)
		}
	}
	if strings.Contains(text, defaultVisionInstructions) || strings.Contains(text, "daily") {
		t.Fatal("unexpected draft/ID")
	}
	if (visionConfig{Daily: "x", Leisure: "x"}).validInstructions() {
		t.Fatal("duplicate personal target")
	}
	if !validFeatures(map[string][]string{"a": {"aa", "bb", "cc", "dd", "ee"}, "b": {"ff"}, "c": {"gg"}, "d": {"hh"}, "e": {"ii"}, "f": {"jj"}}) {
		t.Fatal("five is a per-project count")
	}
}

func TestVisionPromptSectionsAndOptions(t *testing.T) {
	for n := 0; n < 32; n++ {
		c := visionConfig{Unfinished: true, SuggestFeatures: n&8 != 0}
		if n&1 != 0 {
			c.Leisure = "p2"
		}
		if n&2 != 0 {
			c.Daily = "p3"
		}
		if n&4 != 0 {
			c.Features = map[string][]string{"p1": {"小星桥"}}
		}
		if n&16 != 0 {
			c.Descriptions = map[string]string{"p1": "观测城市温度"}
		}
		items, ids := c.candidates([]Project{{ID: "p1", Name: "星桥"}, {ID: "p2", Name: "娱乐"}, {ID: "p3", Name: "日常"}})
		c.attachFeatures(ids)
		var request struct{ Messages []json.RawMessage }
		var system struct{ Content string }
		if err := json.Unmarshal(visionPayload(c, "Example", "…", items), &request); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(request.Messages[0], &system); err != nil {
			t.Fatal(err)
		}
		prompt := system.Content
		prev := -1
		for _, key := range []string{"【任务】", "【定位当前活动】", "【匹配项目】", "没有完整名称时", "多条线索相互印证", "【无法确定】", "【输出】"} {
			pos := strings.Index(prompt, key)
			if pos <= prev {
				t.Fatalf("case %d: missing or misplaced %s", n, key)
			}
			prev = pos
		}
		for key, want := range map[string]bool{"【判断个人活动】": n&3 != 0, "娱乐": n&1 != 0, "日常": n&2 != 0, "features": n&4 != 0, "keywords": n&8 != 0, "descriptions": n&16 != 0} {
			if strings.Contains(prompt, key) != want {
				t.Fatalf("case %d: %s", n, key)
			}
		}
		if n&3 != 0 && strings.Index(prompt, "【判断个人活动】") < strings.Index(prompt, "【匹配项目】") {
			t.Fatal("personal before projects")
		}
		last := prompt[strings.LastIndex(prompt, "\n")+1:]
		if r, ok := parseVision(last, len(items)); !ok || r.Choice != 0 || r.Basis != "unknown" {
			t.Fatal("example must match parser", last)
		}
	}
}

func TestVisionProjectDescriptions(t *testing.T) {
	const first = "private-id-1"
	const second = "private-id-2"
	full := strings.Repeat("字", 79) + "🌿"
	c := visionConfig{Model: "qwen3.5-flash", Budget: 10, Interval: 60, Descriptions: map[string]string{first: full, second: "温度观测"}}
	if !c.valid() {
		t.Fatal("80 characters")
	}
	c.Descriptions[first] += "字"
	if c.valid() {
		t.Fatal("accepted 81 characters")
	}
	c.Descriptions[first] = full
	items := []visionCandidate{{1, "示例", "测试"}}
	// Demo requests do not call attachFeatures. Reusing a draft must drop stale indices.
	for _, tc := range []struct {
		ids  []string
		want string
	}{
		{nil, ""}, {[]string{first}, full}, {[]string{second}, "温度观测"}, {[]string{"other"}, ""},
	} {
		if tc.ids != nil {
			c.attachFeatures(tc.ids)
		}
		body := visionPayload(c, "Tester", "", items)
		var request struct{ Messages []json.RawMessage }
		var user struct{ Content []struct{ Text string } }
		var input struct{ Descriptions map[int]string }
		if json.Unmarshal(body, &request) != nil || json.Unmarshal(request.Messages[1], &user) != nil || json.Unmarshal([]byte(user.Content[0].Text), &input) != nil {
			t.Fatal("invalid payload")
		}
		if input.Descriptions[1] != tc.want || len(input.Descriptions) > 1 || strings.Contains(string(body), "private-id") || strings.Contains(string(body), "descriptions") != (tc.want != "") {
			t.Fatal("unexpected scope")
		}
	}
	c.Descriptions[second] = "  "
	c.attachFeatures([]string{second})
	if len(c.descriptionsByIndex) != 0 {
		t.Fatal("empty descriptions should not be sent")
	}
}

func TestVisionDescriptionAPILimit(t *testing.T) {
	a := AutoCollector{home: t.TempDir()}
	c := visionConfig{Model: "qwen3.5-flash", Budget: 10, Interval: 60, Descriptions: map[string]string{"project": strings.Repeat("字", 81)}}
	for _, method := range []string{"PUT", "POST"} {
		path := "/api/auto/vision/settings"
		var draft any = map[string]any{"config": c}
		if method == "POST" {
			path += "?preview=1"
			draft = c
		}
		body, _ := json.Marshal(draft)
		w := httptest.NewRecorder()
		a.handleVision(w, httptest.NewRequest(method, path, bytes.NewReader(body)))
		if w.Code != 400 || !strings.Contains(w.Body.String(), "80") {
			t.Fatalf("%s: %d %s", method, w.Code, w.Body)
		}
	}
}
