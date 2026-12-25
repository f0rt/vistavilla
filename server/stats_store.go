package main

import (
	"encoding/json"
	"log"
	"os"
	"sync"
	"time"
)

const statsRetentionMonths = 25

type statsDay struct {
	Visits         int            `json:"visits"`
	Views          int            `json:"views"`
	Dates          int            `json:"dates"`
	Phone          int            `json:"phone"`
	Enquiry        int            `json:"enquiry"`
	Pages          map[string]int `json:"pages,omitempty"`
	Sources        map[string]int `json:"sources,omitempty"`
	DevicePhone    int            `json:"device_phone"`
	DeviceComputer int            `json:"device_computer"`
}

type statsDoc struct {
	Since string               `json:"since"`
	Days  map[string]*statsDay `json:"days"`
}

type statsHit struct {
	Path     string
	Event    string
	Referrer string
	UTM      string
	Device   string
	Visit    bool
}

type statsStore struct {
	mu         sync.Mutex
	path       string
	doc        statsDoc
	dirty      bool
	lastWrite  time.Time
	writeEvery time.Duration
	stop       chan struct{}
	done       chan struct{}
	started    bool
}

func newStatsStore(path string) *statsStore {
	s := &statsStore{
		path:       path,
		writeEvery: 30 * time.Second,
		stop:       make(chan struct{}),
		done:       make(chan struct{}),
		doc:        statsDoc{Days: map[string]*statsDay{}},
	}
	s.load()
	return s
}

func (s *statsStore) load() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.doc = statsDoc{Days: map[string]*statsDay{}}
	raw, err := os.ReadFile(s.path)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("stats: could not read file, starting empty")
		}
		return
	}
	var doc statsDoc
	if json.Unmarshal(raw, &doc) != nil || doc.Days == nil {
		bad := s.path + ".bad." + nowSofia().Format("20060102T150405")
		if renameErr := os.Rename(s.path, bad); renameErr != nil {
			log.Printf("stats: damaged file could not be moved aside")
		}
		s.doc = statsDoc{Days: map[string]*statsDay{}}
		return
	}
	s.doc = doc
	if s.doc.Days == nil {
		s.doc.Days = map[string]*statsDay{}
	}
	s.pruneLocked(nowSofia())
}

func (s *statsStore) startFlusher() {
	s.mu.Lock()
	if s.started {
		s.mu.Unlock()
		return
	}
	s.started = true
	s.mu.Unlock()
	go func() {
		defer close(s.done)
		tick := time.NewTicker(s.writeEvery)
		defer tick.Stop()
		for {
			select {
			case <-tick.C:
				s.flushIfDue()
			case <-s.stop:
				s.Flush()
				return
			}
		}
	}()
}

func (s *statsStore) Close() {
	s.mu.Lock()
	started := s.started
	s.mu.Unlock()
	if started {
		select {
		case <-s.stop:
		default:
			close(s.stop)
		}
		<-s.done
		return
	}
	s.Flush()
}

func (s *statsStore) flushIfDue() {
	s.mu.Lock()
	due := s.dirty && (s.lastWrite.IsZero() || time.Since(s.lastWrite) >= s.writeEvery)
	s.mu.Unlock()
	if due {
		s.Flush()
	}
}

func (s *statsStore) Flush() {
	s.mu.Lock()
	if !s.dirty {
		s.mu.Unlock()
		return
	}
	s.pruneLocked(nowSofia())
	data, err := json.Marshal(s.doc)
	if err != nil {
		s.mu.Unlock()
		return
	}
	s.dirty = false
	s.mu.Unlock()
	if err := writeAtomic(s.path, append(data, '\n'), 0o600); err != nil {
		log.Printf("stats: write failed")
		s.mu.Lock()
		s.dirty = true
		s.mu.Unlock()
		return
	}
	s.mu.Lock()
	s.lastWrite = time.Now()
	s.mu.Unlock()
}

func (s *statsStore) pruneLocked(now time.Time) {
	cutoff := sofiaDay(now).AddDate(0, -statsRetentionMonths, 0)
	for day := range s.doc.Days {
		t, ok := parseISODay(day)
		if !ok || t.Before(cutoff) {
			delete(s.doc.Days, day)
		}
	}
}

func (s *statsStore) recordHit(h statsHit) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := nowSofia()
	s.pruneLocked(now)
	dayKey := sofiaDay(now).Format("2006-01-02")
	d := s.doc.Days[dayKey]
	if d == nil {
		d = &statsDay{}
		s.doc.Days[dayKey] = d
	}
	if s.doc.Since == "" {
		s.doc.Since = dayKey
	}
	switch h.Event {
	case "view":
		d.Views++
		if d.Pages == nil {
			d.Pages = map[string]int{}
		}
		d.Pages[h.Path]++
		if h.Visit {
			d.Visits++
			src := classifyVisitSource(h.UTM, h.Referrer)
			if d.Sources == nil {
				d.Sources = map[string]int{}
			}
			d.Sources[src]++
			switch h.Device {
			case "phone":
				d.DevicePhone++
			case "computer":
				d.DeviceComputer++
			}
		}
	case "dates":
		d.Dates++
	case "phone":
		d.Phone++
	case "enquiry":
		d.Enquiry++
	}
	s.dirty = true
}

func (s *statsStore) snapshot() statsDoc {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneLocked(nowSofia())
	raw, _ := json.Marshal(s.doc)
	var out statsDoc
	_ = json.Unmarshal(raw, &out)
	if out.Days == nil {
		out.Days = map[string]*statsDay{}
	}
	return out
}

func (s *statsStore) totals() (visits, views int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, d := range s.doc.Days {
		if d == nil {
			continue
		}
		visits += d.Visits
		views += d.Views
	}
	return visits, views
}

func knownPublicPath(path string) bool {
	_, ok := lookupPublicPageByPath(path)
	return ok
}
