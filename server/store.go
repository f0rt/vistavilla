package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const reservationSchemaVersion = 2

type historyEntry struct {
	At     time.Time `json:"at"`
	Action string    `json:"action"`
	Actor  string    `json:"actor,omitempty"`
	Detail string    `json:"detail,omitempty"`
}

type pendingAction struct {
	Action      string    `json:"action"`
	ReplyText   string    `json:"reply_text"`
	ActorEmail  string    `json:"actor_email"`
	ConfirmedAt time.Time `json:"confirmed_at"`
	SendAfter   time.Time `json:"send_after"`
	Token       string    `json:"token"`
	ReplyChannel string   `json:"reply_channel"`
}

type decisionRecord struct {
	Action          string    `json:"action"`
	ActorEmail      string    `json:"actor_email"`
	At              time.Time `json:"at"`
	ReplyChannel    string    `json:"reply_channel"`
	Delivery        string    `json:"delivery"`
	DeliveryDetail  string    `json:"delivery_detail"`
	ReplyText            string    `json:"reply_text"`
	Unresolved           bool      `json:"delivery_unresolved,omitempty"`
	LastDeliveryAttemptAt time.Time `json:"last_delivery_attempt_at,omitempty"`
}

type reservation struct {
	ID                         string           `json:"id"`
	Version                    int              `json:"version"`
	ReceivedAt                 time.Time        `json:"received_at"`
	Status                     string           `json:"status"`
	Name                       string           `json:"name"`
	Contact                    string           `json:"contact"`
	Note                       string           `json:"note,omitempty"`
	ContactKind                string           `json:"contact_kind"`
	Optin                      bool             `json:"optin"`
	Checkin                    string           `json:"checkin,omitempty"`
	Checkout                   string           `json:"checkout,omitempty"`
	Adults                     int              `json:"adults"`
	Children                   int              `json:"children"`
	Nights                     int              `json:"nights,omitempty"`
	Promo                      string           `json:"promo,omitempty"`
	TotalEurText               string           `json:"total_eur_text"`
	PrePromoTotalEurText       string           `json:"pre_promo_total_eur_text,omitempty"`
	BookingPromoApplied        bool             `json:"booking_promo_applied,omitempty"`
	BookingPromoPerNightEurText string          `json:"booking_promo_per_night_eur_text,omitempty"`
	BookingPromoDiscountEurText string          `json:"booking_promo_discount_eur_text,omitempty"`
	Lang                       string           `json:"lang"`
	ClientTotalMismatch        bool             `json:"client_total_mismatch,omitempty"`
	ClientTotalEurText         string           `json:"client_total_eur_text,omitempty"`
	Reopened                   bool             `json:"reopened,omitempty"`
	GuestConfirmed             bool             `json:"guest_confirmed,omitempty"`
	DepositPaid                bool             `json:"deposit_paid,omitempty"`
	DepositPaidAt              time.Time        `json:"deposit_paid_at,omitempty"`
	CleaningBookedAt           time.Time        `json:"cleaning_booked_at,omitempty"`
	CleaningDoneAt             time.Time        `json:"cleaning_done_at,omitempty"`
	History                    []historyEntry   `json:"history"`
	Pending                    *pendingAction   `json:"pending"`
	Decision                   *decisionRecord  `json:"decision,omitempty"`
	DraftApprove               string           `json:"draft_approve,omitempty"`
	DraftDeny                  string           `json:"draft_deny,omitempty"`
	DraftReply                 string           `json:"draft_reply,omitempty"` // legacy; migrated on read
	DraftAction                string           `json:"draft_action,omitempty"`
	DraftStep                  string           `json:"draft_step,omitempty"`
	ApprovedBufferOverride     bool             `json:"approved_buffer_override,omitempty"`
	BufferOverrideAt           time.Time        `json:"buffer_override_at,omitempty"`
	BufferOverrideBy           string           `json:"buffer_override_by,omitempty"`
}

type reservationsDoc struct {
	SchemaVersion int            `json:"schema_version"`
	Reservations  []reservation  `json:"reservations"`
	ClosedRanges  []closedRange  `json:"closed_ranges,omitempty"`
}

type reservationStore struct {
	mu       sync.Mutex
	path     string
	lockPath string
	doc      reservationsDoc
	onMutate func() // backup hook after successful save
	onPreMigrate func([]byte) error
}

func newReservationStore(path string, onMutate func()) *reservationStore {
	return &reservationStore{
		path:     path,
		lockPath: path + ".lock",
		doc: reservationsDoc{
			SchemaVersion: reservationSchemaVersion,
			Reservations:  nil,
		},
		onMutate: onMutate,
	}
}

func (s *reservationStore) load() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			s.doc = reservationsDoc{SchemaVersion: reservationSchemaVersion, Reservations: []reservation{}}
			return nil
		}
		return err
	}
	var doc reservationsDoc
	if err := json.Unmarshal(data, &doc); err != nil {
		return err
	}
	if doc.SchemaVersion == 0 {
		doc.SchemaVersion = reservationSchemaVersion
	}
	if doc.Reservations == nil {
		doc.Reservations = []reservation{}
	}
	changed, needV7Backup := migrateReservationStatuses(&doc)
	if changed {
		if needV7Backup && s.onPreMigrate != nil {
			if err := s.onPreMigrate(data); err != nil {
				return err
			}
		}
		s.doc = doc
		return s.saveLocked()
	}
	s.doc = doc
	return nil
}

func (s *reservationStore) all() []reservation {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]reservation, len(s.doc.Reservations))
	copy(out, s.doc.Reservations)
	return out
}

func (s *reservationStore) saveLocked() error {
	data, err := json.MarshalIndent(s.doc, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if err := s.writeWithFlock(data); err != nil {
		return err
	}
	if s.onMutate != nil {
		s.onMutate()
	}
	return nil
}

func (s *reservationStore) writeWithFlock(data []byte) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o750); err != nil {
		return err
	}
	lf, err := os.OpenFile(s.lockPath, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return err
	}
	defer lf.Close()
	if err := syscall.Flock(int(lf.Fd()), syscall.LOCK_EX); err != nil {
		return err
	}
	defer syscall.Flock(int(lf.Fd()), syscall.LOCK_UN)
	return writeAtomic(s.path, data, 0o600)
}

func (s *reservationStore) mutate(fn func(*reservationsDoc) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := fn(&s.doc); err != nil {
		return err
	}
	return s.saveLocked()
}

func (s *reservationStore) get(id string) (reservation, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, r := range s.doc.Reservations {
		if r.ID == id {
			return r, true
		}
	}
	return reservation{}, false
}

func (s *reservationStore) countByStatus(status string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	want := normalizeStoredStatus(status)
	for _, r := range s.doc.Reservations {
		if normalizeStoredStatus(r.Status) == want {
			n++
		}
	}
	return n
}

func (s *reservationStore) listByStatus(status string) []reservation {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []reservation
	want := normalizeStoredStatus(status)
	for _, r := range s.doc.Reservations {
		if normalizeStoredStatus(r.Status) == want {
			out = append(out, r)
		}
	}
	sortReservationsByReceived(out)
	return out
}

func (s *reservationStore) listAll() []reservation {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := append([]reservation(nil), s.doc.Reservations...)
	sortReservationsByReceived(out)
	return out
}

func sortReservationsByReceived(rs []reservation) {
	for i := 0; i < len(rs); i++ {
		for j := i + 1; j < len(rs); j++ {
			if rs[j].ReceivedAt.Before(rs[i].ReceivedAt) {
				rs[i], rs[j] = rs[j], rs[i]
			}
		}
	}
}

func newReservationID() (string, error) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "enq_" + hex.EncodeToString(b), nil
}

func idFromRawLine(raw []byte) string {
	h := sha256.Sum256(raw)
	return "enq_" + hex.EncodeToString(h[:8])
}

func formatMoneyText(v float64) string {
	return strconv.FormatFloat(v, 'f', 2, 64)
}

func reservationFromEnquiry(rec enquiryRecord) (reservation, error) {
	id, err := newReservationID()
	if err != nil {
		return reservation{}, err
	}
	contact := strings.TrimSpace(rec.Contact)
	kind := "phone"
	if isValidEmail(contact) {
		kind = "email"
	}
	r := reservation{
		ID:          id,
		Version:     1,
		ReceivedAt:  rec.ReceivedAt,
		Status:      "received",
		Name:        rec.Name,
		Contact:     contact,
		Note:        rec.Note,
		ContactKind: kind,
		Optin:       rec.Optin,
		Checkin:     rec.Checkin,
		Checkout:    rec.Checkout,
		Adults:      rec.Adults,
		Children:    rec.Children,
		Nights:      rec.Nights,
		Promo:       rec.Promo,
		TotalEurText: formatMoneyText(rec.TotalEur),
		Lang:        rec.Lang,
		ClientTotalMismatch: rec.TotalMismatch,
		BookingPromoApplied: rec.BookingPromoApplied,
		History: []historyEntry{{
			At:     rec.ReceivedAt,
			Action: "received",
		}},
		Pending: nil,
	}
	if rec.BookingPromoApplied {
		r.PrePromoTotalEurText = formatMoneyText(rec.PrePromoTotalEur)
		r.BookingPromoPerNightEurText = formatMoneyText(rec.BookingPromoPerNightEur)
		r.BookingPromoDiscountEurText = formatMoneyText(rec.BookingPromoDiscountEur)
	}
	if rec.TotalMismatch && rec.ClientTotalEur > 0 {
		r.ClientTotalEurText = formatMoneyText(rec.ClientTotalEur)
	}
	return r, nil
}

func (s *reservationStore) insertFromEnquiry(rec enquiryRecord) (string, error) {
	return s.insertFromEnquiryAt(rec, time.Now().UTC())
}

func (s *reservationStore) insertFromEnquiryAt(rec enquiryRecord, now time.Time) (string, error) {
	var id string
	err := s.mutate(func(doc *reservationsDoc) error {
		if rec.Checkin != "" && rec.Checkout != "" && datesUnavailableForEnquiry(doc, rec.Checkin, rec.Checkout, now) {
			return errDatesUnavailable
		}
		r, err := reservationFromEnquiry(rec)
		if err != nil {
			return err
		}
		doc.Reservations = append(doc.Reservations, r)
		id = r.ID
		return nil
	})
	return id, err
}

func (s *reservationStore) findIndex(doc *reservationsDoc, id string) (int, error) {
	for i, r := range doc.Reservations {
		if r.ID == id {
			return i, nil
		}
	}
	return -1, fmt.Errorf("not found")
}

func (s *reservationStore) approvedOverlap(exceptID, checkin, checkout string) (*reservation, error) {
	return overlapBlockingDoc(&s.doc, exceptID, checkin, checkout, time.Now().UTC())
}

func (s *reservationStore) hasOverlappingNew(exceptID, checkin, checkout string) bool {
	for _, r := range s.doc.Reservations {
		if r.ID == exceptID || normalizeStoredStatus(r.Status) != "received" {
			continue
		}
		if r.Checkin == "" || r.Checkout == "" {
			continue
		}
		ov, err := staysOverlap(checkin, checkout, r.Checkin, r.Checkout)
		if err == nil && ov {
			return true
		}
	}
	return false
}

func randomHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

var errVersionConflict = errors.New("version conflict")
var errInvalidState = errors.New("invalid state")
var errMissingDates = errors.New("missing dates")
var errOverlapBlock = errors.New("overlap")
var errDatesUnavailable = errors.New("dates unavailable")