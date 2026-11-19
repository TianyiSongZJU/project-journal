package main

import (
	"math"
	"strings"
	"syscall"
	"unsafe"
)

type trayMenuRow struct {
	label, detail string
	icon          string
	action        uintptr
	heading       bool
}

type trayMenuMeasure struct {
	control, controlID, itemID, width, height uint32
	data                                      uintptr
}

type trayMenuDraw struct {
	control, controlID, itemID, action, state uint32
	window, dc                                uintptr
	rect                                      launchRect
	data                                      uintptr
}

type trayMenuItemInfo struct {
	size, mask, kind, state, id       uint32
	submenu, checked, unchecked, data uintptr
	text                              *uint16
	length                            uint32
	bitmap                            uintptr
}

type trayMenu struct {
	rows                        []trayMenuRow
	font, largeFont, detailFont uintptr
	dpi                         int32
	frameWidth, frameHeight     int32
	dark, highContrast          bool
}

func (m *trayMenu) px(n int32) int32 { return (n*m.dpi + 48) / 96 }

func (m *trayMenu) show(owner uintptr) uintptr {
	menu, _, _ := trayUser.NewProc("CreatePopupMenu").Call()
	if menu == 0 {
		return 0
	}
	defer trayUser.NewProc("DestroyMenu").Call(menu)
	m.dpi = 96
	getDPI := trayUser.NewProc("GetDpiForWindow")
	if getDPI.Find() == nil {
		if dpi, _, _ := getDPI.Call(owner); dpi != 0 {
			m.dpi = int32(dpi)
		}
	}
	m.dark = windowsAppsUseDarkTheme()
	var contrast struct {
		size, flags uint32
		scheme      uintptr
	}
	contrast.size = uint32(unsafe.Sizeof(contrast))
	trayUser.NewProc("SystemParametersInfoW").Call(0x42, uintptr(contrast.size), uintptr(unsafe.Pointer(&contrast)), 0)
	m.highContrast = contrast.flags&1 != 0
	makeFont := func(size, weight int32, family string) uintptr {
		// Grayscale smoothing avoids ClearType color fringes on popup surfaces.
		const antialiasedQuality = 4
		const trueTypeOnly = 7
		font, _, _ := coverGDI.NewProc("CreateFontW").Call(uintptr(-m.px(size)), 0, 0, 0, uintptr(weight), 0, 0, 0, 1, trueTypeOnly, 0, antialiasedQuality, 0, uintptr(unsafe.Pointer(winstr(family))))
		return font
	}
	m.font, m.largeFont = makeFont(13, 400, "Microsoft YaHei UI"), makeFont(20, 600, "Microsoft YaHei UI")
	m.detailFont = makeFont(12, 400, "Microsoft YaHei UI")
	defer coverGDI.NewProc("DeleteObject").Call(m.font)
	defer coverGDI.NewProc("DeleteObject").Call(m.largeFont)
	defer coverGDI.NewProc("DeleteObject").Call(m.detailFont)
	for i, row := range m.rows {
		item := trayMenuItemInfo{
			mask: 0x163, // MIIM_FTYPE | MIIM_STRING | MIIM_DATA | MIIM_ID | MIIM_STATE
			kind: 0x100, id: uint32(row.action), data: uintptr(i + 1), text: winstr(row.label),
		}
		item.size = uint32(unsafe.Sizeof(item))
		if row.action == 0 {
			item.state = 3 // MFS_DISABLED
		}
		trayUser.NewProc("InsertMenuItemW").Call(menu, uintptr(i), 1, uintptr(unsafe.Pointer(&item)))
	}
	var pt struct{ X, Y int32 }
	trayUser.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&pt)))
	const returnCommand, alignRight, alignBottom = 0x100, 0x8, 0x20
	flags := uintptr(returnCommand | alignBottom)
	inset := m.px(12)
	x, y := pt.X-inset, pt.Y-inset
	cursor := launchRect{Left: pt.X, Top: pt.Y, Right: pt.X + 1, Bottom: pt.Y + 1}
	monitor, _, _ := trayUser.NewProc("MonitorFromRect").Call(uintptr(unsafe.Pointer(&cursor)), 2)
	info := struct {
		size          uint32
		monitor, work launchRect
		flags         uint32
	}{}
	info.size = uint32(unsafe.Sizeof(info))
	if ok, _, _ := trayUser.NewProc("GetMonitorInfoW").Call(monitor, uintptr(unsafe.Pointer(&info))); ok != 0 {
		x = max(x, info.work.Left+inset)
		y = min(y, info.work.Bottom-inset)
		// Leave room for the system's popup frame in addition to the row width.
		if x+m.px(trayMenuWidth+24) > info.work.Right-inset {
			x = info.work.Right - inset
			flags |= alignRight
		}
	}
	trayUser.NewProc("SetForegroundWindow").Call(owner)
	unhook := m.installPopupFrame()
	defer unhook()
	action, _, _ := trayUser.NewProc("TrackPopupMenu").Call(menu, flags, uintptr(x), uintptr(y), 0, owner, 0)
	trayUser.NewProc("PostMessageW").Call(owner, 0, 0, 0)
	return action
}

var trayPopupFrameTick func()
var trayPopupFrameTimer = syscall.NewCallback(func(_ uintptr, _ uint32, _ uintptr, _ uint32) uintptr {
	if trayPopupFrameTick != nil {
		trayPopupFrameTick()
	}
	return 0
})

// Skin only the popup window created by TrackPopupMenu. The system still
// handles placement, selection, keyboard navigation and dismissal.
func (m *trayMenu) installPopupFrame() func() {
	var popup uintptr
	var width, height int32
	process, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetCurrentProcessId").Call()
	trayPopupFrameTick = func() {
		if popup == 0 {
			class := winstr("#32768")
			for after := uintptr(0); ; {
				window, _, _ := trayUser.NewProc("FindWindowExW").Call(0, after, uintptr(unsafe.Pointer(class)), 0)
				if window == 0 {
					return
				}
				var pid uint32
				trayUser.NewProc("GetWindowThreadProcessId").Call(window, uintptr(unsafe.Pointer(&pid)))
				visible, _, _ := trayUser.NewProc("IsWindowVisible").Call(window)
				if uintptr(pid) == process && visible != 0 {
					popup = window
					break
				}
				after = window
			}
		}
		var rect launchRect
		trayUser.NewProc("GetWindowRect").Call(popup, uintptr(unsafe.Pointer(&rect)))
		w, h := rect.Right-rect.Left, rect.Bottom-rect.Top
		if w <= 0 || h <= 0 {
			return
		}
		diameter := uintptr(m.px(18))
		if w == width && h == height {
			m.repaintPopupFrame(popup)
			return
		}
		var client launchRect
		trayUser.NewProc("GetClientRect").Call(popup, uintptr(unsafe.Pointer(&client)))
		var origin struct{ X, Y int32 }
		trayUser.NewProc("ClientToScreen").Call(popup, uintptr(unsafe.Pointer(&origin)))
		x, y := origin.X-rect.Left, origin.Y-rect.Top
		if client.Right <= 0 || client.Bottom <= 0 {
			return
		}
		region, _, _ := coverGDI.NewProc("CreateRoundRectRgn").Call(uintptr(x), uintptr(y), uintptr(x+client.Right), uintptr(y+client.Bottom), diameter, diameter)
		if region == 0 {
			return
		}
		m.frameWidth, m.frameHeight = client.Right, client.Bottom
		if ok, _, _ := trayUser.NewProc("SetWindowRgn").Call(popup, region, 1); ok == 0 {
			m.frameWidth, m.frameHeight = 0, 0
			coverGDI.NewProc("DeleteObject").Call(region)
			return
		}
		width, height = w, h
		trayUser.NewProc("InvalidateRect").Call(popup, 0, 0)
		m.repaintPopupFrame(popup)
	}
	timer, _, _ := trayUser.NewProc("SetTimer").Call(0, 0, 16, trayPopupFrameTimer)
	return func() {
		trayPopupFrameTick = nil
		if timer != 0 {
			trayUser.NewProc("KillTimer").Call(0, timer)
		}
	}
}

func (m *trayMenu) repaintPopupFrame(popup uintptr) {
	dc, _, _ := trayUser.NewProc("GetDC").Call(popup)
	if dc == 0 {
		return
	}
	defer trayUser.NewProc("ReleaseDC").Call(popup, dc)
	m.drawFrame(dc, launchRect{Right: m.frameWidth, Bottom: m.frameHeight})
}

const trayMenuWidth = 250

func (m *trayMenu) measure(item *trayMenuMeasure) bool {
	if item.control != 1 || item.data == 0 || item.data > uintptr(len(m.rows)) {
		return false
	}
	item.width, item.height = uint32(m.px(trayMenuWidth)), uint32(m.px(26))
	row := m.rows[item.data-1]
	if row.heading {
		item.height = uint32(m.px(54))
		if _, note, _ := strings.Cut(row.detail, "\n"); note != "" {
			item.height = uint32(m.px(67))
		}
	} else if row.label == "" {
		item.height = uint32(m.px(9))
	}
	return true
}

func (m *trayMenu) draw(item *trayMenuDraw) bool {
	if item.control != 1 || item.data == 0 || item.data > uintptr(len(m.rows)) {
		return false
	}
	row := m.rows[item.data-1]
	selected := item.state&1 != 0 && row.action != 0
	bg, foreground, subtle, accent, line := uintptr(0xf5f8f6), uintptr(0x303a2b), uintptr(0x5b6a60), uintptr(0x465c31), uintptr(0xdce4db)
	if m.dark {
		bg, foreground, subtle, accent, line = 0x262b25, 0xe3eae3, 0xb2c1b4, 0xa4c5a6, 0x424d43
	}
	hover := uintptr(0xe0ecdf)
	if m.dark {
		hover = 0x3b4b3d
	}
	if m.highContrast {
		systemColor := func(id uintptr) uintptr { value, _, _ := trayUser.NewProc("GetSysColor").Call(id); return value }
		bg, foreground, subtle, line, hover = systemColor(4), systemColor(7), systemColor(7), systemColor(17), systemColor(13)
		accent = foreground
		if selected {
			foreground = systemColor(14)
			subtle, accent = foreground, foreground
		}
	}
	fill := func(rect launchRect, color uintptr) {
		brush, _, _ := coverGDI.NewProc("CreateSolidBrush").Call(color)
		trayUser.NewProc("FillRect").Call(item.dc, uintptr(unsafe.Pointer(&rect)), brush)
		coverGDI.NewProc("DeleteObject").Call(brush)
	}
	fill(item.rect, bg)
	defer m.drawFrame(item.dc, item.rect)
	glyphBackground := bg
	if selected {
		highlight := item.rect
		highlight.Left += m.px(5)
		highlight.Right -= m.px(5)
		highlight.Top++
		highlight.Bottom--
		fill(highlight, hover)
		glyphBackground = hover
	}
	coverGDI.NewProc("SetBkMode").Call(item.dc, 1)
	draw := func(label string, rect launchRect, font, color, flags uintptr) {
		if label == "" {
			return
		}
		old, _, _ := coverGDI.NewProc("SelectObject").Call(item.dc, font)
		defer coverGDI.NewProc("SelectObject").Call(item.dc, old)
		coverGDI.NewProc("SetTextColor").Call(item.dc, color)
		trayUser.NewProc("DrawTextW").Call(item.dc, uintptr(unsafe.Pointer(winstr(label))), ^uintptr(0), uintptr(unsafe.Pointer(&rect)), flags|0x8824)
	}
	r := item.rect
	r.Left += m.px(14)
	r.Right -= m.px(14)
	if row.label == "" {
		r.Top += m.px(4)
		r.Bottom = r.Top + 1
		fill(r, line)
		return true
	}
	icon := r
	icon.Right = icon.Left + m.px(16)
	if row.heading {
		label := r
		label.Top += m.px(5)
		label.Bottom = label.Top + m.px(20)
		icon.Top, icon.Bottom = label.Top, label.Bottom
		m.drawGlyph(item.dc, icon, row.icon, accent, glyphBackground, 13)
		label.Left += m.px(21)
		draw(row.label, label, m.detailFont, subtle, 0)
		value, note, _ := strings.Cut(row.detail, "\n")
		amount := r
		amount.Top += m.px(21)
		amount.Bottom = amount.Top + m.px(27)
		draw(value, amount, m.largeFont, accent, 0)
		if note != "" {
			r.Top += m.px(48)
			draw(note, r, m.detailFont, subtle, 0)
		}
		return true
	}
	m.drawGlyph(item.dc, icon, row.icon, accent, glyphBackground, 11)
	r.Left += m.px(21)
	draw(row.label, r, m.font, foreground, 0)
	if row.detail != "" {
		r.Left += m.px(70)
		draw(row.detail, r, m.detailFont, subtle, 2) // DT_RIGHT
	}
	return true
}

func (m *trayMenu) drawFrame(dc uintptr, row launchRect) {
	w, h := m.frameWidth, m.frameHeight
	if w <= 0 || h <= 0 {
		return
	}
	radius := float64(m.px(18)) / 2
	color := uintptr(0xaab6a7)
	if m.dark {
		color = 0x505c51
	}
	if m.highContrast {
		color, _, _ = trayUser.NewProc("GetSysColor").Call(7)
	}
	setPixel := coverGDI.NewProc("SetPixelV")
	for y := max(0, row.Top); y < min(h, row.Bottom); y++ {
		for x := max(0, row.Left); x < min(w, row.Right); x++ {
			dx := float64(min(x, w-1-x)) + .5
			dy := float64(min(y, h-1-y)) + .5
			if dx > radius+1 && dy > 1 {
				x = max(x, w-int32(radius)-2)
				continue
			}
			distance := radius - math.Hypot(math.Max(0, radius-dx), math.Max(0, radius-dy))
			if distance < 1.7 {
				setPixel.Call(dc, uintptr(x), uintptr(y), color)
			}
		}
	}
}

// Match the small line glyphs in JournalMenuGlyphPath on macOS. The window
// and power actions use the same silhouettes as their system symbols.
func (m *trayMenu) drawGlyph(dc uintptr, rect launchRect, name string, ink, background uintptr, size int32) {
	type point struct{ x, y float64 }
	pixels := m.px(size)
	left, top := (rect.Left+rect.Right-pixels)/2, (rect.Top+rect.Bottom-pixels)/2
	var paths [][]point
	var circle bool
	switch name {
	case "clock":
		circle = true
		paths = [][]point{{{5, 2.5}, {5, 5}, {3, 5}}}
	case "flag":
		paths = [][]point{{{4, 9}, {2, 1}, {8, 1}, {6.5, 4}, {2.75, 4}}}
	case "pause":
		paths = [][]point{{{3.2, 2.1}, {3.2, 7.9}}, {{6.8, 2.1}, {6.8, 7.9}}}
	case "play":
		paths = [][]point{{{3, 2}, {7, 5}, {3, 8}, {3, 2}}}
	case "window":
		paths = [][]point{{{.75, 1.5}, {9.25, 1.5}, {9.25, 8.5}, {.75, 8.5}, {.75, 1.5}}, {{.75, 4}, {9.25, 4}}}
	case "power":
		circle = true
		paths = [][]point{{{5, .75}, {5, 5}}}
	default:
		return
	}

	// Blend each pixel by stroke coverage, keeping diagonals and arcs smooth
	// even at the menu's 11 px icon size.
	setPixel := coverGDI.NewProc("SetPixelV")
	scale := float64(pixels) / 10
	for y := int32(0); y < pixels; y++ {
		for x := int32(0); x < pixels; x++ {
			px, py := (float64(x)+.5)/scale, (float64(y)+.5)/scale
			distance := math.Inf(1)
			if circle && !(name == "power" && py < 3 && math.Abs(px-5) < 2) {
				distance = math.Abs(math.Hypot(px-5, py-5) - 3.8)
			}
			for _, path := range paths {
				for i := 1; i < len(path); i++ {
					a, b := path[i-1], path[i]
					dx, dy := b.x-a.x, b.y-a.y
					t := reliefClamp(((px-a.x)*dx + (py-a.y)*dy) / (dx*dx + dy*dy))
					distance = math.Min(distance, math.Hypot(px-a.x-t*dx, py-a.y-t*dy))
				}
			}
			coverage := reliefClamp(.5 + (.5-distance)*scale)
			if coverage == 0 {
				continue
			}
			var color uintptr
			for shift := uint(0); shift < 24; shift += 8 {
				channel := coverage*float64(ink>>shift&255) + (1-coverage)*float64(background>>shift&255)
				color |= uintptr(math.Round(channel)) << shift
			}
			setPixel.Call(dc, uintptr(left+x), uintptr(top+y), color)
		}
	}
}
