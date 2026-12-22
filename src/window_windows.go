package main

import (
	"encoding/json"
	"flag"
	"fmt"
	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

// The Windows resource compiler assigns ID 1 to the manifest, then ID 2 to the icon group.
const windowsAppIconID = 2

var windowsWarmOpen bool
var windowsOpenTodayDeadlines bool

const windowsTodayDeadlinesMessage = 0x8002 // WM_APP + 2
const windowsTrayQuitMessage = 0x8003
const windowsTrayQuitReadyProperty = "ProjectJournal.TrayQuitReady"

func init() {
	runtime.LockOSThread()
	flag.BoolVar(&backgroundOnly, "background", false, "登录后仅在后台运行")
	flag.BoolVar(&windowsWarmOpen, "warm-open", false, "从托盘重新打开窗口")
	flag.BoolVar(&windowsOpenTodayDeadlines, "today-deadlines", false, "打开今日截止节点")
	showLaunchError = func(message string) { windowsMessage("项目手记 · 无法启动", message) }
}
func windowsMessage(title, message string) {
	t, _ := syscall.UTF16PtrFromString(title)
	m, _ := syscall.UTF16PtrFromString(message)
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x10)
}
func runWindowUI(address string) {
	if version, e := webviewloader.GetInstalledVersion(); e != nil || version == "" {
		windowsMessage("项目手记 · 缺少系统组件", "请先安装 Microsoft WebView2 Runtime，再重新打开项目手记。\n\n官方下载：https://developer.microsoft.com/microsoft-edge/webview2/\n\n这只需安装一次，项目数据不会上传。")
		return
	}
	var view struct {
		UI struct {
			Appearance launchTheme `json:"appearance"`
		} `json:"ui"`
	}
	viewHome := autoHome(flag.Lookup("data-dir").Value.String(), flag.Lookup("auto-home").Value.String())
	if data, err := os.ReadFile(filepath.Join(viewHome, "view-state.json")); err == nil {
		_ = json.Unmarshal(data, &view)
	}
	nativeLaunchAppearance = view.UI.Appearance
	if nativeLaunchAppearance.Scheme == "dark" {
		nativeLaunchAppearance.Dark = true
	} else if nativeLaunchAppearance.Scheme != "light" {
		nativeLaunchAppearance.Dark = windowsAppsUseDarkTheme()
	}
	cache, _ := os.UserCacheDir()
	var launchCover *windowsLaunchCover
	w := webview2.NewWithOptions(webview2.WebViewOptions{DataPath: filepath.Join(cache, "ProjectJournal", "WebView2"), AutoFocus: true, WindowOptions: webview2.WindowOptions{Title: "项目手记", IconId: windowsAppIconID, Width: 1120, Height: 740, Center: true, OnCreated: func(hwnd uintptr) {
		style, _, _ := trayUser.NewProc("GetWindowLongW").Call(hwnd, ^uintptr(15))     // GWL_STYLE
		trayUser.NewProc("SetWindowLongW").Call(hwnd, ^uintptr(15), style&^0x00C00000) // WS_CAPTION
		installWindowsTopFrame(hwnd)
		trayUser.NewProc("SetWindowPos").Call(hwnd, 0, 0, 0, 0, 0, 0x37) // Recalculate the frame.
		launchCover = newWindowsLaunchCover(hwnd, windowsWarmOpen)
	}}})
	if w == nil {
		windowsMessage("项目手记", "无法创建窗口，请确认 WebView2 Runtime 已安装。")
		return
	}
	defer w.Destroy()
	defer launchCover.dismiss()
	nativeFramesBeforeWebview := 0
	if launchCover != nil {
		nativeFramesBeforeWebview = launchCover.paintedFrames
	}
	w.Bind("journalLaunchPainted", func() map[string]any {
		// WebView2 message callbacks already run on this window's UI thread.
		mode := ""
		frames := 0
		if launchCover != nil {
			mode = launchCover.mode
			frames = launchCover.paintedFrames
		}
		return map[string]any{"removed": launchCover == nil || launchCover.hwnd == 0, "error": windowsCoverError, "mode": mode, "frames": frames, "beforeWebview": nativeFramesBeforeWebview, "native": true}
	})
	if launchCover != nil {
		launchCover.onDone = func() {
			w.Eval("window.journalLaunchNativeMetrics=" + fmt.Sprintf(`{"frames":%d,"averageMs":%.3f,"maxMs":%.3f}`, launchCover.paintedFrames, float64(launchCover.totalFrame)/float64(time.Millisecond)/float64(max(1, launchCover.paintedFrames)), float64(launchCover.maxFrame)/float64(time.Millisecond)) + ";window.journalLaunchCoverReleased=true;window.dispatchEvent(new Event('journal-native-launch-finished'));")
		}
	}
	w.Bind("journalFinishLaunch", func(reduced bool) bool {
		if launchCover == nil || launchCover.hwnd == 0 {
			return false
		}
		launchCover.finish(reduced)
		return true
	})
	// Keep display preferences local and stable across the backend's random ports.
	viewPath := filepath.Join(autoHome(flag.Lookup("data-dir").Value.String(), flag.Lookup("auto-home").Value.String()), "windows-view.json")
	var viewMu sync.Mutex
	w.Bind("journalLoadHiddenClients", func() ([]string, error) {
		viewMu.Lock()
		defer viewMu.Unlock()
		b, err := os.ReadFile(viewPath)
		if os.IsNotExist(err) {
			return []string{}, nil
		}
		if err != nil {
			return nil, err
		}
		var hidden []string
		err = json.Unmarshal(b, &hidden)
		return hidden, err
	})
	w.Bind("journalSaveHiddenClients", func(hidden []string) error {
		viewMu.Lock()
		defer viewMu.Unlock()
		b, err := json.Marshal(hidden)
		if err != nil {
			return err
		}
		if err = os.MkdirAll(filepath.Dir(viewPath), 0755); err != nil {
			return err
		}
		return atomicWrite(viewPath, b)
	})
	w.SetSize(720, 550, webview2.HintMin)
	hwnd := uintptr(w.Window())
	w.Bind("journalWindowAction", func(action string) {
		switch action {
		case "minimize":
			trayUser.NewProc("PostMessageW").Call(hwnd, 0x112, 0xf020, 0)
		case "maximize":
			command := uintptr(0xf030)
			if maximized, _, _ := trayUser.NewProc("IsZoomed").Call(hwnd); maximized != 0 {
				command = 0xf120
			}
			trayUser.NewProc("PostMessageW").Call(hwnd, 0x112, command, 0)
		case "close":
			trayUser.NewProc("PostMessageW").Call(hwnd, 0x10, 0, 0)
		case "drag":
			trayUser.NewProc("ReleaseCapture").Call()
			trayUser.NewProc("PostMessageW").Call(hwnd, 0x112, 0xf012, 0)
		}
	})
	// Keep native Windows presentation separate from the shared macOS styles.
	started := int64(0)
	if launchCover != nil {
		started = launchCover.started.UnixMilli()
	}
	w.Init(`window.journalLaunchNative = true;window.journalLaunchStarted = ` + strconv.FormatInt(started, 10) + `;window.journalLaunchWarm = ` + map[bool]string{true: "true", false: "false"}[windowsWarmOpen] + `;window.journalWindowsHost = true;
	document.addEventListener("DOMContentLoaded", () => {
		document.documentElement.classList.add("native-windows");
		const style = document.createElement("link");
		style.rel = "stylesheet";
		style.href = "windows.css";
		document.head.appendChild(style);
		void import('./windows-titlebar.js');
	}, { once: true });`)
	nativeClose = func() { w.Dispatch(w.Terminate) }
	// Wait for the renderer to finish saving before accepting native window close.
	closing, closeApproved := false, false
	var quitTray uintptr
	w.Bind("journalNativeCloseReady", func(ok bool) {
		w.Dispatch(func() {
			closing = false
			if ok {
				closeApproved = true
				w.Destroy()
			} else if quitTray != 0 {
				quitTray = 0
				trayUser.NewProc("ShowWindow").Call(hwnd, 9)
				trayUser.NewProc("SetForegroundWindow").Call(hwnd)
			}
		})
	})
	user32 := syscall.NewLazyDLL("user32.dll")
	setProc := user32.NewProc("SetWindowLongPtrW")
	callProc := user32.NewProc("CallWindowProcW")
	var previous uintptr
	hook := syscall.NewCallback(func(hwnd uintptr, msg uint32, wp, lp uintptr) uintptr {
		if msg == windowsTrayQuitMessage {
			quitTray = wp
			msg = 0x0010 // Reuse the normal save-before-close path.
		}
		if msg == windowsTodayDeadlinesMessage {
			w.Eval("if (window.journalOpenTodayDeadlines) void window.journalOpenTodayDeadlines(); else window.journalPendingTodayDeadlines = true;")
			return 0
		}
		if msg == 0x0010 && !closeApproved {
			if !closing {
				closing = true
				requireCollector := !uiOnly || quitTray != 0
				w.Eval(fmt.Sprintf(`(async()=>{try {
					const ok = await (window.journalFlush?.({requireCollector:%t,requireView:false}) ?? true);
					if (!ok) window.journalReportCloseFailure?.();
					await window.journalNativeCloseReady(!!ok);
				} catch {
					window.journalReportCloseFailure?.();
					await window.journalNativeCloseReady(false);
				}})();`, requireCollector))
			}
			return 0
		}
		value, _, _ := callProc.Call(previous, hwnd, uintptr(msg), wp, lp)
		return value
	})
	previous, _, _ = setProc.Call(uintptr(w.Window()), ^uintptr(3), hook)
	// The tray can request a save only after the page has installed its flush hook.
	w.Bind("journalTrayQuitReady", func() {
		user32.NewProc("SetPropW").Call(hwnd, uintptr(unsafe.Pointer(winstr(windowsTrayQuitReadyProperty))), 1)
	})
	w.Bind("journalWorkOpen", func(address string) bool { return windowsWorkOpen(uintptr(w.Window()), address) })
	w.Bind("journalWorkFile", func(initial string) string { return windowsWorkFile(uintptr(w.Window()), initial) })
	w.Bind("journalChooseFolder", func() []string { return windowsChooseFolder(uintptr(w.Window())) })
	w.Bind("journalSetAppearance", func(dark bool) {
		w.Dispatch(func() {
			setWindowsFrameBorder(hwnd, dark)
			var value int32
			if dark {
				value = 1
			}
			// Windows 10 20H1 and later use attribute 20; older builds use 19.
			proc := syscall.NewLazyDLL("dwmapi.dll").NewProc("DwmSetWindowAttribute")
			result, _, _ := proc.Call(uintptr(w.Window()), 20, uintptr(unsafe.Pointer(&value)), 4)
			if int32(result) < 0 {
				proc.Call(uintptr(w.Window()), 19, uintptr(unsafe.Pointer(&value)), 4)
			}
		})
	})
	if initial, err := json.Marshal(nativeLaunchAppearance); err == nil {
		w.Init("window.journalInitialAppearance = " + string(initial))
	}
	if windowsOpenTodayDeadlines {
		w.Init("window.journalPendingTodayDeadlines = true;")
	}
	w.Navigate(address)
	w.Run()
	if closeApproved && quitTray != 0 {
		trayUser.NewProc("PostMessageW").Call(quitTray, 0x0010, 0, 0)
	}
}

// Extend the themed client area into the leftover top resize border. Keep the
// standard insets when maximized so the title bar stays inside the work area.
func installWindowsTopFrame(hwnd uintptr) {
	var previous uintptr
	call := trayUser.NewProc("CallWindowProcW")
	callback := syscall.NewCallback(func(h uintptr, msg uint32, wp, lp uintptr) uintptr {
		if msg == 0x83 && lp != 0 { // WM_NCCALCSIZE
			rect := (*launchRect)(unsafe.Pointer(lp))
			top := rect.Top
			result, _, _ := call.Call(previous, h, uintptr(msg), wp, lp)
			if maximized, _, _ := trayUser.NewProc("IsZoomed").Call(h); maximized == 0 {
				rect.Top = top
			}
			return result
		}
		result, _, _ := call.Call(previous, h, uintptr(msg), wp, lp)
		if msg == 0x84 && result == 1 { // WM_NCHITTEST, HTCLIENT
			var rect launchRect
			trayUser.NewProc("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&rect)))
			y := int32(int16(lp >> 16))
			if maximized, _, _ := trayUser.NewProc("IsZoomed").Call(h); maximized == 0 && y >= rect.Top && y < rect.Top+4 {
				return 12 // HTTOP
			}
		}
		return result
	})
	previous, _, _ = trayUser.NewProc("SetWindowLongPtrW").Call(hwnd, ^uintptr(3), callback)
	setWindowsFrameBorder(hwnd, nativeLaunchAppearance.Dark)
}

func setWindowsFrameBorder(hwnd uintptr, dark bool) {
	color := uint32(0x00a7afa8) // COLORREF: subdued gray-green on a light surface.
	if dark {
		color = 0x00525a53
	}
	syscall.NewLazyDLL("dwmapi.dll").NewProc("DwmSetWindowAttribute").Call(hwnd, 34, uintptr(unsafe.Pointer(&color)), 4)
}

func windowsAppsUseDarkTheme() bool {
	var light uint32 = 1
	size := uint32(4)
	key := winstr(`Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`)
	name := winstr("AppsUseLightTheme")
	syscall.NewLazyDLL("advapi32.dll").NewProc("RegGetValueW").Call(0x80000001, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(name)), 0x10, 0, uintptr(unsafe.Pointer(&light)), uintptr(unsafe.Pointer(&size)))
	return light == 0
}
