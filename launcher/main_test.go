package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestOwnerKey(t *testing.T) {
	home := t.TempDir()
	a, err := ownerKey(home)
	if err != nil || len(a) != 64 {
		t.Fatal(err)
	}
	b, err := ownerKey(home)
	if err != nil || a != b {
		t.Fatal("key changed")
	}
	path := filepath.Join(home, "launcher.key")
	os.WriteFile(path, []byte("broken"), 0600)
	if _, err := ownerKey(home); err == nil {
		t.Fatal("damaged identity overwritten")
	}
}

func TestNoDisclosureOnCollision(t *testing.T) {
	var requests atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.Header.Get("Authorization") != "" || r.Method != "GET" || r.URL.Path != "/api/ready" {
			t.Error("contacted untrusted service beyond identity check")
		}
		fmt.Fprint(w, `{"product":"agent-office","protocol":1,"challenge":"unrelated"}`)
	}))
	defer s.Close()
	key := randomToken()
	if _, err := openTicket(s.URL, payload{}, key); err == nil {
		t.Fatal("accepted unrelated service")
	}
	if _, err := control(s.URL, key, "quit"); err == nil {
		t.Fatal("accepted control for unrelated listener")
	}
	if requests.Load() != 2 {
		t.Fatal(requests.Load())
	}
}

func TestTicketAndTray(t *testing.T) {
	key := randomToken()
	const index = "<html>Agent Office</html>"
	p := payload{indexHash: fmt.Sprintf("%x", sha256.Sum256([]byte(index))), runnerHash: "current"}
	var stop, quit atomic.Int32
	nonces := make(map[string]string)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		nonce := r.URL.Query().Get("nonce")
		switch r.URL.Path {
		case "/api/ready":
			if len(nonce) != 64 || nonces[nonce] != "" {
				t.Error("reused nonce")
			}
			salt := randomToken()
			nonces[nonce] = salt
			mac := hmac.New(sha256.New, []byte(key))
			fmt.Fprintf(mac, "ready:%s:%s:current", nonce, salt)
			fmt.Fprintf(w, `{"product":"agent-office","protocol":2,"runner":"current","salt":"%s","challenge":"%x"}`, salt, mac.Sum(nil))
		case "/":
			w.Header().Set("Content-Type", "text/html; charset=UTF-8")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'")
			fmt.Fprint(w, index)
		case "/api/launch", "/api/control":
			salt := r.URL.Query().Get("salt")
			if r.Method != "POST" || salt == "" || nonces[nonce] != salt {
				t.Error("missing challenge")
			}
			nonces[nonce] = ""
			action := r.URL.Query().Get("action")
			purpose := "launch"
			if r.URL.Path == "/api/control" {
				purpose = "control:" + action
			}
			mac := hmac.New(sha256.New, []byte(key))
			fmt.Fprintf(mac, "%s:%s:%s", purpose, nonce, salt)
			if r.Header.Get("Authorization") != fmt.Sprintf("Bearer %x", mac.Sum(nil)) {
				t.Error("incorrect proof")
			}
			switch action {
			case "status":
				fmt.Fprint(w, `{"active":3}`)
			case "stop":
				stop.Add(1)
			case "quit":
				quit.Add(1)
			default:
				fmt.Fprint(w, `{"ticket":"short-term"}`)
			}
		default:
			t.Error("unexpected endpoint")
		}
	}))
	defer s.Close()
	address, err := openTicket(s.URL, p, key)
	if err != nil || address != s.URL+"/#ticket=short-term" {
		t.Fatal("launch failed", err)
	}
	p.runnerHash = "other"
	if _, err := openTicket(s.URL, p, key); err == nil || !strings.Contains(err.Error(), "different version") {
		t.Fatal("stale version unreported")
	}
	if active, err := control(s.URL, key, "status"); err != nil || active != 3 {
		t.Fatal("missing status", err)
	}
	for _, action := range []string{"stop", "quit"} {
		if _, err := control(s.URL, key, action); err != nil {
			t.Fatal(err)
		}
	}
	if stop.Load() != 1 || quit.Load() != 1 {
		t.Fatal("unexpected stop or quit count")
	}
}

func TestOwnedLockHandlesStaleFile(t *testing.T) {
	name := filepath.Join(t.TempDir(), "launcher.lock")
	os.WriteFile(name, []byte("stale"), 0600)
	first, err := ownedLock(name, 1)
	if err != nil {
		t.Fatal(err)
	}
	if second, err := ownedLock(name, 1); err == nil {
		second.Close()
		t.Fatal("concurrent startup")
	}
	first.Close()
	recovered, err := ownedLock(name, 1)
	if err != nil {
		t.Fatal("lock not released", err)
	}
	recovered.Close()
}

func TestExtractedEngine(t *testing.T) {
	home := t.TempDir()
	first, err := prepareRuntime("..", home)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(first, []byte("damaged"), 0700); err != nil {
		t.Fatal(err)
	}
	again, err := prepareRuntime("..", home)
	if err != nil || again != first {
		t.Fatal("did not recover corrupt cache", err)
	}
	if value, err := digest(first); value != expectedRuntime[platform()] || err != nil {
		t.Fatal("runtime changed")
	}
}
