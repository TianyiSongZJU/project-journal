package main

import (
	"strings"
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
		font, _, _ := coverGDI.NewProc("CreateFontW").Call(uintptr(-m.px(size)), 0, 0, 0, uintptr(weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(winstr(family))))
		return font
	}
	m.font, m.largeFont = makeFont(12, 400, "Segoe UI"), makeFont(19, 600, "Segoe UI")
	m.detailFont = makeFont(11, 400, "Segoe UI")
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
	trayUser.NewProc("SetForegroundWindow").Call(owner)
	action, _, _ := trayUser.NewProc("TrackPopupMenu").Call(menu, 0x100, uintptr(pt.X), uintptr(pt.Y), 0, owner, 0)
	trayUser.NewProc("PostMessageW").Call(owner, 0, 0, 0)
	return action
}

func (m *trayMenu) measure(item *trayMenuMeasure) bool {
	if item.control != 1 || item.data == 0 || item.data > uintptr(len(m.rows)) {
		return false
	}
	item.width, item.height = uint32(m.px(250)), uint32(m.px(26))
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
	if selected {
		highlight := item.rect
		highlight.Left += m.px(5)
		highlight.Right -= m.px(5)
		highlight.Top++
		highlight.Bottom--
		fill(highlight, hover)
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
		m.drawGlyph(item.dc, icon, row.icon, accent, 13)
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
	m.drawGlyph(item.dc, icon, row.icon, accent, 11)
	r.Left += m.px(21)
	draw(row.label, r, m.font, foreground, 0)
	if row.detail != "" {
		r.Left += m.px(70)
		draw(row.detail, r, m.detailFont, subtle, 2) // DT_RIGHT
	}
	return true
}

// Match the small line glyphs in JournalMenuGlyphPath on macOS. The window
// and power actions use the same silhouettes as their system symbols.
func (m *trayMenu) drawGlyph(dc uintptr, rect launchRect, name string, color uintptr, size int32) {
	type point struct{ x, y int32 }
	pixels := m.px(size)
	left, top := (rect.Left+rect.Right-pixels)/2, (rect.Top+rect.Bottom-pixels)/2
	at := func(x, y int32) point { return point{left + (pixels*x+5)/10, top + (pixels*y+5)/10} }
	pen, _, _ := coverGDI.NewProc("CreatePen").Call(0, uintptr(max(1, m.px(1))), color)
	old, _, _ := coverGDI.NewProc("SelectObject").Call(dc, pen)
	defer coverGDI.NewProc("DeleteObject").Call(pen)
	defer coverGDI.NewProc("SelectObject").Call(dc, old)
	line := func(coords ...int32) {
		points := make([]point, len(coords)/2)
		for i := range points {
			points[i] = at(coords[i*2], coords[i*2+1])
		}
		coverGDI.NewProc("Polyline").Call(dc, uintptr(unsafe.Pointer(&points[0])), uintptr(len(points)))
	}
	arc := func(x1, y1, x2, y2 int32) {
		a, b, c, d := at(1, 1), at(10, 10), at(x1, y1), at(x2, y2)
		coverGDI.NewProc("Arc").Call(dc, uintptr(a.x), uintptr(a.y), uintptr(b.x), uintptr(b.y), uintptr(c.x), uintptr(c.y), uintptr(d.x), uintptr(d.y))
	}
	switch name {
	case "clock":
		arc(5, 1, 5, 1)
		line(5, 3, 5, 5, 3, 5)
	case "flag":
		line(4, 9, 2, 1, 8, 1, 7, 4, 3, 4)
	case "pause":
		line(3, 2, 3, 8)
		line(7, 2, 7, 8)
	case "play":
		line(3, 2, 7, 5, 3, 8, 3, 2)
	case "window":
		line(0, 1, 10, 1, 10, 9, 0, 9, 0, 1)
		line(0, 4, 10, 4)
	case "power":
		arc(3, 1, 7, 1)
		line(5, 0, 5, 5)
	}
}
