package main

import (
	"bytes"
	"encoding/base64"
	"errors"
	"os/exec"
	"strings"
)

func protectCloud(home string, b []byte) ([]byte, error) {
	id := revision([]byte(home))
	cmd := exec.Command("/usr/bin/security", "-i")
	cmd.Stdin = strings.NewReader("add-generic-password -U -s ProjectJournal-v1 -a " + id + " -w " + base64.StdEncoding.EncodeToString(b) + "\n")
	if err := cmd.Run(); err != nil {
		return nil, errors.New("无法写入登录钥匙串")
	}
	plain, e := unprotectCloud(home, []byte(id))
	if e != nil || !bytes.Equal(plain, b) {
		return nil, errors.New("登录钥匙串校验失败")
	}
	return []byte(id), nil
}
func unprotectCloud(home string, id []byte) ([]byte, error) {
	if string(id) != revision([]byte(home)) {
		return nil, errors.New("本机配置位置已更改，需重新配对")
	}
	b, e := exec.Command("/usr/bin/security", "find-generic-password", "-s", "ProjectJournal-v1", "-a", string(id), "-w").Output()
	if e != nil {
		return nil, errors.New("无法读取登录钥匙串")
	}
	return base64.StdEncoding.DecodeString(strings.TrimSpace(string(b)))
}
