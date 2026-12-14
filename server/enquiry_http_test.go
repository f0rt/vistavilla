package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"github.com/stretchr/testify/require"
)

func newTestEcho(cfg serverConfig) *echo.Echo {
	e := echo.New()
	e.Use(middleware.BodyLimit("16K"))
	lim := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: newIPRateStore(5, 10*time.Minute),
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded"})
		},
	})
	e.POST("/api/enquiry", handleEnquiry(cfg), lim)
	return e
}

func TestHoneypotSilentOK(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	e := newTestEcho(cfg)

	body := map[string]any{
		"name": "Bot", "contact": "a@b.com", "website": "http://spam",
		"adults": 2, "lang": "bg",
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Empty(t, readLogLines(logPath))
}

func TestInvalidContact422(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	e := newTestEcho(cfg)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Ana", "contact": "???", "adults": 2, "children": 0,
		"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3,
		"lang": "bg", "form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
	var resp map[string]map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	require.NotEmpty(t, resp["errors"]["contact"])
}

func TestValidEnquiryLogs(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	e := newTestEcho(cfg)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Ana", "contact": "ana@example.com", "adults": 2, "children": 0,
		"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3, "total": 900,
		"lang": "bg", "form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	lines := readLogLines(logPath)
	require.Len(t, lines, 1)
}

func TestRateLimit(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	store := newIPRateStore(2, time.Minute)
	lim := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: store,
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return "same-ip", nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded"})
		},
	})
	e := echo.New()
	e.POST("/api/enquiry", handleEnquiry(cfg), lim)

	started := time.Now().Add(-10 * time.Second).UnixMilli()
	post := func() int {
		body := map[string]any{
			"name": "Ana", "contact": "ana@example.com", "adults": 2,
			"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3,
			"form_started_at": started,
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec.Code
	}
	require.Equal(t, http.StatusOK, post())
	require.Equal(t, http.StatusOK, post())
	require.Equal(t, http.StatusTooManyRequests, post())
}

func readLogLines(path string) [][]byte {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	b = bytes.TrimRight(b, "\n")
	if len(b) == 0 {
		return nil
	}
	return bytes.Split(b, []byte("\n"))
}