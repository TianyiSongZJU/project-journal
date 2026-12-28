package main

import (
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

var bundleID = regexp.MustCompile(`^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)+$`)

func validAppID(id string) bool {
	if len(id) > 255 || id == "" || strings.TrimSpace(id) != id {
		return false
	}
	if runtime.GOOS == "windows" {
		return strings.HasSuffix(strings.ToLower(id), ".exe") && !strings.ContainsAny(id, "/\\:*?\"<>|\r\n")
	}
	return bundleID.MatchString(id)
}
func (p nativeVisionPolicy) allows(id string) bool {
	if !p.Enabled || !validAppID(id) {
		return false
	}
	lower := strings.ToLower(id)
	for _, word := range []string{"projectjournal", "项目手记", "1password", "passwords", "keepass", "bitwarden", "keychain", "loginwindow", "authenticator", "credentialui", "securityagent", "lockapp.exe", "logonui.exe"} {
		if strings.Contains(lower, word) {
			return false
		}
	}
	if exe, e := os.Executable(); e == nil && strings.EqualFold(filepath.Base(exe), id) {
		return false
	}
	for _, app := range p.Apps {
		if strings.EqualFold(id, app) {
			return !p.Exclude
		}
	}
	return p.Exclude
}
func (c visionConfig) policy(enabled bool) nativeVisionPolicy {
	apps := c.Apps
	if c.Exclude {
		apps = c.Blocked
	}
	if c.MaxWidth == 0 {
		c.MaxWidth = 1440
	}
	if c.Quality == 0 {
		c.Quality = 78
	}
	if c.SettleSeconds == 0 {
		c.SettleSeconds = 5
	}
	return nativeVisionPolicy{SettleSeconds: c.SettleSeconds, MaxWidth: c.MaxWidth, Quality: c.Quality, Enabled: enabled, Apps: apps, Interval: c.Interval, Exclude: c.Exclude}
}
func (s visionState) withinLimit() bool {
	if s.Config.Endpoint != "" {
		return s.CustomCalls < s.Config.Limit
	}
	return s.Spend+visionReserve <= float64(s.Config.Budget)
}
func visionEndpoint(raw string) string {
	if raw == "" {
		return visionURL
	}
	u, e := url.Parse(raw)
	if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || strings.ContainsAny(raw, "# \t\n\\") || len(raw) > 512 {
		return ""
	}
	path := strings.TrimRight(u.Path, "/")
	if path == "" {
		path = "/v1"
	}
	if !strings.HasSuffix(path, "/chat/completions") {
		path += "/chat/completions"
	}
	u.Path = path
	u.RawPath = ""
	return u.String()
}
func (a *AutoCollector) visionCredential(endpoint string) string {
	name := "vision-qwen"
	if endpoint != "" {
		name = "vision-custom-" + revision([]byte(visionEndpoint(endpoint)))
	}
	return filepath.Join(a.home, name)
}
