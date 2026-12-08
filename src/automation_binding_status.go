package main

import "os"

type AutoBindingIssue struct {
	ProjectID string `json:"projectId"`
	Path      string `json:"path"`
	Message   string `json:"message"`
}

func availableBindingFolder(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}
func autoBindingIssues(c AutoConfig) []AutoBindingIssue {
	issues := []AutoBindingIssue{}
	for _, b := range c.Bindings {
		info, err := os.Stat(b.Path)
		message := ""
		if os.IsNotExist(err) {
			message = "资料夹不存在"
		} else if err != nil {
			message = "资料夹暂时无法访问"
		} else if !info.IsDir() {
			message = "路径不是资料夹"
		}
		if message != "" {
			issues = append(issues, AutoBindingIssue{ProjectID: b.ProjectID, Path: b.Path, Message: message})
		}
	}
	return issues
}
