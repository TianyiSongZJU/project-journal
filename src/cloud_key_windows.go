package main

import (
	"errors"
	"golang.org/x/sys/windows"
	"unsafe"
)

func cryptCloud(b []byte, encrypt bool) ([]byte, error) {
	if len(b) == 0 {
		return nil, errors.New("凭据为空")
	}
	in := windows.DataBlob{Size: uint32(len(b)), Data: &b[0]}
	var out windows.DataBlob
	var e error
	if encrypt {
		e = windows.CryptProtectData(&in, nil, nil, 0, nil, 1, &out)
	} else {
		e = windows.CryptUnprotectData(&in, nil, nil, 0, nil, 1, &out)
	}
	if e != nil {
		return nil, e
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return append([]byte{}, unsafe.Slice(out.Data, out.Size)...), nil
}
func protectCloud(_ string, b []byte) ([]byte, error)   { return cryptCloud(b, true) }
func unprotectCloud(_ string, b []byte) ([]byte, error) { return cryptCloud(b, false) }
