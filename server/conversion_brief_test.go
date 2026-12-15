package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

func TestConversionBriefLockedTotals(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-05", 12, 0)

	p, ok := quoteStayPricing("2027-01-10", "2027-01-13", "", cfg, when, nil)
	require.True(t, ok)
	require.InDelta(t, 750, p.GrandTotalEur, 0.01)

	p, ok = quoteStayPricing("2027-01-10", "2027-01-17", "", cfg, when, nil)
	require.True(t, ok)
	require.InDelta(t, 1487.5, p.GrandTotalEur, 0.01)

	p, ok = quoteStayPricing("2027-01-10", "2027-01-12", "VISTA10", cfg, when, nil)
	require.True(t, ok)
	require.InDelta(t, 450, p.GrandTotalEur, 0.01)
}

func TestEnquiryWithoutDatesAccepted(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	e := newTestEcho(cfg)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Test Guest", "contact": "guest@example.com", "adults": 2, "children": 0,
		"lang": "en", "form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Len(t, readLogLines(logPath), 1)
}

func TestEnquiryLeadDays422(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	prev := os.Getenv("BOOKING_MIN_LEAD_DAYS")
	t.Cleanup(func() { restoreEnv("BOOKING_MIN_LEAD_DAYS", prev) })
	os.Setenv("BOOKING_MIN_LEAD_DAYS", "4")
	rules := loadBookingRulesConfig()
	cfg := serverConfig{
		EnquiryLogPath: logPath,
		MinFillSeconds: 0,
		BookingRules:   rules,
	}
	loc := rules.sofia
	now := time.Now().In(loc)
	tooSoon := now.AddDate(0, 0, 2).Format("2006-01-02")
	checkout := now.AddDate(0, 0, 5).Format("2006-01-02")
	e := newTestEcho(cfg)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Ana", "contact": "ana@example.com", "adults": 2, "children": 0,
		"checkin": tooSoon, "checkout": checkout, "nights": 3,
		"lang": "en", "form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
}

func TestStaticHTMLConversionGuards(t *testing.T) {
	root, err := filepath.Abs("..")
	require.NoError(t, err)
	index, err := os.ReadFile(filepath.Join(root, "index.html"))
	require.NoError(t, err)
	body := string(index)
	for _, forbidden := range []string{"VISTA10", "Miryana", "0896", "896 840", "deposit", "cleaning fee", "крайно почистване", "Депозит"} {
		require.NotContains(t, strings.ToLower(body), strings.ToLower(forbidden), "index.html must not contain %q", forbidden)
	}
	require.Contains(t, body, "img/host-miriana.webp")
	_, err = os.Stat(filepath.Join(root, "img", "host-miriana-original.webp"))
	require.NoError(t, err)
	_, err = os.Stat(filepath.Join(root, "img", "host-miryana.webp"))
	require.NoError(t, err)
}