package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math"
	"unsafe"
)

// Reuse four tiles from the original artwork in a rounded tray badge.
func newWindowsTrayIcon() uintptr {
	data, err := assets.ReadFile("web/app-icon.png")
	if err != nil {
		return 0
	}
	original, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return 0
	}
	size, _, _ := trayUser.NewProc("GetSystemMetrics").Call(49) // SM_CXSMICON
	if size < 16 || size > 128 {
		size = 16
	}
	bitmap := renderWindowsTrayIcon(original, int(size))
	var encoded bytes.Buffer
	if png.Encode(&encoded, bitmap) != nil {
		return 0
	}
	data = encoded.Bytes()
	icon, _, _ := trayUser.NewProc("CreateIconFromResourceEx").Call(uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), 1, 0x30000, size, size, 0)
	return icon
}

func renderWindowsTrayIcon(original image.Image, size int) *image.RGBA {
	bitmap := image.NewRGBA(image.Rect(0, 0, size, size))
	ink := color.RGBA{R: 173, G: 182, B: 170, A: 255}
	paper := color.RGBA{R: 246, G: 243, B: 234, A: 255}
	scale := float64(size) / 16
	center := float64(size) / 2
	const radius = 3.15
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			dx := math.Max(0, math.Abs((float64(x)+.5-center)/scale)-4.7)
			dy := math.Max(0, math.Abs((float64(y)+.5-center)/scale)-4.7)
			distance := math.Hypot(dx, dy)
			coverage := reliefClamp((radius-distance)*scale + .5)
			inside := reliefClamp((radius-.75-distance)*scale + .5)
			bitmap.SetRGBA(x, y, color.RGBA{
				R: uint8(float64(ink.R)*(coverage-inside) + float64(paper.R)*inside),
				G: uint8(float64(ink.G)*(coverage-inside) + float64(paper.G)*inside),
				B: uint8(float64(ink.B)*(coverage-inside) + float64(paper.B)*inside),
				A: uint8(255 * coverage),
			})
		}
	}
	// Bounds of the tiles in the original 256 px artwork, including their bevels.
	origins := [2][2]image.Point{{{68, 68}, {150, 68}}, {{109, 109}, {150, 109}}}
	tile := int(math.Round(4 * scale))
	gap := max(2, int(math.Round(1.75*scale)))
	if (size-gap)%2 != 0 {
		gap++ // Match the canvas parity for equal outer margins.
	}
	start := (size - 2*tile - gap) / 2
	tileRadius := 1.25 * scale
	tileCenter := float64(tile) / 2
	for row, sources := range origins {
		for col, source := range sources {
			for y := 0; y < tile; y++ {
				for x := 0; x < tile; x++ {
					x0, x1 := source.X+x*36/tile, source.X+(x+1)*36/tile
					y0, y1 := source.Y+y*36/tile, source.Y+(y+1)*36/tile
					var r, g, b uint32
					for py := y0; py < y1; py++ {
						for px := x0; px < x1; px++ {
							pr, pg, pb, _ := original.At(px, py).RGBA()
							r, g, b = r+pr, g+pg, b+pb
						}
					}
					count := uint32((x1 - x0) * (y1 - y0))
					dx := math.Max(0, math.Abs(float64(x)+.5-tileCenter)-(tileCenter-tileRadius))
					dy := math.Max(0, math.Abs(float64(y)+.5-tileCenter)-(tileCenter-tileRadius))
					coverage := reliefClamp(tileRadius + .5 - math.Hypot(dx, dy))
					px, py := start+col*(tile+gap)+x, start+row*(tile+gap)+y
					base := bitmap.RGBAAt(px, py)
					blend := func(value uint32, background uint8) uint8 {
						return uint8(coverage*float64(value/count>>8) + (1-coverage)*float64(background))
					}
					bitmap.SetRGBA(px, py, color.RGBA{
						R: blend(r, base.R), G: blend(g, base.G), B: blend(b, base.B), A: 255,
					})
				}
			}
		}
	}
	return bitmap
}
