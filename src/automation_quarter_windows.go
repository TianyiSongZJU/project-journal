package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2/pkg/edge"
)

// When the main WebView has been released, evaluate the same embedded module
// in a short-lived, windowless helper. No app URL, session or user paths are
// needed by the child. Input is JSON on stdin, never executable source.
func init() {
	if len(os.Args) != 2 || os.Args[1] != "--evaluate-quarter" {
		return
	}
	runtime.LockOSThread()
	input, err := io.ReadAll(io.LimitReader(os.Stdin, 16<<20))
	if err != nil || !json.Valid(input) {
		os.Exit(1)
	}
	encoded, _ := json.Marshal(string(input))
	hwnd, _, _ := trayUser.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(winstr("STATIC"))), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
	if hwnd == 0 {
		os.Exit(1)
	}
	worker := edge.NewChromium()
	cache, _ := os.UserCacheDir()
	worker.DataPath = filepath.Join(cache, "ProjectJournal", "QuarterWebView")
	worker.MessageCallback = func(result string) {
		if result == "ready" {
			worker.Eval("(()=>{\n" + suggestionEngine + "\nwindow.chrome.webview.postMessage(JSON.stringify(quarterDecision(JSON.parse(" + string(encoded) + "))));})()")
			return
		}
		if !json.Valid([]byte(result)) {
			os.Exit(1)
		}
		_, _ = io.WriteString(os.Stdout, result)
		os.Exit(0)
	}
	if !worker.Embed(hwnd) {
		os.Exit(1)
	}
	worker.NavigateToString("<script>window.chrome.webview.postMessage('ready')</script>")
	var msg trayMessage
	for {
		result, _, _ := trayUser.NewProc("GetMessageW").Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(result) <= 0 {
			break
		}
		trayUser.NewProc("TranslateMessage").Call(uintptr(unsafe.Pointer(&msg)))
		trayUser.NewProc("DispatchMessageW").Call(uintptr(unsafe.Pointer(&msg)))
	}
	os.Exit(1)
}

func trayQuarterLoop(ctx context.Context, mu *sync.Mutex, child **exec.Cmd) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	exe, err := os.Executable()
	if err != nil {
		return
	}
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			mu.Lock()
			open := *child != nil
			mu.Unlock()
			if open {
				continue
			}
			job, err := currentAuto.prepareQuarter(now, false)
			if err != nil || job == nil {
				continue
			}
			raw, err := json.Marshal(job)
			if err != nil {
				continue
			}
			run, cancel := context.WithTimeout(ctx, 25*time.Second)
			cmd := exec.CommandContext(run, exe, "--evaluate-quarter")
			cmd.Stdin = bytes.NewReader(raw)
			output, err := cmd.Output()
			cancel()
			var result quarterResult
			if err != nil || json.Unmarshal(output, &result) != nil {
				continue
			}
			mu.Lock()
			if *child == nil && ctx.Err() == nil {
				_, _ = currentAuto.finishQuarter(time.Now(), result)
			}
			mu.Unlock()
		}
	}
}
