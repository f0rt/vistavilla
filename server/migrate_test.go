package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestMigrateSeparatesNewsletterAndPreservesTotalToken(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "enquiries.jsonl")
	line1 := `{"received_at":"2026-01-01T00:00:00Z","name":"A","contact":"guest@example.com","adults":2,"checkin":"2027-01-10","checkout":"2027-01-17","nights":7,"total_eur":1487.50,"pre_promo_total_eur":1750,"lang":"en","ip":"1.2.3.4"}` + "\n"
	line2 := `{"type":"newsletter","email":"guest@example.com","lang":"bg","received_at":"2026-01-01T00:00:00Z"}` + "\n"
	require.NoError(t, os.WriteFile(src, []byte(line1+line2), 0o644))
	cfg := serverConfig{EnquiryLogPath: src, ReservationsPath: filepath.Join(dir, "reservations.json"), NewsletterLogPath: filepath.Join(dir, "newsletter.jsonl")}
	store := newReservationStore(cfg.ReservationsPath, nil)
	require.NoError(t, migrateEnquiriesJSONL(cfg, store))
	require.NoError(t, store.load())
	require.Len(t, store.doc.Reservations, 1)
	r := store.doc.Reservations[0]
	require.Equal(t, "1487.50", r.TotalEurText)
	require.Equal(t, "1750", r.PrePromoTotalEurText)
	require.Equal(t, "received", r.Status)
	require.Regexp(t, enqIDRe, r.ID)
	nl, _ := os.ReadFile(cfg.NewsletterLogPath)
	require.Contains(t, string(nl), `"type":"newsletter"`)
	require.NotContains(t, string(nl), "1487.50")
	raw, _ := os.ReadFile(cfg.ReservationsPath)
	require.NotContains(t, string(raw), `"ip"`)
	require.NotContains(t, string(raw), "PROMO_MIN_TOTAL")
	imported, _ := os.ReadFile(src + ".imported")
	require.Equal(t, line1+line2, string(imported))
}

func TestMigrateIsIdempotent(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "enquiries.jsonl")
	line := `{"received_at":"2026-01-01T00:00:00Z","name":"A","contact":"guest@example.com","adults":2,"checkin":"2027-01-10","checkout":"2027-01-13","nights":3,"total_eur":750,"lang":"en"}` + "\n"
	require.NoError(t, os.WriteFile(src, []byte(line), 0o644))
	cfg := serverConfig{EnquiryLogPath: src, ReservationsPath: filepath.Join(dir, "reservations.json"), NewsletterLogPath: filepath.Join(dir, "newsletter.jsonl")}
	store := newReservationStore(cfg.ReservationsPath, nil)
	require.NoError(t, migrateEnquiriesJSONL(cfg, store))
	id1 := store.doc.Reservations[0].ID
	tot1 := store.doc.Reservations[0].TotalEurText
	require.NoError(t, os.Rename(src+".imported", src))
	require.NoError(t, os.Remove(cfg.ReservationsPath))
	os.Remove(cfg.NewsletterLogPath)
	store2 := newReservationStore(cfg.ReservationsPath, nil)
	require.NoError(t, migrateEnquiriesJSONL(cfg, store2))
	require.Equal(t, id1, store2.doc.Reservations[0].ID)
	require.Equal(t, tot1, store2.doc.Reservations[0].TotalEurText)

	nlLen := fileSize(cfg.NewsletterLogPath)
	require.NoError(t, runMigrationIfNeeded(cfg, store2))
	require.Equal(t, nlLen, fileSize(cfg.NewsletterLogPath))
	require.Len(t, store2.doc.Reservations, 1)
}

func TestMigrateDoesNotCallPricing(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "enquiries.jsonl")
	line := `{"received_at":"2026-01-01T00:00:00Z","name":"A","contact":"guest@example.com","adults":2,"checkin":"2027-01-14","checkout":"2027-01-17","nights":3,"total_eur":1,"lang":"en"}` + "\n"
	require.NoError(t, os.WriteFile(src, []byte(line), 0o644))
	cfg := serverConfig{EnquiryLogPath: src, ReservationsPath: filepath.Join(dir, "reservations.json"), NewsletterLogPath: filepath.Join(dir, "newsletter.jsonl")}
	store := newReservationStore(cfg.ReservationsPath, nil)
	require.NoError(t, migrateEnquiriesJSONL(cfg, store))
	require.Equal(t, "1", store.doc.Reservations[0].TotalEurText)
}

func fileSize(path string) int64 {
	st, err := os.Stat(path)
	if err != nil {
		return 0
	}
	return st.Size()
}