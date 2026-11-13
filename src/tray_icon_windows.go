package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math"
	"unsafe"
)

// Keep the original tile artwork, but lay it out for the notification area's
// pixel grid. Each tile and each gap needs its own pixels at 16 px.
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
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			dx := math.Max(0, math.Abs((float64(x)+.5)/scale-8)-4.7)
			dy := math.Max(0, math.Abs((float64(y)+.5)/scale-8)-4.7)
			distance := math.Hypot(dx, dy)
			coverage := reliefClamp((3.15-distance)*scale + .5)
			inside := reliefClamp((2.4-distance)*scale + .5)
			bitmap.SetRGBA(x, y, color.RGBA{
				R: uint8(float64(ink.R)*(coverage-inside) + float64(paper.R)*inside),
				G: uint8(float64(ink.G)*(coverage-inside) + float64(paper.G)*inside),
				B: uint8(float64(ink.B)*(coverage-inside) + float64(paper.B)*inside),
				A: uint8(255 * coverage),
			})
		}
	}
	// Bounds of the tiles in the original 256 px artwork, including their bevels.
	origins := [3]int{68, 109, 150}
	const tile, gap = 2.75, 1.375
	const start = (16 - (3*tile + 2*gap)) / 2
	const samples = 8
	// Sample fractional positions symmetrically around the badge center.
	// Fractional gaps keep the center tile symmetric at every tray size.
	tileSample := func(position float64) (int, bool) {
		offset := position - start
		index := int(math.Floor(offset / (tile + gap)))
		local := offset - float64(index)*(tile+gap)
		if index < 0 || index >= len(origins) || local >= tile {
			return 0, false
		}
		return origins[index] + int(local*36/tile), true
	}
	for y := int(start * scale); y < int(math.Ceil((16-start)*scale)); y++ {
		for x := int(start * scale); x < int(math.Ceil((16-start)*scale)); x++ {
			var r, g, b, count uint32
			for dy := 0; dy < samples; dy++ {
				sy, ok := tileSample((float64(y) + (float64(dy)+.5)/samples) / scale)
				if !ok {
					continue
				}
				for dx := 0; dx < samples; dx++ {
					sx, ok := tileSample((float64(x) + (float64(dx)+.5)/samples) / scale)
					if ok {
						pr, pg, pb, _ := original.At(sx, sy).RGBA()
						r, g, b, count = r+pr, g+pg, b+pb, count+1
					}
				}
			}
			if count > 0 {
				base := bitmap.RGBAAt(x, y)
				uncovered := samples*samples - count
				blend := func(value uint32, background uint8) uint8 {
					return uint8((value + uint32(background)*257*uncovered) / (samples * samples) >> 8)
				}
				bitmap.SetRGBA(x, y, color.RGBA{R: blend(r, base.R), G: blend(g, base.G), B: blend(b, base.B), A: uint8((255*count + uint32(base.A)*uncovered) / (samples * samples))})
			}
		}
	}
	return bitmap
}
