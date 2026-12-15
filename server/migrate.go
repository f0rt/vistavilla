package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"
	"time"
)

type migrationMeta struct {
	SourceSHA256     string `json:"source_sha256"`
	EnquiryCount     int    `json:"enquiry_count"`
	NewsletterCount  int    `json:"newsletter_count"`
}

func runMigrationIfNeeded(cfg serverConfig, store *reservationStore) error {
	src := cfg.EnquiryLogPath
	dst := cfg.ReservationsPath
	if _, err := os.Stat(dst); err == nil {
		if _, err2 := os.Stat(src); err2 == nil {
			log.Print("reservations.json present, skip migration")
		}
		return nil
	}
	if _, err := os.Stat(src); os.IsNotExist(err) {
		return nil
	}
	return migrateEnquiriesJSONL(cfg, store)
}

func migrateEnquiriesJSONL(cfg serverConfig, store *reservationStore) error {
	src := cfg.EnquiryLogPath
	raw, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(raw)
	metaSHA := hex.EncodeToString(sum[:])

	scanner := bufio.NewScanner(bytes.NewReader(raw))
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	var reservations []reservation
	var newsletterLines [][]byte
	lineNum := 0
	for scanner.Scan() {
		lineNum++
		line := scanner.Bytes()
		if len(bytes.TrimSpace(line)) == 0 {
			continue
		}
		rawLine := append([]byte(nil), line...)
		var probe map[string]json.RawMessage
		if err := json.Unmarshal(line, &probe); err != nil {
			log.Printf("migration aborted: invalid JSON at line %d: %v", lineNum, err)
			return fmt.Errorf("invalid json line %d", lineNum)
		}
		if t, ok := probe["type"]; ok && string(t) == `"newsletter"` {
			newsletterLines = append(newsletterLines, rawLine)
			continue
		}
		r, err := enquiryLineToReservation(rawLine)
		if err != nil {
			log.Printf("migration aborted: line %d: %v", lineNum, err)
			return err
		}
		reservations = append(reservations, r)
	}
	if err := scanner.Err(); err != nil {
		return err
	}

	if err := writeNewsletterLog(cfg.NewsletterLogPath, newsletterLines); err != nil {
		return err
	}

	store.mu.Lock()
	store.doc = reservationsDoc{
		SchemaVersion: reservationSchemaVersion,
		Reservations:  reservations,
	}
	if err := store.saveLocked(); err != nil {
		store.mu.Unlock()
		return err
	}
	store.mu.Unlock()

	meta := migrationMeta{
		SourceSHA256:    metaSHA,
		EnquiryCount:    len(reservations),
		NewsletterCount: len(newsletterLines),
	}
	metaBytes, _ := json.MarshalIndent(meta, "", "  ")
	metaBytes = append(metaBytes, '\n')
	metaPath := filepathJoin(filepathDir(cfg.ReservationsPath), "migration-v1.json")
	if err := writeAtomic(metaPath, metaBytes, 0o600); err != nil {
		return err
	}

	imported := src + ".imported"
	if err := os.Rename(src, imported); err != nil {
		return err
	}
	log.Printf("migration enquiry_count=%d newsletter_count=%d", meta.EnquiryCount, meta.NewsletterCount)
	return nil
}

func enquiryLineToReservation(rawLine []byte) (reservation, error) {
	dec := json.NewDecoder(bytes.NewReader(rawLine))
	dec.UseNumber()
	var m map[string]interface{}
	if err := dec.Decode(&m); err != nil {
		return reservation{}, err
	}
	getStr := func(k string) string {
		v, ok := m[k]
		if !ok || v == nil {
			return ""
		}
		switch x := v.(type) {
		case string:
			return strings.TrimSpace(x)
		default:
			return fmt.Sprint(x)
		}
	}
	getNumText := func(k string) string {
		v, ok := m[k]
		if !ok || v == nil {
			return ""
		}
		switch x := v.(type) {
		case json.Number:
			return x.String()
		default:
			return fmt.Sprint(x)
		}
	}
	getInt := func(k string) int {
		v, ok := m[k]
		if !ok {
			return 0
		}
		switch x := v.(type) {
		case json.Number:
			n, _ := x.Int64()
			return int(n)
		case float64:
			return int(x)
		}
		return 0
	}
	getBool := func(k string) bool {
		v, _ := m[k].(bool)
		return v
	}
	recvStr := getStr("received_at")
	var recv time.Time
	if recvStr != "" {
		t, err := time.Parse(time.RFC3339, recvStr)
		if err == nil {
			recv = t.UTC()
		}
	}
	if recv.IsZero() {
		recv = time.Now().UTC()
	}
	contact := getStr("contact")
	kind := "phone"
	if isValidEmail(contact) {
		kind = "email"
	}
	totalText := getNumText("total_eur")
	historyDetail := ""
	if totalText == "" {
		totalText = "0"
		historyDetail = "missing total on import"
	}
	id := idFromRawLine(rawLine)
	hist := historyEntry{At: recv, Action: "received"}
	if historyDetail != "" {
		hist.Detail = historyDetail
	}
	r := reservation{
		ID:          id,
		Version:     1,
		ReceivedAt:  recv,
		Status:      "received",
		Name:        getStr("name"),
		Contact:     contact,
		Note:        getStr("note"),
		ContactKind: kind,
		Optin:       getBool("optin"),
		Checkin:     getStr("checkin"),
		Checkout:    getStr("checkout"),
		Adults:      getInt("adults"),
		Children:    getInt("children"),
		Nights:      getInt("nights"),
		Promo:       getStr("promo"),
		TotalEurText: totalText,
		PrePromoTotalEurText: getNumText("pre_promo_total_eur"),
		BookingPromoApplied: getBool("booking_promo_applied"),
		BookingPromoPerNightEurText: getNumText("booking_promo_per_night_eur"),
		BookingPromoDiscountEurText: getNumText("booking_promo_discount_eur"),
		Lang: func() string {
			l := getStr("lang")
			if l == "en" {
				return "en"
			}
			return "bg"
		}(),
		ClientTotalMismatch: getBool("client_total_mismatch"),
		History:             []historyEntry{hist},
		Pending:             nil,
	}
	return r, nil
}

func writeNewsletterLog(path string, lines [][]byte) error {
	if len(lines) == 0 {
		return nil
	}
	var buf bytes.Buffer
	for _, ln := range lines {
		buf.Write(ln)
		buf.WriteByte('\n')
	}
	return writeAtomic(path, buf.Bytes(), 0o640)
}

func filepathJoin(a, b string) string {
	if a == "" {
		return b
	}
	return strings.TrimRight(a, "/") + "/" + strings.TrimLeft(b, "/")
}