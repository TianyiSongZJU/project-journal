package main

import "testing"

func TestWorkLinksCloudAndMerge(t *testing.T) {
	p := Project{ID: "demo", Name: "示例", Color: "#334455", Deadlines: []Deadline{}}
	before := State{Version: 1, Projects: []Project{p}}
	p.WorkLinks = []WorkLink{{ID: "a", Icon: "ppt", Name: "示例", Address: "https://example.org/", Note: "复核图表，再补实验", Pinned: true}, {ID: "b", Name: "资料", Root: "项目", Address: "论文", Done: true}}
	after := State{Version: 1, Projects: []Project{p}}
	round, _, err := cloudRecords(after, nil).unpack()
	if err != nil || !jsonEqual(round.Projects[0].WorkLinks, p.WorkLinks) {
		t.Fatalf("cloud round trip: %v", err)
	}
	items := mergeItems(before, after)
	if len(items) != 1 || items[0].Category != "工作入口" {
		t.Fatalf("merge: %+v", items)
	}
	merged, err := applyMergeItems(before, items, []string{items[0].ID})
	if err != nil || !jsonEqual(merged.Projects[0].WorkLinks, p.WorkLinks) {
		t.Fatalf("merge: %v", err)
	}
}
