package main

import (
	"errors"
	"os"
	"os/exec"
	"syscall"
	"time"
	"unsafe"
)

func ownedLock(name string, tries int) (*os.File, error) {
	path, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return nil, err
	}
	for i := 0; i < tries; i++ {
		h, e := syscall.CreateFile(path, syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL, 0)
		if e == nil {
			return os.NewFile(uintptr(h), name), nil
		}
		err = e
		const sharingViolation = syscall.Errno(32)
		if !errors.Is(err, sharingViolation) {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	return nil, err
}

func detach(c *exec.Cmd) {
	const detachedProcess = 0x00000008
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: detachedProcess | syscall.CREATE_NEW_PROCESS_GROUP}
}

func wide(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func openBrowser(address string) error {
	open := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW")
	result, _, _ := open.Call(0, uintptr(unsafe.Pointer(wide("open"))), uintptr(unsafe.Pointer(wide(address))), 0, 0, 1)
	if result <= 32 {
		return errors.New("check the default browser in Windows settings")
	}
	return nil
}

func retry(message string) bool {
	dialog := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
	const retryCancelWarning = 0x35
	result, _, _ := dialog.Call(0, uintptr(unsafe.Pointer(wide(message))), uintptr(unsafe.Pointer(wide("Agent Office"))), retryCancelWarning)
	return result == 4
}
