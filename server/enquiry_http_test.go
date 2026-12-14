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
	e.IPExtractor = ipExtractorForTrustedProxies(nil)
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

func TestRateLimitTrustedProxyUsesXFF(t *testing.T) {
	trusted, err := parseTrustedProxies("172.30.0.0/24")
	require.NoError(t, err)

	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	store := newIPRateStore(2, time.Minute)
	lim := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: store,
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded"})
		},
	})
	e := echo.New()
	e.IPExtractor = ipExtractorForTrustedProxies(trusted)
	e.POST("/api/enquiry", handleEnquiry(cfg), lim)

	started := time.Now().Add(-10 * time.Second).UnixMilli()
	post := func(peer, xff string) int {
		body := map[string]any{
			"name": "Ana", "contact": "ana@example.com", "adults": 2,
			"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3,
			"form_started_at": started,
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		req.RemoteAddr = peer + ":8080"
		req.Header.Set("X-Forwarded-For", xff)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec.Code
	}
	require.Equal(t, http.StatusOK, post("172.17.0.1", "203.0.113.99"))
	require.Equal(t, http.StatusOK, post("172.17.0.1", "198.51.100.99"))
	require.Equal(t, http.StatusTooManyRequests, post("172.17.0.1", "203.0.113.99"))

	require.Equal(t, http.StatusOK, post("172.30.0.5", "203.0.113.5"))
	require.Equal(t, http.StatusOK, post("172.30.0.5", "203.0.113.5"))
	require.Equal(t, http.StatusTooManyRequests, post("172.30.0.5", "203.0.113.5"))
	require.Equal(t, http.StatusOK, post("172.30.0.5", "203.0.113.6"))
	require.Equal(t, http.StatusOK, post("172.30.0.5", "203.0.113.6"))
}

func TestRateLimitEmptyTrustedProxiesIgnoresXFF(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	store := newIPRateStore(2, time.Minute)
	lim := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: store,
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded"})
		},
	})
	e := echo.New()
	e.IPExtractor = ipExtractorForTrustedProxies(nil)
	e.POST("/api/enquiry", handleEnquiry(cfg), lim)

	started := time.Now().Add(-10 * time.Second).UnixMilli()
	post := func(xff string) int {
		body := map[string]any{
			"name": "Ana", "contact": "ana@example.com", "adults": 2,
			"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3,
			"form_started_at": started,
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		req.RemoteAddr = "172.17.0.1:8080"
		if xff != "" {
			req.Header.Set("X-Forwarded-For", xff)
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec.Code
	}
	require.Equal(t, http.StatusOK, post("1.2.3.4"))
	require.Equal(t, http.StatusOK, post("5.6.7.8"))
	require.Equal(t, http.StatusTooManyRequests, post("9.9.9.9"))
}

func TestRateLimitIgnoresSpoofedXForwardedFor(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{EnquiryLogPath: logPath, MinFillSeconds: 0}
	store := newIPRateStore(2, time.Minute)
	lim := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: store,
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded"})
		},
	})
	e := echo.New()
	e.IPExtractor = ipExtractorForTrustedProxies(nil)
	e.POST("/api/enquiry", handleEnquiry(cfg), lim)

	started := time.Now().Add(-10 * time.Second).UnixMilli()
	postWithXFF := func(xff string) int {
		body := map[string]any{
			"name": "Ana", "contact": "ana@example.com", "adults": 2,
			"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3,
			"form_started_at": started,
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		req.RemoteAddr = "198.51.100.44:4242"
		if xff != "" {
			req.Header.Set("X-Forwarded-For", xff)
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec.Code
	}
	require.Equal(t, http.StatusOK, postWithXFF("10.0.0.1"))
	require.Equal(t, http.StatusOK, postWithXFF("10.0.0.2"))
	require.Equal(t, http.StatusTooManyRequests, postWithXFF("203.0.113.99"))
}

func TestEnquiryLogsDespiteSMTPFailure(t *testing.T) {
	logPath := filepath.Join(t.TempDir(), "enquiries.jsonl")
	cfg := serverConfig{
		EnquiryLogPath:   logPath,
		MinFillSeconds:   0,
		SMTPHost:         "127.0.0.1",
		SMTPPort:         "1",
		EnquiryTo:          "host@example.com",
		EnquiryFrom:        "noreply@example.com",
		EnquiryRecipients:  []string{"host@example.com"},
		SMTPDialTimeout:  50 * time.Millisecond,
		SMTPTotalTimeout: 100 * time.Millisecond,
	}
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
	time.Sleep(150 * time.Millisecond)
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