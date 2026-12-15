package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

type backupStatus struct {
	At    time.Time `json:"at"`
	OK    bool      `json:"ok"`
	File  string    `json:"file,omitempty"`
	Error string    `json:"error,omitempty"`
}

type backupManager struct {
	mu         sync.RWMutex
	dir        string
	keep       int
	statusPath string
	status     backupStatus
	failNext   bool // test hook
}

func newBackupManager(dir, statusPath string, keep int) *backupManager {
	if keep < 1 {
		keep = 20
	}
	return &backupManager{dir: dir, keep: keep, statusPath: statusPath}
}

func (b *backupManager) loadStatus() {
	b.mu.Lock()
	defer b.mu.Unlock()
	data, err := os.ReadFile(b.statusPath)
	if err != nil {
		return
	}
	var st backupStatus
	if json.Unmarshal(data, &st) == nil {
		b.status = st
	}
}

func (b *backupManager) writePreMigrationCopy(data []byte) error {
	if len(data) == 0 {
		return nil
	}
	ts := time.Now().UTC().Format("20060102T150405.000Z")
	name := "pre-migration-" + ts + ".json"
	full := filepath.Join(b.dir, name)
	return writeAtomic(full, data, 0o600)
}

func (b *backupManager) afterReservationWrite(resPath string) {
	b.mu.Lock()
	fail := b.failNext
	b.mu.Unlock()
	if fail {
		b.recordStatus(false, "", "backup write failed")
		return
	}
	data, err := os.ReadFile(resPath)
	if err != nil {
		b.recordStatus(false, "", "backup write failed")
		return
	}
	ts := time.Now().UTC().Format("20060102T150405.000Z")
	name := "reservations-" + ts + ".json"
	full := filepath.Join(b.dir, name)
	if err := writeAtomic(full, data, 0o600); err != nil {
		b.recordStatus(false, "", "backup write failed")
		return
	}
	b.prune()
	b.recordStatus(true, name, "")
}

func (b *backupManager) prune() {
	entries, err := os.ReadDir(b.dir)
	if err != nil {
		return
	}
	var names []string
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		n := e.Name()
		if strings.HasPrefix(n, "reservations-") && strings.HasSuffix(n, ".json") {
			names = append(names, n)
		}
	}
	sort.Strings(names)
	for len(names) > b.keep {
		_ = os.Remove(filepath.Join(b.dir, names[0]))
		names = names[1:]
	}
}

func (b *backupManager) recordStatus(ok bool, file, errMsg string) {
	st := backupStatus{At: time.Now().UTC(), OK: ok, File: file, Error: errMsg}
	b.mu.Lock()
	b.status = st
	b.mu.Unlock()
	data, _ := json.MarshalIndent(st, "", "  ")
	data = append(data, '\n')
	_ = writeAtomic(b.statusPath, data, 0o600)
}

func (b *backupManager) statusLine() string {
	b.mu.RLock()
	st := b.status
	b.mu.RUnlock()
	if st.At.IsZero() {
		return "Last backup: none"
	}
	if !st.OK {
		return "Last backup failed"
	}
	loc, _ := time.LoadLocation("Europe/Sofia")
	t := st.At.In(loc)
	return "Last backup: " + t.Format("02.01.2006 15:04") + " Europe/Sofia"
}

func (b *backupManager) setFailNext(v bool) {
	b.mu.Lock()
	b.failNext = v
	b.mu.Unlock()
}