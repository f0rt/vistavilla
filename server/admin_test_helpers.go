package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"github.com/stretchr/testify/require"
)

const testSessionSecret = "01234567890123456789012345678901"

func newAdminTestEcho(t *testing.T) (*echo.Echo, *adminRuntime, *fakeMailer, *reservationStore) {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("ADMIN_HOST", "admin.test")
	t.Setenv("SESSION_SECRET", testSessionSecret)
	t.Setenv("ADMIN_ALLOWED_EMAILS", "admin@example.com")
	t.Setenv("ADMIN_TEST_LOGIN", "1")
	t.Setenv("ADMIN_ACTIONS_ENABLED", "1")
	t.Setenv("ADMIN_UNDO_HOLD", "50ms")
	t.Setenv("RESERVATIONS_PATH", filepath.Join(dir, "reservations.json"))
	t.Setenv("NEWSLETTER_LOG_PATH", filepath.Join(dir, "newsletter.jsonl"))
	t.Setenv("BACKUP_DIR", filepath.Join(dir, "backups"))
	t.Setenv("GOOGLE_CLIENT_ID", "")
	os.Unsetenv("GOOGLE_CLIENT_SECRET")

	cfg := loadConfig()
	adminCfg := loadAdminConfig()
	require.True(t, adminCfg.Enabled)
	require.True(t, adminCfg.ActionsEnabled)

	backup := newBackupManager(adminCfg.BackupDir, filepath.Join(dir, "backup_status.json"), adminCfg.BackupKeep)
	store := newReservationStore(adminCfg.ReservationsPath, func() {
		backup.afterReservationWrite(adminCfg.ReservationsPath)
	})
	require.NoError(t, store.load())

	fake := &fakeMailer{}
	now := time.Now().UTC()
	art := newAdminRuntime(cfg, adminCfg, store, backup, fake, nil)
	art.now = func() time.Time { return now }
	art.admin.UndoHold = 50 * time.Millisecond
	stats := newStatsStore(filepath.Join(dir, "stats.json"))
	art.stats = stats

	e := echo.New()
	e.Use(middleware.BodyLimit("64K"))
	e.Use(hostGateMiddleware(adminCfg))
	e.Use(adminHostOnlyMiddleware(adminCfg))
	e.Use(noindexMiddleware())
	oauthLim := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: newIPRateStore(100, time.Minute),
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.String(http.StatusTooManyRequests, "rate limit exceeded")
		},
	})
	registerAdminRoutes(e, art, oauthLim)
	e.GET("/healthz", func(c echo.Context) error {
		if adminCfg.hostMatches(c.Request().Host) {
			return c.NoContent(http.StatusNoContent)
		}
		return c.NoContent(http.StatusOK)
	})
	api := e.Group("/api")
	api.POST("/enquiry", handleEnquiryStats(cfg, store, stats))
	api.POST("/newsletter", handleNewsletter(cfg))
	api.GET("/promo", handlePromoAPI(cfg.BookingPromo))
	api.GET("/config", handleConfigAPI(cfg.BookingRules))
	api.GET("/availability", handleAvailabilityAPI(store))
	api.POST("/stats", handleStats(stats, adminCfg, newIPRateStore(1000, time.Minute)))

	return e, art, fake, store
}

func (a *adminRuntime) setNow(t time.Time) {
	a.now = func() time.Time { return t }
}

func adminRequest(method, path string, body ...string) *http.Request {
	var req *http.Request
	if len(body) > 0 {
		req = httptest.NewRequest(method, path, strings.NewReader(body[0]))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationForm)
	} else {
		req = httptest.NewRequest(method, path, nil)
	}
	req.Host = "admin.test"
	return req
}

func publicRequest(method, path string) *http.Request {
	req := httptest.NewRequest(method, path, nil)
	req.Host = "vistavilla.test"
	return req
}

func loginAdmin(t *testing.T, e *echo.Echo) *http.Cookie {
	t.Helper()
	req := adminRequest(http.MethodPost, "/auth/test-login", "email=admin@example.com")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code)
	var sess *http.Cookie
	for _, c := range rec.Result().Cookies() {
		if c.Name == cookieSession {
			sess = c
		}
	}
	require.NotNil(t, sess)
	return sess
}

func getAdminHTML(t *testing.T, e *echo.Echo, cookie *http.Cookie, path string) string {
	t.Helper()
	req := adminRequest(http.MethodGet, path)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec.Body.String()
}

func extractCSRF(t *testing.T, html string) string {
	t.Helper()
	i := strings.Index(html, `name="csrf" value="`)
	require.Greater(t, i, 0)
	html = html[i+len(`name="csrf" value="`):]
	j := strings.Index(html, `"`)
	require.Greater(t, j, 0)
	return html[:j]
}
