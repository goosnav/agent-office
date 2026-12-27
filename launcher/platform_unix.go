//go:build darwin || linux

package main

import (
	"errors"
	"os"
	"os/exec"
	"runtime"
	"syscall"
	"time"
)

func ownedLock(name string, tries int) (*os.File, error) {
	f, err := os.OpenFile(name, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	for i := 0; i < tries; i++ {
		err = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			return f, nil
		}
		if !errors.Is(err, syscall.EWOULDBLOCK) {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	f.Close()
	return nil, err
}

func detach(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{Setsid: true} }

func openBrowser(address string) error {
	program := "xdg-open"
	if runtime.GOOS == "darwin" {
		program = "/usr/bin/open"
	}
	// A few desktop handlers stay open as long as the browser itself.
	c := exec.Command(program, address)
	detach(c)
	if err := c.Start(); err != nil {
		return err
	}
	finished := make(chan error, 1)
	go func() { finished <- c.Wait() }()
	select {
	case err := <-finished:
		return err
	case <-time.After(4 * time.Second):
		return nil
	}
}

func retry(message string) bool {
	if runtime.GOOS == "darwin" {
		script := `on run argv
display dialog (item 1 of argv) with title "Agent Office" buttons {"Close", "Retry"} default button "Retry" cancel button "Close" with icon caution
end run`
		return exec.Command("/usr/bin/osascript", "-e", script, "--", message).Run() == nil
	}
	if _, err := exec.LookPath("zenity"); err == nil {
		return exec.Command("zenity", "--question", "--title=Agent Office", "--width=430", "--no-markup", "--ok-label=Retry", "--cancel-label=Close", "--text="+message).Run() == nil
	}
	return exec.Command("xmessage", "-center", "-title", "Agent Office", "-buttons", "Retry:0,Close:1", message).Run() == nil
}

func attachTerminal() {}
