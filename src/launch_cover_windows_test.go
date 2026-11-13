package main

import (
	"image/png"
	"math"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestNativeLaunchWaveContinuesBetweenSweeps(t *testing.T) {
	for _, warm := range []bool{false, true} {
		for _, size := range [][2]int{{720, 550}, {1120, 740}, {1920, 1080}} {
			scene := newNativeReliefScene(size[0], size[1], warm)
			for at := scene.period; at < 3*scene.period; at += 15 {
				var highest float64
				for _, tile := range scene.tiles {
					lift, _ := scene.wave(tile, at, -1)
					highest = math.Max(highest, lift)
				}
				if highest < 1 {
					t.Fatalf("wave stalls at %.0fms (warm=%t, window=%v)", at, warm, size)
				}
			}
			at := 1.25 * scene.period
			for _, tile := range scene.finish(at).tiles {
				lift, opacity := scene.wave(tile, at, -1)
				exitLift, exitOpacity := scene.wave(tile, at, tile.exitSweep)
				if lift != exitLift || opacity != exitOpacity {
					t.Fatal("readiness changed a tile's position or opacity")
				}
			}
		}
	}
}

func TestNativeLaunchFadeStartsAtBottomLeft(t *testing.T) {
	for _, warm := range []bool{false, true} {
		for _, size := range [][2]int{{720, 550}, {1120, 740}, {1920, 1080}} {
			scene := newNativeReliefScene(size[0], size[1], warm)
			for _, phase := range []float64{0, .35, .8, 1.25, 2.5} {
				exit := scene.finish(phase * scene.period)
				first := exit.tiles[0]
				for _, tile := range exit.tiles {
					if tile.exit < first.exit {
						first = tile
					}
				}
				p := scene.project(first.source.x, first.source.y)
				ready := phase * scene.period
				if first.exit != ready || exit.end-ready > 1150 {
					t.Fatalf("reveal waits for the wave: starts %.0fms and ends %.0fms after readiness", first.exit-ready, exit.end-ready)
				}
				if p.x >= float64(size[0])/2 || p.y <= float64(size[1])/2 {
					t.Fatalf("fade starts outside lower-left quadrant at %v (warm=%t, window=%v, phase=%.2f)", p, warm, size, phase)
				}
				for _, tile := range exit.tiles {
					q := scene.project(tile.source.x, tile.source.y)
					if q.x > p.x && q.y < p.y && tile.exit <= first.exit {
						t.Fatal("a tile to the upper right faded at or before the leading tile")
					}
				}
			}
		}
	}
}

func TestNativeLaunchRenderer(t *testing.T) {
	for _, warm := range []bool{false, true} {
		r, err := newNativeLaunchRenderer(1120, 740, warm)
		if err != nil {
			t.Fatal(err)
		}
		if r.render(0) != 255 {
			t.Fatal("initial artwork must cover the page")
		}
		r.finish(350)
		began := time.Now()
		for i := 0; i < 10; i++ {
			r.render(350 + float64(i)*50)
		}
		t.Logf("warm=%t native reveal average %.2fms/frame", warm, float64(time.Since(began))/float64(time.Millisecond)/10)
		for _, p := range r.exit.plans {
			for time := p.begin; time < r.exit.end; time += 17 {
				radius := p.radius(time)
				for _, other := range r.exit.tiles {
					if time <= other.exit+r.scene.fade*.5+.000001 {
						dx := math.Max(0, math.Abs(other.x-p.tile.source.x)-167)
						dy := math.Max(0, math.Abs(other.y-p.tile.source.y)-167)
						if radius > math.Max(dx, dy)+.001 {
							t.Fatal("background dissolves through a protected tile")
						}
					}
				}
			}
		}
		for _, p := range r.exit.plans {
			for i := 1; i < len(p.times); i++ {
				if p.radii[i] < p.radii[i-1]-.001 {
					t.Fatal("diffusion contour moved backwards")
				}
			}
		}
		if output := os.Getenv("JOURNAL_NATIVE_RENDER_OUTPUT"); output != "" {
			name := "cold"
			if warm {
				name = "warm"
			}
			for _, sample := range []struct {
				name string
				time float64
			}{{"start", 0}, {"middle", 900}} {
				if sample.time == 0 {
					r.exit = nil
					r.render(0)
					r.finish(350)
				} else {
					r.render(sample.time)
				}
				f, err := os.Create(filepath.Join(output, name+"-"+sample.name+".png"))
				if err != nil {
					t.Fatal(err)
				}
				err = png.Encode(f, r.frame)
				f.Close()
				if err != nil {
					t.Fatal(err)
				}
			}
		}
		if maximum := r.render(r.exit.end + 10); maximum > 1 {
			t.Fatalf("native cover fails to become fully clear: alpha=%d", maximum)
		}
	}
}

func TestNativeLaunchResize(t *testing.T) {
	r, err := newNativeLaunchRenderer(720, 550, true)
	if err != nil {
		t.Fatal(err)
	}
	for _, size := range [][2]int{{720, 550}, {1920, 1080}, {1120, 740}} {
		r.resize(size[0], size[1])
		r.exit = nil
		r.finish(350)
		began := time.Now()
		for i := 0; i < 10; i++ {
			r.render(350 + float64(i)*50)
		}
		t.Logf("%dx%d reveal average %.2fms/frame", size[0], size[1], float64(time.Since(began))/float64(time.Millisecond)/10)
		if r.render(r.exit.end+10) > 1 {
			t.Fatal("resized native cover did not finish")
		}
	}
}

func TestNativeLaunchThemeSurfaces(t *testing.T) {
	previous := nativeLaunchAppearance
	defer func() { nativeLaunchAppearance = previous }()
	for _, dark := range []bool{false, true} {
		nativeLaunchAppearance = launchTheme{Accent: "slate", Dark: dark}
		renderer, err := newNativeLaunchRenderer(320, 220, false)
		if err != nil {
			t.Fatal(err)
		}
		if dark && renderer.background[0] > 55 {
			t.Fatal("bright startup in dark mode")
		}
		if i := len(renderer.background) - 4; renderer.background[i+2] <= renderer.background[i] {
			t.Fatal("blue startup has no blue tint")
		}
		renderer.render(200)
	}
}
