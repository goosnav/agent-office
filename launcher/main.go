// Agent Office opens the packaged runner and browser. It does not own the
// lifetime of a healthy runner. File > Quit runner stops it from the app.
package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const port = "43851"
const host = "127.0.0.1:" + port
const startupTimeout = 12 * time.Second

var client = &http.Client{
	Transport:     &http.Transport{Proxy: nil, DisableKeepAlives: true},
	Timeout:       2 * time.Second,
	CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
}

type identity struct {
	Product   string
	Protocol  int
	Challenge string
	Salt      string
	Runner    string
}

func request(ctx context.Context, method, endpoint, proof string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, endpoint, nil)
	if err != nil {
		return nil, err
	}
	if proof != "" {
		req.Header.Set("Authorization", "Bearer "+proof)
	}
	return client.Do(req)
}

func authenticate(ctx context.Context, base, key string) (identity, string, error) {
	nonce := randomToken()
	ready, err := request(ctx, "GET", base+"/api/ready?nonce="+nonce, "")
	if err != nil {
		return identity{}, "", err
	}
	defer ready.Body.Close()
	var info identity
	if ready.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(ready.Body, 4096)).Decode(&info) != nil ||
		info.Product != "agent-office" || info.Protocol != 2 || len(info.Salt) != 64 ||
		!hmac.Equal([]byte(info.Challenge), []byte(proofFor(key, "ready:"+nonce+":"+info.Salt+":"+info.Runner))) {
		return identity{}, "", errors.New("another program owns the local port. Close the conflicting program or contact support. No credentials were sent")
	}

	return info, nonce, nil
}

func proofFor(key, message string) string {
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte(message))
	return hex.EncodeToString(mac.Sum(nil))
}

func openTicket(base string, p payload, key string, deadline time.Time) (string, error) {
	ticket, err := issueTicket(base, p, key, deadline)
	if ticket == "" {
		return "", err
	}
	return base + "/#ticket=" + url.QueryEscape(ticket), err
}

func issueTicket(base string, p payload, key string, deadline time.Time) (string, error) {
	// The runner can bind before it finishes opening the company stores.
	// Retry only the unauthenticated GET on transport timeout. Socket polling,
	// the index check and the single ticket request share the original deadline.
	ctx, cancel := context.WithDeadline(context.Background(), deadline)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return "", err
	}
	info, nonce, err := authenticate(ctx, base, key)
	for retry := 0; err != nil && retry < 3 && ctx.Err() == nil; retry++ {
		var timeout net.Error
		if !errors.As(err, &timeout) || !timeout.Timeout() {
			break
		}
		info, nonce, err = authenticate(ctx, base, key)
	}
	if err != nil {
		return "", err
	}
	entry, err := request(ctx, "GET", base+"/", "")
	if err != nil {
		return "", err
	}
	defer entry.Body.Close()
	actual := sha256.New()
	if _, err := io.Copy(actual, io.LimitReader(entry.Body, 4<<20)); err != nil {
		return "", err
	}
	if entry.StatusCode != http.StatusOK || !strings.HasPrefix(entry.Header.Get("Content-Type"), "text/html") ||
		entry.Header.Get("Cache-Control") != "no-store" || entry.Header.Get("X-Content-Type-Options") != "nosniff" ||
		!strings.Contains(entry.Header.Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		return "", errors.New("the runner is active but the app is unavailable. Check the installation folder")
	}
	// Authenticate each launch with a one-time challenge. Only the expiring
	// ticket appears in a URL. Never pass the permanent key to an opener.
	res, err := request(ctx, "POST", base+"/api/launch?nonce="+nonce+"&salt="+url.QueryEscape(info.Salt), proofFor(key, "launch:"+nonce+":"+info.Salt))
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	var grant struct{ Ticket string }
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&grant) != nil || grant.Ticket == "" {
		return "", errors.New("could not open a local session. Try reopening Agent Office")
	}
	if info.Runner != p.runnerHash || hex.EncodeToString(actual.Sum(nil)) != p.indexHash {
		return grant.Ticket, errors.New("a different version is running. Open that version and choose File > Quit runner before updating")
	}
	return grant.Ticket, nil
}

func allowRunnerVariable(name string) bool {
	upper := strings.ToUpper(name)
	switch upper {
	case "AO_SMTP_COMPANY", "AO_SMTP_HOST", "AO_SMTP_PORT", "AO_SMTP_USER", "AO_SMTP_PASS", "AO_SMTP_FROM":
		return name == upper || runtime.GOOS == "windows"
	}
	return !strings.HasPrefix(upper, "AO_") && !strings.HasPrefix(upper, "NODE_")
}

func launchEngine(p payload, key, port string) (*exec.Cmd, error) {
	engine, err := prepareRuntime(p.root, p.home)
	if err != nil {
		return nil, fmt.Errorf("could not prepare the bundled runtime. Check available disk space and extract a fresh copy. %w", err)
	}
	logName := filepath.Join(p.home, "runner.log")
	log, err := os.OpenFile(logName, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		return nil, err
	}
	defer log.Close()
	c := exec.Command(engine, p.runner)
	c.Dir = p.root
	c.Stdout, c.Stderr = log, log
	detach(c)
	for _, pair := range os.Environ() {
		name, _, _ := strings.Cut(pair, "=")
		if allowRunnerVariable(name) {
			c.Env = append(c.Env, pair)
		}
	}
	c.Env = append(c.Env, "AO_PORT="+port, "AO_HOME="+p.home, "AO_WEB="+p.web, "AO_LAUNCH_KEY="+key)
	return c, c.Start()
}

func start(p payload, port string) (string, error) {
	host := "127.0.0.1:" + port
	lock, err := ownedLock(filepath.Join(p.home, "startup.lock"), 180)
	if err != nil {
		return "", fmt.Errorf("could not acquire startup lock. Retry when the other launch finishes. %w", err)
	}
	defer lock.Close()
	key, err := ownerKey(p.home)
	if err != nil {
		return "", err
	}
	base := "http://" + host
	// Never send the launch proof to an unrelated listener, adopt its PID or
	// terminate it. The runner itself must exclusively bind before dispatch.
	if conn, err := net.DialTimeout("tcp", host, time.Second); err == nil {
		conn.Close()
		return openTicket(base, p, key, time.Now().Add(startupTimeout))
	}
	c, err := launchEngine(p, key, port)
	if err != nil {
		return "", err
	}
	quit := make(chan error, 1)
	go func() { quit <- c.Wait() }()
	deadline := time.Now().Add(startupTimeout)
	dialer := net.Dialer{Timeout: 200 * time.Millisecond, Deadline: deadline}
	for time.Now().Before(deadline) {
		select {
		case <-quit:
			return "", fmt.Errorf("runner stopped during startup. Review %s", filepath.Join(p.home, "runner.log"))
		case <-time.After(min(100*time.Millisecond, time.Until(deadline))):
		}
		if conn, err := dialer.Dial("tcp", host); err == nil {
			conn.Close()
			address, err := openTicket(base, p, key, deadline)
			if err != nil {
				_ = c.Process.Kill()
				<-quit
				return "", err
			}
			return address, nil
		}
	}
	_ = c.Process.Kill()
	<-quit
	return "", fmt.Errorf("runner startup timed out. Review %s", filepath.Join(p.home, "runner.log"))
}

func installation(exe, home string) (payload, error) {
	root := filepath.Dir(exe)
	if runtime.GOOS == "darwin" {
		// A downloaded .app can be relocated by macOS. Packaged copies
		// contain their own resources. Source checkouts share dist/.
		resources := filepath.Clean(filepath.Join(root, "..", "Resources"))
		if _, err := os.Stat(resources); err == nil {
			root = resources
		} else {
			root = filepath.Clean(filepath.Join(root, "..", "..", ".."))
		}
	}
	return inspect(root, home)
}

func launch() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	home, err := userHome()
	if err != nil {
		return "", err
	}
	p, err := installation(exe, home)
	if err != nil {
		return "", err
	}
	address, err := start(p, port)
	if err == nil {
		// The tray process takes an advisory lock. A second launch simply
		// reattaches a missing tray or opens a new browser session.
		tray := exec.Command(exe, "--tray")
		detach(tray)
		if tray.Start() == nil {
			_ = tray.Process.Release()
		}
	}
	return address, err
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--tray" {
		watch()
		return
	}
	if len(os.Args) > 1 && !(runtime.GOOS == "darwin" && strings.HasPrefix(os.Args[1], "-psn_")) {
		attachTerminal()
		if err := cli(os.Args[1:], os.Stdin, os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, "Agent Office:", err)
			os.Exit(1)
		}
		return
	}
	for {
		address, err := launch()
		if err == nil {
			if err = openBrowser(address); err == nil {
				return
			}
			err = errors.New("the runner is ready. Set a default browser and retry, or open the private link below")
		}
		message := fmt.Sprintf("Agent Office could not open on port %s.\n\n%s", port, err)
		fmt.Fprintln(os.Stderr, message)
		if address != "" {
			message += "\n\nTemporary link for this computer only\n" + address
		}
		if !retry(message) {
			os.Exit(1)
		}
	}
}
