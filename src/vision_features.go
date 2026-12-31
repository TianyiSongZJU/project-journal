package main

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

// Only explicitly confirmed terms can enter requests. Suggestions stay local.
var featureWord = regexp.MustCompile(`^[\p{Han}a-zA-Z0-9][\p{Han}a-zA-Z0-9 +_-]{0,16}[\p{Han}a-zA-Z0-9+]$`)
var unsafeWord = regexp.MustCompile(`(?i)([0-9]{5}|^sk[-_]|密码|密钥|令牌|验证码|token|secret|password|api.?key|ignore|指令|忽略|^\d+$)`)

func validFeature(s string) bool {
	return featureWord.MatchString(s) && !unsafeWord.MatchString(s)
}
func validDescriptions(descriptions map[string]string) bool {
	if len(descriptions) > 10000 {
		return false
	}
	for id, description := range descriptions {
		if id == "" || len(id) > 128 || utf8.RuneCountInString(description) > 80 {
			return false
		}
	}
	return true
}

func validFeatures(groups map[string][]string) bool {
	if len(groups) > 500 {
		return false
	}
	for id, words := range groups {
		if id == "" || len(id) > 128 || len(words) > 5 {
			return false
		}
		seen := map[string]bool{}
		for _, w := range words {
			key := strings.ToLower(w)
			if seen[key] || !validFeature(w) {
				return false
			}
			seen[key] = true
		}
	}
	return true
}

func (s *visionState) recommend(id string, words []string) {
	if !s.Config.SuggestFeatures || len(words) == 0 || len(words) > 3 || id == "" {
		return
	}
	seen := map[string]bool{}
	for _, word := range words {
		w := strings.TrimSpace(word)
		key := strings.ToLower(w)
		if !validFeature(w) || seen[key] {
			continue
		}
		seen[key] = true
		if s.Recommendations == nil {
			s.Recommendations = map[string]map[string]int{}
		}
		scores := s.Recommendations[id]
		if scores == nil {
			if len(s.Recommendations) >= 500 {
				return
			}
			scores = map[string]int{}
			s.Recommendations[id] = scores
		}
		for old := range scores {
			if strings.EqualFold(w, old) {
				w = old
				break
			}
		}
		if len(scores) >= 24 && scores[w] == 0 {
			var least string
			for k, n := range scores {
				if least == "" || n < scores[least] || n == scores[least] && k > least {
					least = k
				}
			}
			delete(scores, least)
		}
		scores[w]++
	}
}

func (c *visionConfig) attachFeatures(ids []string) {
	c.hints = map[int][]string{}
	c.descriptionsByIndex = map[int]string{}
	c.leisureIndex, c.dailyIndex = 0, 0
	for i, id := range ids {
		if id != "" && id == c.Leisure {
			c.leisureIndex = i + 1
		}
		if id != "" && id == c.Daily {
			c.dailyIndex = i + 1
		}
		if description := strings.TrimSpace(c.Descriptions[id]); description != "" {
			c.descriptionsByIndex[i+1] = description
		}
		if words := c.Features[id]; len(words) > 0 {
			c.hints[i+1] = words
		}
	}
}
