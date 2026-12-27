package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

func control(base, key, action string) (int, error) {
	if action != "status" && action != "stop" && action != "quit" {
		return 0, errors.New("invalid tray action")
	}
	ctx := context.Background()
	info, nonce, err := authenticate(ctx, base, key)
	if err != nil {
		return 0, err
	}
	proof := proofFor(key, "control:"+action+":"+nonce+":"+info.Salt)
	res, err := request(ctx, "POST", base+"/api/control?nonce="+nonce+"&salt="+url.QueryEscape(info.Salt)+"&action="+action, proof)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return 0, errors.New("runner did not acknowledge the request")
	}
	if action != "status" {
		return 0, nil
	}
	var status struct{ Active *int }
	if json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&status) != nil || status.Active == nil {
		return 0, errors.New("runner status unavailable")
	}
	return *status.Active, nil
}

func watch() {
	home, err := userHome()
	if err != nil {
		return
	}
	lock, err := ownedLock(filepath.Join(home, "tray.lock"), 1)
	if err != nil {
		return
	}
	defer lock.Close()
	key, err := os.ReadFile(filepath.Join(home, "launcher.key"))
	if err != nil || len(key) != 64 {
		return
	}
	trayUI(string(key))
}

func observe(key string, update func(string), quit func()) {
	missed, previous := 0, ""
	for {
		active, err := control("http://"+host, key, "status")
		label := fmt.Sprintf("%d active companies", active)
		if active == 1 {
			label = "1 active company"
		}
		if err != nil {
			missed++
			label = "Runner disconnected"
			if missed >= 2 {
				quit()
				return
			}
		} else {
			missed = 0
		}
		if label != previous {
			update(label)
			previous = label
		}
		time.Sleep(3 * time.Second)
	}
}

func act(key, action string) {
	for {
		var err error
		if action == "open" {
			var exe string
			exe, err = os.Executable()
			if err == nil {
				c := exec.Command(exe)
				detach(c)
				err = c.Start()
				if err == nil {
					_ = c.Process.Release()
				}
			}
		} else {
			_, err = control("http://"+host, key, action)
		}
		if err == nil || !retry("Agent Office could not confirm this action.\n\n"+err.Error()) {
			return
		}
	}
}
