package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/jpeg"
	"math"
	"path/filepath"
	"runtime"

	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Never display-capture, BitBlt from the desktop, or read a background window.
// PrintWindow may block, so it and JPEG encoding run away from the WinEvent hook.
var (
	visionUser   = windows.NewLazySystemDLL("user32.dll")
	visionGDI    = windows.NewLazySystemDLL("gdi32.dll")
	visionKernel = windows.NewLazySystemDLL("kernel32.dll")
)

type visionRect struct{ Left, Top, Right, Bottom int32 }
type activeVisionWindow struct {
	hwnd       uintptr
	pid        uint32
	exe, title string
	bounds     visionRect
}

func (w activeVisionWindow) allowed(policy nativeVisionPolicy) bool {
	if !policy.allows(w.exe) || w.title == "" {
		return false
	}
	lower := strings.ToLower(w.title)
	for _, forbidden := range []string{"password", "passcode", "sign in", "log in", "login", "verification", "one-time", "incognito", "private browsing", "temporary chat", "api key", "apikey", "credential", "keychain", "secret", ".env", "密码", "登录", "验证码", "隐私", "隐身", "无痕", "临时聊天", "临时对话", "密钥"} {
		if strings.Contains(lower, forbidden) {
			return false
		}
	}
	return true
}

func currentVisionWindow(policy nativeVisionPolicy) (activeVisionWindow, bool) {
	var w activeVisionWindow
	desktop, _, _ := visionUser.NewProc("OpenInputDesktop").Call(0, 0, 1) // DESKTOP_READOBJECTS. Fails on secure desktops.
	if desktop == 0 {
		return w, false
	}
	visionUser.NewProc("CloseDesktop").Call(desktop)
	last := struct{ Size, Tick uint32 }{Size: 8}
	if ok, _, _ := visionUser.NewProc("GetLastInputInfo").Call(uintptr(unsafe.Pointer(&last))); ok == 0 {
		return w, false
	}
	tick, _, _ := visionKernel.NewProc("GetTickCount").Call()
	if uint32(tick)-last.Tick >= 60000 {
		return w, false
	}
	w.hwnd, _, _ = visionUser.NewProc("GetForegroundWindow").Call()
	h := w.hwnd
	if h == 0 {
		return w, false
	}
	if owner, _, _ := visionUser.NewProc("GetWindow").Call(h, 4); owner != 0 {
		return w, false
	}
	if popup, _, _ := visionUser.NewProc("GetLastActivePopup").Call(h); popup != h {
		return w, false
	}
	if iconic, _, _ := visionUser.NewProc("IsIconic").Call(h); iconic != 0 {
		return w, false
	}
	if visible, _, _ := visionUser.NewProc("IsWindowVisible").Call(h); visible == 0 {
		return w, false
	}
	if enabled, _, _ := visionUser.NewProc("IsWindowEnabled").Call(h); enabled == 0 {
		return w, false
	}
	if hung, _, _ := visionUser.NewProc("IsHungAppWindow").Call(h); hung != 0 {
		return w, false
	}
	var affinity uint32
	if ok, _, _ := visionUser.NewProc("GetWindowDisplayAffinity").Call(h, uintptr(unsafe.Pointer(&affinity))); ok == 0 || affinity != 0 {
		return w, false
	}
	var class [128]uint16
	if n, _, _ := visionUser.NewProc("GetClassNameW").Call(h, uintptr(unsafe.Pointer(&class[0])), 128); n == 0 || windows.UTF16ToString(class[:]) == "#32770" {
		return w, false
	}
	thread, _, _ := visionUser.NewProc("GetWindowThreadProcessId").Call(h, uintptr(unsafe.Pointer(&w.pid)))
	if thread == 0 || w.pid == 0 {
		return w, false
	}
	var gui struct {
		Size, Flags                                        uint32
		Active, Focus, Capture, MenuOwner, MoveSize, Caret uintptr
		Area                                               visionRect
	}
	gui.Size = uint32(unsafe.Sizeof(gui))
	if ok, _, _ := visionUser.NewProc("GetGUIThreadInfo").Call(thread, uintptr(unsafe.Pointer(&gui))); ok == 0 || gui.Active != h || gui.Flags&^1 != 0 {
		return w, false
	}
	if gui.Focus != 0 {
		visionUser.NewProc("GetClassNameW").Call(gui.Focus, uintptr(unsafe.Pointer(&class[0])), 128)
		if strings.Contains(strings.ToLower(windows.UTF16ToString(class[:])), "edit") {
			style, _, _ := visionUser.NewProc("GetWindowLongW").Call(gui.Focus, ^uintptr(15))
			if style&0x20 != 0 {
				return w, false
			} // ES_PASSWORD
		}
	}
	process, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, w.pid)
	if err != nil {
		return w, false
	}
	defer windows.CloseHandle(process)
	var path [1024]uint16
	n := uint32(len(path))
	if ok, _, _ := visionKernel.NewProc("QueryFullProcessImageNameW").Call(uintptr(process), 0, uintptr(unsafe.Pointer(&path[0])), uintptr(unsafe.Pointer(&n))); ok == 0 {
		return w, false
	}
	w.exe = strings.ToLower(filepath.Base(windows.UTF16ToString(path[:n])))
	if !policy.allows(w.exe) {
		return w, false
	}
	var title [1024]uint16
	if n, _, _ := visionUser.NewProc("GetWindowTextW").Call(h, uintptr(unsafe.Pointer(&title[0])), 1024); n == 0 || n >= 1023 {
		return w, false
	}
	w.title = windows.UTF16ToString(title[:])
	if !w.allowed(policy) {
		return w, false
	}
	if ok, _, _ := visionUser.NewProc("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&w.bounds))); ok == 0 {
		return w, false
	}
	width, height := int(w.bounds.Right-w.bounds.Left), int(w.bounds.Bottom-w.bounds.Top)
	return w, width >= 480 && height >= 320 && width <= 8192 && height <= 8192 && width*height <= 20_000_000
}

func (w activeVisionWindow) jpeg(cfg nativeVisionPolicy) string {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	width, height := int(w.bounds.Right-w.bounds.Left), int(w.bounds.Bottom-w.bounds.Top)
	var header struct {
		Size          uint32
		Width, Height int32
		Planes, Bits  uint16
		Unused        [6]uint32
	}
	header.Size = uint32(unsafe.Sizeof(header))
	header.Width, header.Height, header.Planes, header.Bits = int32(width), -int32(height), 1, 32
	dc, _, _ := visionGDI.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		return ""
	}
	defer visionGDI.NewProc("DeleteDC").Call(dc)
	var pixels *byte
	bitmap, _, _ := visionGDI.NewProc("CreateDIBSection").Call(dc, uintptr(unsafe.Pointer(&header)), 0, uintptr(unsafe.Pointer(&pixels)), 0, 0)
	if bitmap == 0 {
		return ""
	}
	defer visionGDI.NewProc("DeleteObject").Call(bitmap)
	if pixels == nil {
		return ""
	}
	old, _, _ := visionGDI.NewProc("SelectObject").Call(dc, bitmap)
	if old == 0 || old == ^uintptr(0) {
		return ""
	}
	defer visionGDI.NewProc("SelectObject").Call(dc, old)
	buf := unsafe.Slice(pixels, width*height*4)
	clear(buf)
	if ok, _, _ := visionUser.NewProc("PrintWindow").Call(w.hwnd, dc, 2); ok == 0 {
		return ""
	}
	visionGDI.NewProc("GdiFlush").Call()
	scale := math.Min(1, math.Min(float64(cfg.MaxWidth)/float64(width), float64(cfg.MaxWidth*2/3)/float64(height)))
	out := image.NewRGBA(image.Rect(0, 0, int(float64(width)*scale), int(float64(height)*scale)))
	var changed int
	for y := 0; y < out.Rect.Dy(); y++ {
		row := int(float64(y)/scale) * width
		for x := 0; x < out.Rect.Dx(); x++ {
			i, j := 4*(row+int(float64(x)/scale)), y*out.Stride+x*4
			if buf[i] != buf[0] || buf[i+1] != buf[1] || buf[i+2] != buf[2] {
				changed++
			}
			out.Pix[j], out.Pix[j+1], out.Pix[j+2], out.Pix[j+3] = buf[i+2], buf[i+1], buf[i], 255
		}
	}
	if changed < 100 {
		return ""
	}
	var data bytes.Buffer
	if jpeg.Encode(&data, out, &jpeg.Options{Quality: cfg.Quality}) != nil || data.Len() > 6000000 {
		return ""
	}
	return base64.StdEncoding.EncodeToString(data.Bytes())
}

func monitorWindowsVision(a *AutoCollector, changed, shutdown <-chan struct{}) {
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	var due, last time.Time
	settle := func() time.Duration {
		return time.Duration(a.visionNative().SettleSeconds) * time.Second
	}
	due = time.Now().Add(settle())
	timer := time.NewTimer(time.Until(due))
	defer timer.Stop()
	for {
		select {
		case <-shutdown:
			return
		case <-changed:
			due = time.Now().Add(settle())
			if next := last.Add(16 * time.Second); next.After(due) {
				due = next
			}
			timer.Reset(time.Until(due))
			continue
		case <-ticker.C:
			if time.Now().Before(due) {
				continue
			}
		case <-timer.C:
			if time.Now().Before(due) {
				continue
			}
		}
		cfg := a.visionNative()
		if !cfg.Enabled {
			due = time.Time{}
			continue
		}
		due = time.Now().Add(time.Duration(max(15, cfg.Interval)) * time.Second)
		timer.Reset(time.Until(due))
		w, ok := currentVisionWindow(cfg)
		if !ok {
			continue
		}
		last = time.Now()
		data := w.jpeg(cfg)
		if data == "" || time.Since(last) > 5*time.Second {
			continue
		}
		select {
		case <-shutdown:
			return
		default:
		}
		next := a.visionNative()
		if !next.Enabled {
			continue
		}
		if now, ok := currentVisionWindow(next); !ok || now != w {
			continue
		}
		a.visionFrame(visionFrame{Quality: cfg.Quality, MaxWidth: cfg.MaxWidth, App: w.exe, Name: w.exe, At: last.UTC().Format(time.RFC3339Nano), Image: data})
	}
}
