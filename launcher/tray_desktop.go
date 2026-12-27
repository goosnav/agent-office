//go:build linux || windows

package main

import (
	_ "embed"
	"runtime"

	"fyne.io/systray"
	"github.com/godbus/dbus/v5"
)

//go:embed tray.png
var linuxIcon []byte

//go:embed tray.ico
var windowsIcon []byte

func trayUI(key string) {
	if runtime.GOOS == "linux" {
		if _, err := dbus.SessionBus(); err != nil {
			return
		}
	}
	systray.Run(func() {
		if runtime.GOOS == "windows" {
			systray.SetIcon(windowsIcon)
		} else {
			systray.SetIcon(linuxIcon)
		}
		systray.SetTitle("Agent Office")
		systray.SetTooltip("Agent Office")
		status := systray.AddMenuItem("Checking runner…", "")
		status.Disable()
		open := systray.AddMenuItem("Open Agent Office", "")
		stop := systray.AddMenuItem("Stop all", "Pause all companies")
		quit := systray.AddMenuItem("Quit runner", "Stop scheduled work and exit")
		go observe(key, status.SetTitle, systray.Quit)
		go func() {
			for {
				select {
				case <-open.ClickedCh:
					go act(key, "open")
				case <-stop.ClickedCh:
					go act(key, "stop")
				case <-quit.ClickedCh:
					go act(key, "quit")
				}
			}
		}()
	}, func() {})
}
