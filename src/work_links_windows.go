package main

import (
	"fmt"
	"golang.org/x/sys/windows"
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

var windowsChatGPTClient = func() (string, error) {
	var key windows.Handle
	e := windows.RegOpenKeyEx(windows.HKEY_CURRENT_USER, winstr(`Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages`), 0, windows.KEY_ENUMERATE_SUB_KEYS, &key)
	if e != nil {
		return "", e
	}
	defer windows.RegCloseKey(key)
	names := []string{}
	for i := uint32(0); ; i++ {
		var buf [512]uint16
		n := uint32(len(buf))
		e = windows.RegEnumKeyEx(key, i, &buf[0], &n, nil, nil, nil, nil)
		if e == windows.ERROR_NO_MORE_ITEMS {
			break
		}
		if e != nil {
			return "", e
		}
		names = append(names, syscall.UTF16ToString(buf[:n]))
	}
	for _, name := range names {
		if strings.HasPrefix(name, "OpenAI.Codex_") {
			parts := strings.Split(name, "_")
			if len(parts) >= 5 {
				client := filepath.Join(os.Getenv("ProgramFiles"), "WindowsApps", name, "app", "ChatGPT.exe")
				if info, e := os.Stat(client); e == nil && !info.IsDir() {
					return client, nil
				}
			}
		}
	}
	return "", fmt.Errorf("ChatGPT desktop app not registered")
}

func windowsLaunchChatGPT(address string) bool {
	app, e := windowsChatGPTClient()
	return e == nil && windowsStartChatGPT(app, address) == nil
}

// Launch the registered package executable, never its execution alias or a
// lifecycle activation contract. The client handles the original HTTPS URL.
var windowsStartChatGPT = func(client, address string) error {
	cmd := exec.Command(client, "--app-uri-handler", "--single-argument", address)
	cmd.Dir = filepath.Dir(client)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if e := cmd.Start(); e != nil {
		return e
	}
	return cmd.Process.Release()
}
