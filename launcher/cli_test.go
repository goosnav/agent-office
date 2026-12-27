package main

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestCLIHelpAndInvalidOptions(t *testing.T) {
	var out strings.Builder
	if err := cli([]string{"--help"}, nil, &out); err != nil || !strings.Contains(out.String(), "--command") || !strings.Contains(out.String(), "--push-review") {
		t.Fatal("missing CLI usage", err)
	}
	for _, args := range [][]string{{"--command", "secret"}, {"--push-review", "secret"}, {"secret"}, {"--stop", "--quit"}} {
		if err := cli(args, nil, &out); err == nil || strings.Contains(err.Error(), "secret") {
			t.Fatal("accepted or echoed arguments")
		}
	}
	original := client.Transport
	defer func() { client.Transport = original }()
	client.Transport = transportFunc(func(r *http.Request) (*http.Response, error) {
		t.Fatal("invalid input reached the runner")
		return nil, nil
	})
	for _, body := range []string{"", "[]", "null", "{} {}", "\xff"} {
		if err := cliAPI("http://127.0.0.1:0", "", payload{}, "--command", strings.NewReader(body), io.Discard); err == nil || !strings.Contains(err.Error(), "JSON command envelope") {
			t.Fatal("invalid input reached API", err)
		}
	}
	oversize := reviewApproval + strings.Repeat(" ", 4097-len(reviewApproval))
	for _, body := range []string{"", "[]", "null", "{} {}", "\xff", oversize, strings.Replace(reviewApproval, "W-1", "W-0", 1)} {
		if err := cliAPI("http://runner.test", "", payload{}, "--push-review", strings.NewReader(body), io.Discard); err == nil || !strings.Contains(err.Error(), "JSON review approval") {
			t.Fatal("invalid approval accepted", err)
		}
	}
}

// Launch the tracked runner on a disposable port. No browser, desktop data,
// real models, live provider calls or global launcher lock are involved.
func TestHeadlessRunner(t *testing.T) {
	root, home := t.TempDir(), filepath.Join(t.TempDir(), "temporary home")
	exe := filepath.Join(root, "Agent Office")
	if runtime.GOOS == "darwin" {
		exe = filepath.Join(root, "Agent Office.app", "Contents", "MacOS", "AgentOffice")
	}
	runner, err := os.ReadFile("../build/runner.cjs")
	if err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string][]byte{"build/runner.cjs": runner, "dist/index.html": []byte("<html>CLI fixture</html>")} {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, body, 0600); err != nil {
			t.Fatal(err)
		}
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := strconv.Itoa(listener.Addr().(*net.TCPAddr).Port)
	listener.Close()
	run := func(action, body string) string {
		t.Helper()
		var out strings.Builder
		if err := runCLI(action, exe, home, port, strings.NewReader(body), &out); err != nil {
			t.Fatal(action, err)
		}
		return strings.TrimSpace(out.String())
	}
	expect := func(action, body, want string) {
		t.Helper()
		if got := run(action, body); got != want {
			t.Fatalf("unexpected %s result", action)
		}
	}
	expect("--status", "", `{"running":false,"active":0}`)
	if _, err := os.Stat(home); !os.IsNotExist(err) {
		t.Fatal("status created a profile")
	}
	if err := os.Mkdir(home, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := prepareRuntime("..", home); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if key, err := readKey(home); err == nil {
			_, _ = control("http://127.0.0.1:"+port, key, "quit")
		}
	}()
	for i := 0; i < 2; i++ {
		expect("--headless", "", filepath.Join(home, "companies"))
	}
	if _, err := os.Stat(filepath.Join(home, "tray.lock")); !os.IsNotExist(err) {
		t.Fatal("unexpected tray")
	}
	expect("--list", "", "[]")
	const envelope = `{"company":"00000000-0000-4000-8000-000000000001","request":"%s","expected":%d,"command":%s}`
	create := fmt.Sprintf(envelope, "start", 0, `{"type":"create","name":"Depot","owner":"Private Owner","positions":16,"zone":"UTC"}`)
	expect("--command", create, `{"replay":false,"revision":1}`)
	expect("--command", create, `{"replay":true,"revision":1}`)
	expect("--status", "", `{"running":true,"active":1}`)
	expect("--command", fmt.Sprintf(envelope, "bg", 1, `{"type":"background","value":true}`), `{"replay":false,"revision":2}`)
	var out strings.Builder
	if err := runCLI("--command", exe, home, port, strings.NewReader(strings.Replace(create, "start", "different", 1)), &out); err == nil || out.Len() != 0 || strings.Contains(err.Error(), "Private Owner") {
		t.Fatal("stale revision accepted or leaked")
	}
	expect("--stop", "", "All companies paused.")
	expect("--status", "", `{"running":true,"active":0}`)
	got := run("--list", "")
	if !strings.Contains(got, `"paused":true`) || !strings.Contains(got, `"revision":3`) || strings.Contains(got, "Private Owner") {
		t.Fatal("wrong list or excess disclosure")
	}
	expect("--command", fmt.Sprintf(envelope, "resume", 3, `{"type":"pause","value":false}`), `{"replay":false,"revision":4}`)
	expect("--quit", "", "Runner shutdown acknowledged.")
	deadline := time.Now().Add(3 * time.Second)
	for {
		out.Reset()
		if err := runCLI("--status", exe, home, port, nil, &out); err == nil && strings.Contains(out.String(), `"running":false`) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("runner did not shut down")
		}
		time.Sleep(25 * time.Millisecond)
	}
}

// In-memory ticket exchange. No listener, model, Git process or remote service.
func cliSession(t *testing.T, action, endpoint, input string, status int, reply string) (string, error) {
	t.Helper()
	const key = "private local key"
	keyTicket, keySession := randomToken(), randomToken()
	const base = "http://127.0.0.1:9999"
	p := payload{runnerHash: "test", indexHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"}
	original := client.Transport
	defer func() { client.Transport = original }()
	calls := 0
	client.Transport = transportFunc(func(r *http.Request) (*http.Response, error) {
		h := http.Header{}
		var body string
		switch r.URL.Path {
		case "/api/ready":
			salt := randomToken()
			proof := proofFor(key, "ready:"+r.URL.Query().Get("nonce")+":"+salt+":test")
			body = fmt.Sprintf(`{"product":"agent-office","protocol":2,"runner":"test","salt":"%s","challenge":"%s"}`, salt, proof)
		case "/":
			h.Set("Content-Type", "text/html")
			h.Set("Cache-Control", "no-store")
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("Content-Security-Policy", "frame-ancestors 'none'")
		case "/api/launch":
			body = fmt.Sprintf(`{"ticket":"%s"}`, keyTicket)
		case "/api/session", "/api/" + endpoint:
			if r.Method != "POST" || r.Header.Get("Origin") != base || r.Header.Get("Content-Type") != "application/json" {
				t.Fatal("wrong API request")
			}
			payload, _ := io.ReadAll(r.Body)
			if r.URL.Path == "/api/session" {
				if r.Header.Get("Authorization") != "" || string(payload) != `{"ticket":"`+keyTicket+`"}` {
					t.Fatal("invalid ticket exchange")
				}
				body = fmt.Sprintf(`{"session":"%s"}`, keySession)
			} else {
				calls++
				if r.Header.Get("Authorization") != "Bearer "+keySession || string(payload) != input {
					t.Fatal("missing session or changed body")
				}
				expected := 12 * time.Second
				if endpoint == "git-review" {
					expected = 90 * time.Second
				}
				deadline, ok := r.Context().Deadline()
				if remaining := time.Until(deadline); !ok || remaining < expected-time.Second || remaining > expected {
					t.Fatal("wrong API timeout")
				}
				if status == 0 {
					return nil, fmt.Errorf("secret network failure")
				}
				return &http.Response{StatusCode: status, Header: h, Body: io.NopCloser(strings.NewReader(reply))}, nil
			}
		default:
			t.Fatal("unknown request")
		}
		return &http.Response{StatusCode: 200, Header: h, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	var out strings.Builder
	err := cliAPI(base, key, p, action, strings.NewReader(input), &out)
	if calls != 1 {
		t.Fatal("expected exactly one submission", calls)
	}
	return out.String(), err
}

func TestCLIModelSession(t *testing.T) {
	out, err := cliSession(t, "--models", "models", "{}", 200, `[{"model":"fixture","bytes":12000000,"secret":"private"}]`)
	if err != nil || strings.TrimSpace(out) != `[{"model":"fixture","bytes":12000000}]` {
		t.Fatal("unexpected model reply", err)
	}
}

func TestCLICommandSession(t *testing.T) {
	input := `{"command":{"type":"pause","value":true}}` + strings.Repeat(" ", 4096)
	out, err := cliSession(t, "--command", "command", input, 200, `{"receipt":{"revision":2},"replay":false,"snapshot":"private"}`)
	if err != nil || strings.TrimSpace(out) != `{"replay":false,"revision":2}` {
		t.Fatal("unexpected command receipt", err)
	}
}

const reviewApproval = `{"company":"00000000-0000-4000-8000-000000000001","work":"W-1","employee":"E-101","library":"brain","repository":"OWNER/REPO","base":"0000000000000000000000000000000000000001","sha256":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}`

func TestCLIPushReview(t *testing.T) {
	const prefix = `{"branch":"agent-office/00000000-0000-4000-8000-000000000001/W-1","commit":"0123456789abcdef0123456789abcdef01234567"`
	const good = prefix + `,"verified":true}`
	body := reviewApproval + strings.Repeat(" ", 4096-len(reviewApproval))
	for _, verified := range []string{"true", "false"} {
		want := prefix + `,"verified":` + verified + `}`
		reply := prefix + `,"verified":` + verified + `,"credential":"secret"}`
		out, err := cliSession(t, "--push-review", "git-review", body, 200, reply)
		if err != nil || out != want+"\n" {
			t.Fatal("unexpected review receipt", err)
		}
	}
	for _, tc := range []struct {
		status int
		reply  string
	}{
		{0, ""},
		{400, `{"error":"secret"}`},
		{200, "secret"},
		{200, good + " {}"},
		{200, prefix + "}"},
		{200, prefix + `,"verified":null}`},
		{200, prefix + `,"verified":"false"}`},
		{200, strings.Replace(good, "W-1", "W-2", 1)},
		{200, strings.Replace(good, "W-1", "secret", 1)},
		{200, strings.Replace(good, "abcdef", "ABCDEF", 1)},
		{200, strings.Replace(good, "abcdef", "abcde", 1)},
	} {
		out, err := cliSession(t, "--push-review", "git-review", reviewApproval, tc.status, tc.reply)
		if out != "" || err == nil || strings.Contains(err.Error(), "secret") ||
			!strings.Contains(err.Error(), "receipts/") || !strings.Contains(err.Error(), "exact same approval") {
			t.Fatal("unconfirmed push accepted or unsafe retry guidance")
		}
	}
}
