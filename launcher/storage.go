package main

import (
	"compress/gzip"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// Launcher's own state lives outside the application so replacing the folder,
// launching a second copy or using a read-only volume preserves the owner.
func configHome() (string, error) {
	parent, err := os.UserConfigDir()
	if runtime.GOOS == "windows" && filepath.IsAbs(os.Getenv("LOCALAPPDATA")) {
		parent, err = os.Getenv("LOCALAPPDATA"), nil
	}
	if err != nil {
		return "", err
	}
	return filepath.Join(parent, "Agent Office"), nil
}

func userHome() (string, error) {
	home, err := configHome()
	if err != nil {
		return "", err
	}
	return home, os.MkdirAll(home, 0700)
}

func randomToken() string {
	b := make([]byte, 32)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// Caller holds the startup lock. A malformed key is never silently overwritten.
func ownerKey(home string) (string, error) {
	key, err := readKey(home)
	if errors.Is(err, os.ErrNotExist) {
		key = randomToken()
		return key, atomicWrite(filepath.Join(home, "launcher.key"), strings.NewReader(key), 0600, "")
	}
	return key, err
}

func readKey(home string) (string, error) {
	value, err := os.ReadFile(filepath.Join(home, "launcher.key"))
	if err != nil {
		return "", err
	}
	if _, err := hex.DecodeString(string(value)); err != nil || len(value) != 64 {
		return "", errors.New("the launcher identity file is damaged. Restore launcher.key from a trusted local backup before reopening")
	}
	return string(value), nil
}

func digest(name string) (string, error) {
	f, err := os.Open(name)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func atomicWrite(name string, data io.Reader, mode os.FileMode, expected string) error {
	temp, err := os.CreateTemp(filepath.Dir(name), ".agent-office-*")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	defer temp.Close()
	h := sha256.New()
	if _, err = io.Copy(io.MultiWriter(temp, h), data); err != nil {
		return err
	}
	if expected != "" && hex.EncodeToString(h.Sum(nil)) != expected {
		return errors.New("the bundled engine is damaged. Extract a fresh copy of Agent Office")
	}
	if err = temp.Chmod(mode); err != nil {
		return err
	}
	if err = temp.Sync(); err != nil {
		return err
	}
	if err = temp.Close(); err != nil {
		return err
	}
	return os.Rename(temp.Name(), name)
}

func platform() string { return runtime.GOOS + "-" + runtime.GOARCH }

func prepareRuntime(root, home string) (string, error) {
	expected, ok := expectedRuntime[platform()]
	if !ok {
		return "", fmt.Errorf("no bundled engine for %s", platform())
	}
	name := "node-" + nodeVersion + "-" + platform()
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	target := filepath.Join(home, name)
	if info, err := os.Lstat(target); err == nil && info.Mode().IsRegular() {
		if value, err := digest(target); err == nil && value == expected {
			return target, nil
		}
	}
	archive, err := os.Open(filepath.Join(root, "launcher", "runtimes", platform()+".gz"))
	if err != nil {
		return "", err
	}
	defer archive.Close()
	reader, err := gzip.NewReader(archive)
	if err != nil {
		return "", err
	}
	defer reader.Close()
	return target, atomicWrite(target, io.LimitReader(reader, 160<<20), 0700, expected)
}

type payload struct {
	root, home, runner, web, runnerHash, indexHash string
}

func inspect(root, home string) (payload, error) {
	runner := filepath.Join(root, "build", "runner.cjs")
	web := filepath.Join(root, "dist")
	if _, err := os.Stat(filepath.Join(root, "app")); err == nil {
		web = filepath.Join(root, "app")
		if err := checkPackage(root); err != nil {
			return payload{}, fmt.Errorf("the download is incomplete. Extract a fresh copy of the entire folder. %w", err)
		}
	}
	runnerHash, err := digest(runner)
	if err != nil {
		return payload{}, err
	}
	indexHash, err := digest(filepath.Join(web, "index.html"))
	if err != nil {
		return payload{}, err
	}
	return payload{root, home, runner, web, runnerHash, indexHash}, nil
}

// Verify the files used on this platform, even on a warm launch. This detects
// extraction errors, not publisher identity or replacement of the manifest.
func checkPackage(root string) error {
	manifest, err := os.ReadFile(filepath.Join(root, "checksums.sha256"))
	if err != nil {
		return err
	}
	required := map[string]bool{"app/index.html": false, "build/runner.cjs": false, "launcher/runtimes/" + platform() + ".gz": false}
	for _, line := range strings.Split(strings.TrimSpace(string(manifest)), "\n") {
		hash, name, ok := strings.Cut(line, "  ")
		if !ok || len(hash) != 64 || !filepath.IsLocal(name) {
			return errors.New("invalid package manifest")
		}
		if _, mandatory := required[name]; !mandatory && !strings.HasPrefix(name, "app/") {
			continue
		}
		actual, err := digest(filepath.Join(root, name))
		if err != nil {
			return err
		}
		if hash != actual {
			return fmt.Errorf("checksum mismatch for %s", name)
		}
		required[name] = true
	}
	for name, found := range required {
		if !found {
			return fmt.Errorf("%s missing from package manifest", name)
		}
	}
	return nil
}
