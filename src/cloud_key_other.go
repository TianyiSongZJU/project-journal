//go:build !darwin && !windows

package main

import "errors"

func protectCloud(_ string, _ []byte) ([]byte, error) {
	return nil, errors.New("此平台暂无安全凭据存储")
}
func unprotectCloud(s string, b []byte) ([]byte, error) { return protectCloud(s, b) }
