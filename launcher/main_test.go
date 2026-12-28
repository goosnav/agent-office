package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func TestRunnerEnvironment(t *testing.T) {
	for _, name := range []string{"AO_SMTP_COMPANY", "AO_SMTP_HOST", "AO_SMTP_PORT", "AO_SMTP_USER", "AO_SMTP_PASS", "AO_SMTP_FROM", "PATH", "OPENAI_API_KEY"} {
		if !allowRunnerVariable(name) {
			t.Errorf("blocked expected setting %s", name)
		}
	}
	for _, name := range []string{"AO_SMTP_URL", "AO_SMTP_INSECURE", "AO_SMTP_PASSPHRASE", "AO_PORT", "AO_HOME", "AO_WEB", "AO_LAUNCH_KEY", "NODE_OPTIONS", "node_extra_ca_certs", "ao_debug"} {
		if allowRunnerVariable(name) {
			t.Errorf("accepted unexpected setting %s", name)
		}
	}
}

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
	if _, err := openTicket(s.URL, payload{}, key, time.Now().Add(startupTimeout)); err == nil {
		t.Fatal("accepted unrelated service")
	}
	if _, err := control(s.URL, key, "quit"); err == nil {
		t.Fatal("accepted control for unrelated listener")
	}
	if requests.Load() != 2 {
		t.Fatal(requests.Load())
	}
}

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestBusyRunner(t *testing.T) {
	const index = "<html>Agent Office</html>"
	p := payload{indexHash: fmt.Sprintf("%x", sha256.Sum256([]byte(index))), runnerHash: "current"}
	for _, tc := range []struct {
		name          string
		elapsed       time.Duration
		slow          int
		stall         string
		probes, posts int
		success       bool
	}{
		{"busy then available", 0, 2, "", 3, 1, true},
		{"unresponsive", 0, 99, "", 4, 0, false},
		{"cold startup after migration", 7 * time.Second, 2, "", 3, 1, true},
		{"cold startup deadline", 9500 * time.Millisecond, 99, "", 2, 0, false},
		{"expired before probe", 12 * time.Second, 0, "", 0, 0, false},
		{"slow index", 9 * time.Second, 1, "/", 2, 0, false},
		{"ambiguous ticket", 5 * time.Second, 3, "/api/launch", 4, 1, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				key := randomToken()
				seen := map[string]bool{}
				posts := 0
				old := client.Transport
				defer func() { client.Transport = old }()
				client.Transport = transportFunc(func(r *http.Request) (*http.Response, error) {
					path := r.URL.Path
					nonce := r.URL.Query().Get("nonce")
					header := http.Header{}
					var body string
					switch path {
					case "/api/ready":
						if r.Method != "GET" || r.Header.Get("Authorization") != "" || len(nonce) != 64 || seen[nonce] {
							t.Fatal("invalid probe or repeated challenge")
						}
						seen[nonce] = true
						salt := randomToken()
						proof := proofFor(key, "ready:"+nonce+":"+salt+":current")
						body = fmt.Sprintf(`{"product":"agent-office","protocol":2,"runner":"current","salt":"%s","challenge":"%s"}`, salt, proof)
					case "/":
						header.Set("Content-Type", "text/html")
						header.Set("Cache-Control", "no-store")
						header.Set("X-Content-Type-Options", "nosniff")
						header.Set("Content-Security-Policy", "frame-ancestors 'none'")
						body = index
					case "/api/launch":
						posts++
						body = `{"ticket":"once"}`
					default:
						t.Fatal("unexpected endpoint")
					}
					if path == tc.stall || (path == "/api/ready" && len(seen) <= tc.slow) {
						<-r.Context().Done()
						return nil, r.Context().Err()
					}
					return &http.Response{StatusCode: 200, Header: header, Body: io.NopCloser(strings.NewReader(body))}, nil
				})
				start := time.Now()
				time.Sleep(tc.elapsed)
				address, err := openTicket("http://runner.test", p, key, start.Add(startupTimeout))
				if tc.success != (err == nil) || tc.success != (address == "http://runner.test/#ticket=once") ||
					len(seen) != tc.probes || posts != tc.posts || time.Since(start) > 12*time.Second {
					t.Fatalf("probes=%d grants=%d elapsed=%v error=%v", len(seen), posts, time.Since(start), err)
				}
			})
		})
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
	address, err := openTicket(s.URL, p, key, time.Now().Add(startupTimeout))
	if err != nil || address != s.URL+"/#ticket=short-term" {
		t.Fatal("launch failed", err)
	}
	p.runnerHash = "other"
	if _, err := openTicket(s.URL, p, key, time.Now().Add(startupTimeout)); err == nil || !strings.Contains(err.Error(), "different version") {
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
