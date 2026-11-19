package main

import (
	"fmt"
	"golang.org/x/sys/windows"
	"math"
	"os"
	"os/exec"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

var trayUser = syscall.NewLazyDLL("user32.dll")

func winstr(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

type trayClass struct {
	Size, Style                   uint32
	Proc                          uintptr
	ClsExtra, WndExtra            int32
	Instance, Icon, Cursor, Brush uintptr
	Menu, Name                    *uint16
	SmallIcon                     uintptr
}
type trayMessage struct {
	Window         uintptr
	Message        uint32
	WParam, LParam uintptr
	Time           uint32
	X, Y           int32
	Private        uint32
}
type trayNotify struct {
	Size               uint32
	Window             uintptr
	ID, Flags, Message uint32
	Icon               uintptr
	Tip                [128]uint16
	State, StateMask   uint32
	Info               [256]uint16
	Timeout            uint32
	Title              [64]uint16
	InfoFlags          uint32
	GUID               windows.GUID
	BalloonIcon        uintptr
}

func runWindow(address string) {
	if uiOnly || currentAuto == nil {
		runWindowUI(address)
		return
	}
	var child *exec.Cmd
	var mu sync.Mutex
	warmOpen := backgroundOnly
	open := func(todayDeadlines bool) {
		mu.Lock()
		defer mu.Unlock()
		if child != nil && child.Process != nil {
			pid := uint32(child.Process.Pid)
			callback := syscall.NewCallback(func(h, lp uintptr) uintptr {
				var wp uint32
				trayUser.NewProc("GetWindowThreadProcessId").Call(h, uintptr(unsafe.Pointer(&wp)))
				if wp == pid {
					if todayDeadlines {
						var class [32]uint16
						trayUser.NewProc("GetClassNameW").Call(h, uintptr(unsafe.Pointer(&class[0])), uintptr(len(class)))
						if syscall.UTF16ToString(class[:]) != "webview" {
							return 1
						}
						trayUser.NewProc("PostMessageW").Call(h, windowsTodayDeadlinesMessage, 0, 0)
					}
					trayUser.NewProc("ShowWindow").Call(h, 9)
					trayUser.NewProc("SetForegroundWindow").Call(h)
				}
				return 1
			})
			trayUser.NewProc("EnumWindows").Call(callback, 0)
			return
		}
		exe, _ := os.Executable()
		args := []string{"--ui-only", "--data-dir", currentAuto.store.dir, "--auto-home", currentAuto.home}
		if warmOpen {
			args = append(args, "--warm-open")
		}
		if todayDeadlines {
			args = append(args, "--today-deadlines")
		}
		cmd := exec.Command(exe, args...)
		if cmd.Start() == nil {
			child = cmd
			warmOpen = true
			go func() {
				cmd.Wait()
				mu.Lock()
				if child == cmd {
					child = nil
				}
				mu.Unlock()
			}()
		}
	}
	instance, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	var hwnd uintptr
	shell := syscall.NewLazyDLL("shell32.dll")
	notify := trayNotify{ID: 1, Flags: 7, Message: 0x8001}
	notify.Size = uint32(unsafe.Sizeof(notify))
	copy(notify.Tip[:], syscall.StringToUTF16("项目手记 · 后台记录"))
	if icon := newWindowsTrayIcon(); icon != 0 {
		defer trayUser.NewProc("DestroyIcon").Call(icon)
		notify.Icon = icon
	} else {
		notify.Icon, _, _ = trayUser.NewProc("LoadIconW").Call(instance, windowsAppIconID)
	}
	const quitRetryTimer = 0x4a45
	var quitRequestedAt time.Time
	var quitTargetPID uint32
	quit := func() {
		mu.Lock()
		var pid uint32
		if child != nil && child.Process != nil {
			pid = uint32(child.Process.Pid)
		}
		mu.Unlock()
		if pid == 0 {
			trayUser.NewProc("PostMessageW").Call(hwnd, 0x10, 0, 0)
			return
		}
		quitTargetPID = pid
		quitRequestedAt = time.Now()
		trayUser.NewProc("SetTimer").Call(hwnd, quitRetryTimer, 40, 0)
	}
	// Keep one callback for the life of the tray, including retries while the
	// child is still starting and has not installed its save handler.
	sendQuit := syscall.NewCallback(func(window, _ uintptr) uintptr {
		var pid uint32
		trayUser.NewProc("GetWindowThreadProcessId").Call(window, uintptr(unsafe.Pointer(&pid)))
		if pid != quitTargetPID {
			return 1
		}
		ready, _, _ := trayUser.NewProc("GetPropW").Call(window, uintptr(unsafe.Pointer(winstr(windowsTrayQuitReadyProperty))))
		if ready == 0 {
			return 1
		}
		if ok, _, _ := trayUser.NewProc("PostMessageW").Call(window, windowsTrayQuitMessage, hwnd, 0); ok != 0 {
			quitTargetPID = 0
			return 0
		}
		return 1
	})
	var popup *trayMenu
	proc := syscall.NewCallback(func(h uintptr, msg uint32, wp, lp uintptr) uintptr {
		switch msg {
		case 0x113: // WM_TIMER
			if wp == quitRetryTimer {
				mu.Lock()
				running := child != nil
				mu.Unlock()
				if !running {
					trayUser.NewProc("PostMessageW").Call(h, 0x10, 0, 0)
				} else if quitTargetPID != 0 {
					trayUser.NewProc("EnumWindows").Call(sendQuit, 0)
				}
				if !running || quitTargetPID == 0 || time.Since(quitRequestedAt) > 15*time.Second {
					trayUser.NewProc("KillTimer").Call(h, quitRetryTimer)
				}
				return 0
			}
		case 0x2c: // WM_MEASUREITEM
			if popup != nil && popup.measure((*trayMenuMeasure)(unsafe.Pointer(lp))) {
				return 1
			}
		case 0x2b: // WM_DRAWITEM
			if popup != nil && popup.draw((*trayMenuDraw)(unsafe.Pointer(lp))) {
				return 1
			}
		case 0x8001:
			if lp == 0x203 || lp == 0x202 {
				open(false)
			}
			if lp == 0x205 {
				if popup != nil {
					return 0
				}
				summary := trayMenuRow{label: "今日投入", detail: "暂时无法读取", icon: "clock", heading: true}
				deadline := trayMenuRow{label: "今日截止", detail: "暂时无法读取", icon: "flag"}
				currentAuto.store.mu.Lock()
				dayState, _, dayErr := currentAuto.store.read()
				currentAuto.store.mu.Unlock()
				if dayErr == nil {
					today := time.Now().Format("2006-01-02")
					hours, estimated, missing := dailyMenuHours(dayState, today)
					minutes := int(math.Round(hours * 60))
					summary.detail = fmt.Sprintf("%d 小时 %02d 分钟", minutes/60, minutes%60)
					var note string
					if estimated > 0 {
						note = "含估算投入"
					}
					if missing > 0 {
						if note != "" {
							note += " · "
						}
						note += fmt.Sprintf("%d 条记录待配置", missing)
					}
					summary.detail += "\n" + note
					deadline.detail = "暂无"
					if due := dailyMenuDeadlineCount(dayState, today); due > 0 {
						deadline.detail = fmt.Sprintf("%d 项待完成", due)
						deadline.action = 4
					}
				}
				c, _ := currentAuto.configSnapshot()
				currentAuto.mu.Lock()
				stats := currentAuto.stats
				currentAuto.mu.Unlock()
				stats = effectiveAutoStats(c, stats)
				status := stats.Status
				if stats.Status == "监听中" {
					if c.Activity {
						status = "文件与时长辅助"
					} else {
						status = "仅文件活动"
					}
				}
				label := "继续自动记录"
				toggleIcon := "play"
				if c.Enabled {
					label = "暂停自动记录"
					toggleIcon = "pause"
				}
				popup = &trayMenu{rows: []trayMenuRow{
					summary, {}, deadline, {label: "自动记录", detail: status, icon: "clock"},
					{label: label, icon: toggleIcon, action: 2}, {},
					{label: "打开项目手记", icon: "window", action: 1},
					{label: "退出项目手记", icon: "power", action: 3},
				}}
				action := popup.show(h)
				popup = nil
				switch action {
				case 1:
					open(false)
				case 2:
					c, r := currentAuto.configSnapshot()
					c.Enabled = !c.Enabled
					currentAuto.saveConfig(c, r)
				case 3:
					quit()
				case 4:
					open(true)
				}
			}
			return 0
		case 0x10:
			shell.NewProc("Shell_NotifyIconW").Call(2, uintptr(unsafe.Pointer(&notify)))
			trayUser.NewProc("DestroyWindow").Call(h)
			return 0
		case 2:
			trayUser.NewProc("PostQuitMessage").Call(0)
			return 0
		}
		v, _, _ := trayUser.NewProc("DefWindowProcW").Call(h, uintptr(msg), wp, lp)
		return v
	})
	cls := trayClass{Proc: proc, Instance: instance, Name: winstr("ProjectJournalV2Tray")}
	cls.Size = uint32(unsafe.Sizeof(cls))
	trayUser.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&cls)))
	hwnd, _, _ = trayUser.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(cls.Name)), uintptr(unsafe.Pointer(winstr("项目手记后台"))), 0, 0, 0, 0, 0, 0, 0, instance, 0)
	if hwnd == 0 {
		windowsMessage("项目手记", "无法建立后台窗口")
		return
	}
	notify.Window = hwnd
	shell.NewProc("Shell_NotifyIconW").Call(0, uintptr(unsafe.Pointer(&notify)))
	nativeClose = func() {
		mu.Lock()
		var pid uint32
		if child != nil && child.Process != nil {
			pid = uint32(child.Process.Pid)
		}
		mu.Unlock()
		if pid != 0 {
			callback := syscall.NewCallback(func(h, lp uintptr) uintptr {
				var wp uint32
				trayUser.NewProc("GetWindowThreadProcessId").Call(h, uintptr(unsafe.Pointer(&wp)))
				if wp == pid {
					trayUser.NewProc("PostMessageW").Call(h, 0x10, 0, 0)
				}
				return 1
			})
			trayUser.NewProc("EnumWindows").Call(callback, 0)
		}
		trayUser.NewProc("PostMessageW").Call(hwnd, 0x10, 0, 0)
	}
	if !backgroundOnly {
		open(false)
	}
	var msg trayMessage
	for {
		result, _, _ := trayUser.NewProc("GetMessageW").Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(result) <= 0 {
			break
		}
		trayUser.NewProc("TranslateMessage").Call(uintptr(unsafe.Pointer(&msg)))
		trayUser.NewProc("DispatchMessageW").Call(uintptr(unsafe.Pointer(&msg)))
	}
}
func windowsChooseFolder(owner uintptr) []string {
	type browseInfo struct {
		Owner, Root     uintptr
		Display         *uint16
		Title           *uint16
		Flags           uint32
		Callback, Param uintptr
		Image           int32
	}
	display := make([]uint16, 260)
	info := browseInfo{Owner: owner, Display: &display[0], Title: winstr("选择项目资料夹（可多次添加）"), Flags: 0x41}
	shell := syscall.NewLazyDLL("shell32.dll")
	item, _, _ := shell.NewProc("SHBrowseForFolderW").Call(uintptr(unsafe.Pointer(&info)))
	if item == 0 {
		return []string{}
	}
	defer syscall.NewLazyDLL("ole32.dll").NewProc("CoTaskMemFree").Call(item)
	path := make([]uint16, 32768)
	ok, _, _ := shell.NewProc("SHGetPathFromIDListW").Call(item, uintptr(unsafe.Pointer(&path[0])))
	if ok == 0 {
		return []string{}
	}
	return []string{syscall.UTF16ToString(path)}
}
