package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

const usage = `Agent Office [option]

With no option, open the desktop app.
  --headless     Start or attach without a browser or tray. Print the companies path.
  --status       Report whether the runner is running and count active companies.
  --stop         Pause all companies. Keep the runner running.
  --quit         Shut down the runner.
  --list         List companies and revisions as JSON.
  --models       List installed local models as JSON.
  --command      Read one JSON envelope from standard input. Print revision and replay.
  --push-review  Approve one GitHub review branch for one assignment. Read the
                 owner's JSON approval from standard input (maximum 4096 bytes).
  --help         Show this help.

Only --headless starts a runner in terminal mode. Use a new request ID for
each command. To retry an uncertain result, submit the identical envelope.
Example for pausing one company, using its ID and revision from --list
{"company":"00000000-0000-4000-8000-000000000001","request":"pause-1","expected":1,"command":{"type":"pause","value":true}}

For --push-review, check the company's receipts/ folder if uncertain.
Retry only the exact same approval.
`

var reviewBranch = regexp.MustCompile(`^agent-office/[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}/W-[1-9][0-9]*$`)
var reviewCommit = regexp.MustCompile(`^[0-9a-f]{40}$`)

func cli(args []string, in io.Reader, out io.Writer) error {
	if len(args) != 1 {
		return errors.New("use one option. See --help")
	}
	action := args[0]
	switch action {
	case "--help", "-h":
		_, err := io.WriteString(out, usage)
		return err
	case "--headless", "--status", "--stop", "--quit", "--list", "--models", "--command", "--push-review":
	default:
		return errors.New("unknown option. See --help")
	}
	home, err := configHome()
	if err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return runCLI(action, exe, home, port, in, out)
}

func runCLI(action, exe, home, port string, in io.Reader, out io.Writer) error {
	if action == "--headless" {
		p, err := installation(exe, home)
		if err != nil {
			return err
		}
		if err = os.MkdirAll(home, 0700); err != nil {
			return err
		}
		if _, err = start(p, port); err != nil {
			return err
		}
		_, err = fmt.Fprintln(out, filepath.Join(home, "companies"))
		return err
	}
	key, err := readKey(home)
	if errors.Is(err, os.ErrNotExist) {
		return notRunning(action, out)
	}
	if err != nil {
		return err
	}
	base := "http://127.0.0.1:" + port
	switch action {
	case "--status", "--stop", "--quit":
		var active int
		active, err = control(base, key, strings.TrimPrefix(action, "--"))
		if err == nil {
			switch action {
			case "--status":
				_, err = fmt.Fprintf(out, "{\"running\":true,\"active\":%d}\n", active)
			case "--stop":
				_, err = fmt.Fprintln(out, "All companies paused.")
			case "--quit":
				_, err = fmt.Fprintln(out, "Runner shutdown acknowledged.")
			}
		}
	default:
		p, e := installation(exe, home)
		if e != nil {
			return e
		}
		err = cliAPI(base, key, p, action, in, out)
	}
	if errors.Is(err, syscall.ECONNREFUSED) {
		return notRunning(action, out)
	}
	return err
}

func notRunning(action string, out io.Writer) error {
	if action == "--status" {
		_, err := fmt.Fprintln(out, `{"running":false,"active":0}`)
		return err
	}
	return errors.New("start Agent Office with --headless first")
}

// Post once through the same local API as the browser. Never print its error
// body, bearer, launch ticket, or the company snapshot inside a command result.
func post(base, endpoint, session string, body []byte, target any) error {
	req, err := http.NewRequest("POST", base+"/api/"+endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Origin", base)
	req.Header.Set("Content-Type", "application/json")
	if session != "" {
		req.Header.Set("Authorization", "Bearer "+session)
	}
	// A model inventory check may take up to three seconds.
	httpClient := *client
	httpClient.Timeout = 12 * time.Second
	if endpoint == "git-review" {
		httpClient.Timeout = 90 * time.Second
	}
	res, err := httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("could not confirm %s. Check --status before retrying", endpoint)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		if endpoint == "command" {
			return errors.New("runner rejected the command. Check the envelope, --list for current revisions and --models for installed models")
		}
		if endpoint == "models" {
			return errors.New("model inventory unavailable. Check the local Ollama service")
		}
		return fmt.Errorf("runner rejected %s (HTTP %d). Check --status", endpoint, res.StatusCode)
	}
	decoder := json.NewDecoder(io.LimitReader(res.Body, 64<<20))
	if decoder.Decode(target) != nil || (endpoint == "git-review" && decoder.Decode(new(json.RawMessage)) != io.EOF) {
		return fmt.Errorf("invalid %s reply. Check --list before retrying", endpoint)
	}
	return nil
}

func cliAPI(base, key string, p payload, action string, in io.Reader, out io.Writer) error {
	body := []byte("{}")
	var branch string
	if action == "--command" || action == "--push-review" {
		limit := int64(32_000_000)
		message := "supply one UTF-8 JSON command envelope on standard input (maximum 32,000,000 bytes)"
		if action == "--push-review" {
			limit = 4096
			message = "supply one UTF-8 JSON review approval on standard input (maximum 4096 bytes)"
		}
		if in == nil {
			return errors.New(message)
		}
		data, err := io.ReadAll(io.LimitReader(in, limit+1))
		if err != nil || int64(len(data)) > limit || !utf8.Valid(data) || !json.Valid(data) || bytes.TrimSpace(data)[0] != '{' {
			return errors.New(message)
		}
		if action == "--push-review" {
			var approval struct{ Company, Work string }
			if json.Unmarshal(data, &approval) != nil {
				return errors.New(message)
			}
			branch = "agent-office/" + approval.Company + "/" + approval.Work
			if !reviewBranch.MatchString(branch) {
				return errors.New("supply the company ID and assignment ID in the JSON review approval")
			}
		}
		body = data
	}
	ticket, err := issueTicket(base, p, key, time.Now().Add(startupTimeout))
	if err != nil {
		return err
	}
	grant, _ := json.Marshal(map[string]string{"ticket": ticket})
	var access struct{ Session string }
	if err = post(base, "session", "", grant, &access); err != nil {
		return err
	}
	if _, err := hex.DecodeString(access.Session); err != nil || len(access.Session) != 64 {
		return errors.New("runner did not open a local session")
	}
	if action == "--push-review" {
		var review struct {
			Branch   string `json:"branch"`
			Commit   string `json:"commit"`
			Verified *bool  `json:"verified"`
		}
		err = post(base, "git-review", access.Session, body, &review)
		if err != nil || review.Branch != branch || !reviewCommit.MatchString(review.Commit) || review.Verified == nil {
			return errors.New("could not confirm the review branch. Check the company's receipts/ folder. If uncertain, retry only the exact same approval")
		}
		return json.NewEncoder(out).Encode(review)
	}
	var result struct {
		Receipt struct{ Revision int }
		Replay  *bool
	}
	var companies []struct {
		ID         string `json:"id"`
		Name       string `json:"name"`
		Folder     string `json:"folder,omitempty"`
		Revision   int    `json:"revision"`
		Example    bool   `json:"example"`
		Paused     bool   `json:"paused"`
		ReviewOnly bool   `json:"reviewOnly"`
	}
	var models []struct {
		Model string `json:"model"`
		Bytes int64  `json:"bytes"`
	}
	target := map[string]any{"--command": &result, "--list": &companies, "--models": &models}[action]
	if err = post(base, strings.TrimPrefix(action, "--"), access.Session, body, target); err != nil {
		return err
	}
	if action == "--command" {
		if result.Receipt.Revision < 1 || result.Replay == nil {
			return errors.New("missing receipt. Check --list before retrying")
		}
		target = map[string]any{"revision": result.Receipt.Revision, "replay": *result.Replay}
	}
	return json.NewEncoder(out).Encode(target)
}
