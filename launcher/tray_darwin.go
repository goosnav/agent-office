package main

import (
	"runtime"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
)

// AppKit owns the process main thread. Keep network and file I/O off it.
func init() { runtime.LockOSThread() }

func trayUI(key string) {
	if _, err := purego.Dlopen("/System/Library/Frameworks/Cocoa.framework/Cocoa", purego.RTLD_GLOBAL|purego.RTLD_LAZY); err != nil {
		return
	}
	sel := objc.RegisterName
	class := func(name string) objc.ID { return objc.ID(objc.GetClass(name)) }
	str := func(value string) objc.ID { return class("NSString").Send(sel("stringWithUTF8String:"), value) }
	pool := class("NSAutoreleasePool").Send(sel("new"))
	defer pool.Send(sel("drain"))
	app := class("NSApplication").Send(sel("sharedApplication"))
	app.Send(sel("setActivationPolicy:"), 1)
	bar := class("NSStatusBar").Send(sel("systemStatusBar"))
	item := bar.Send(sel("statusItemWithLength:"), -1.0)
	item.Send(sel("button")).Send(sel("setTitle:"), str("AO"))
	menu := class("NSMenu").Send(sel("new"))
	menu.Send(sel("setAutoenablesItems:"), false)
	add := func(title string, cmd objc.SEL) objc.ID {
		return menu.Send(sel("addItemWithTitle:action:keyEquivalent:"), str(title), cmd, str(""))
	}
	status := add("Agent Office", 0)
	status.Send(sel("setEnabled:"), false)

	labels := make(chan string, 1)
	methods := []objc.MethodDef{
		{Cmd: sel("updateOffice:"), Fn: func(_ objc.ID, _ objc.SEL, _ objc.ID) {
			status.Send(sel("setTitle:"), str(<-labels))
		}},
		{Cmd: sel("applicationShouldHandleReopen:hasVisibleWindows:"), Fn: func(_ objc.ID, _ objc.SEL, _ objc.ID, _ bool) bool {
			go act(key, "open")
			return true
		}},
	}
	for _, action := range []string{"open", "stop", "quit"} {
		methods = append(methods, objc.MethodDef{Cmd: sel(action + "Office:"), Fn: func(_ objc.ID, _ objc.SEL, _ objc.ID) {
			go act(key, action)
		}})
	}
	delegateClass, err := objc.RegisterClass("AgentOfficeMenu", objc.GetClass("NSObject"), nil, nil, methods)
	if err != nil {
		return
	}
	delegate := objc.ID(delegateClass).Send(sel("new"))
	app.Send(sel("setDelegate:"), delegate)
	add("Open Agent Office", sel("openOffice:")).Send(sel("setTarget:"), delegate)
	add("Stop all", sel("stopOffice:")).Send(sel("setTarget:"), delegate)
	add("Quit runner", sel("quitOffice:")).Send(sel("setTarget:"), delegate)
	item.Send(sel("setMenu:"), menu)
	onMain := sel("performSelectorOnMainThread:withObject:waitUntilDone:")
	go observe(key, func(label string) {
		labels <- label
		delegate.Send(onMain, sel("updateOffice:"), objc.ID(0), true)
	}, func() {
		app.Send(onMain, sel("terminate:"), objc.ID(0), false)
	})
	app.Send(sel("run"))
}
