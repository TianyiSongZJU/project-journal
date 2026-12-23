package main

import (
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

func windowsWorkOpen(owner uintptr, address string) bool {
	if strings.ContainsAny(address, "\x00\r\n") {
		return false
	}
	if filepath.IsAbs(address) {
		if len(filepath.VolumeName(address)) != 2 || strings.Contains(address[2:], ":") {
			return false
		}
		info, err := os.Stat(address)
		if err != nil {
			return false
		}
		if !info.IsDir() {
			switch strings.ToLower(filepath.Ext(strings.TrimRight(address, " ."))) {
			case ".exe", ".com", ".cmd", ".bat", ".ps1", ".lnk", ".url", ".vbs", ".vbe", ".js", ".jse", ".hta", ".msi", ".scr", ".cpl", ".reg", ".wsf", ".pif", ".msc", ".jar", ".appref-ms", ".scf", ".website":
				return false
			}
		}
	} else {
		u, err := url.Parse(address)
		if err != nil || u.Hostname() == "" || !(u.Scheme == "https" || u.Scheme == "http" || u.Scheme == "codex" && u.Hostname() == "threads") {
			return false
		}
	}
	if windowsChatGPTURL(address) && windowsLaunchChatGPT(address) {
		return true
	}
	result, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(owner, uintptr(unsafe.Pointer(winstr("open"))), uintptr(unsafe.Pointer(winstr(address))), 0, 0, 1)
	return result > 32
}

func windowsWorkFile(owner uintptr, initial string) string {
	type openFileName struct {
		Size                                 uint32
		Owner, Instance                      uintptr
		Filter, CustomFilter                 *uint16
		MaxCustom, FilterIndex               uint32
		File                                 *uint16
		MaxFile                              uint32
		FileTitle                            *uint16
		MaxTitle                             uint32
		Initial, Title                       *uint16
		Flags                                uint32
		Offset, Extension                    uint16
		DefaultExtension                     *uint16
		CustomData, Hook, Template, Reserved uintptr
		Reserved2, FlagsEx                   uint32
	}
	buf := make([]uint16, 32768)
	dialog := openFileName{Owner: owner, File: &buf[0], MaxFile: uint32(len(buf)), Initial: winstr(initial), Title: winstr("选择工作文件"), Flags: 0x1000 | 0x800 | 0x8}
	dialog.Size = uint32(unsafe.Sizeof(dialog))
	ok, _, _ := syscall.NewLazyDLL("comdlg32.dll").NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&dialog)))
	if ok == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

// Use the installed desktop app's registered URI-handler command, not a guessed protocol.
func windowsChatGPTURL(address string) bool {
	u, e := url.Parse(address)
	return e == nil && u.User == nil && strings.EqualFold(u.Hostname(), "chatgpt.com") && u.Port() == "" && (u.Scheme == "https" || u.Scheme == "http")
}
func windowsLaunchChatGPT(address string) bool {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		return false
	}
	client := filepath.Join(base, "Microsoft", "WindowsApps", "chatgpt-desktop.exe")
	if _, e := os.Lstat(client); e != nil {
		return false
	}
	return windowsStartChatGPT(client, address) == nil
}

var windowsStartChatGPT = func(client, address string) error {
	cmd := exec.Command(client, "--app-uri-handler", "--single-argument", address)
	if e := cmd.Start(); e != nil {
		return e
	}
	return cmd.Process.Release()
}
