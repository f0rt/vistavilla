package main

import (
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

func newGoogleOAuthTestEcho(t *testing.T, fake *httptest.Server) *echo.Echo {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("ADMIN_HOST", "admin.test")
	t.Setenv("SESSION_SECRET", testSessionSecret)
	t.Setenv("ADMIN_ALLOWED_EMAILS", "admin@example.com")
	os.Unsetenv("ADMIN_TEST_LOGIN")
	t.Setenv("RESERVATIONS_PATH", filepath.Join(dir, "reservations.json"))
	t.Setenv("NEWSLETTER_LOG_PATH", filepath.Join(dir, "newsletter.jsonl"))
	t.Setenv("BACKUP_DIR", filepath.Join(dir, "backups"))
	t.Setenv("GOOGLE_CLIENT_ID", "test-client-id")
	t.Setenv("GOOGLE_CLIENT_SECRET", "test-secret")
	t.Setenv("ADMIN_PUBLIC_URL", "http://admin.test")

	cfg := loadConfig()
	adminCfg := loadAdminConfig()
	require.True(t, adminCfg.Enabled)
	adminCfg.GoogleTokenURL = fake.URL + "/token"
	adminCfg.GoogleUserURL = fake.URL + "/userinfo"

	backup := newBackupManager(adminCfg.BackupDir, filepath.Join(dir, "backup_status.json"), adminCfg.BackupKeep)
	store := newReservationStore(adminCfg.ReservationsPath, func() {
		backup.afterReservationWrite(adminCfg.ReservationsPath)
	})
	require.NoError(t, store.load())

	art := newAdminRuntime(cfg, adminCfg, store, backup, &fakeMailer{}, nil)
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
	return e
}

func TestAllowlistRejectsUnknownAndUnverified(t *testing.T) {
	var lastUser googleUserInfo
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/token":
			_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "fake-token"})
		case r.URL.Path == "/userinfo":
			_ = json.NewEncoder(w).Encode(lastUser)
		default:
			http.NotFound(w, r)
		}
	}))
	defer fake.Close()

	e := newGoogleOAuthTestEcho(t, fake)

	doCallback := func() *http.Cookie {
		req := adminRequest(http.MethodGet, "/auth/google")
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		require.Equal(t, http.StatusFound, rec.Code)
		var stateCookie *http.Cookie
		for _, c := range rec.Result().Cookies() {
			if c.Name == cookieOAuth {
				stateCookie = c
			}
		}
		require.NotNil(t, stateCookie)

		req = adminRequest(http.MethodGet, "/auth/callback?code=fake-code&state="+stateCookie.Value)
		req.AddCookie(stateCookie)
		rec = httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		var sess *http.Cookie
		for _, c := range rec.Result().Cookies() {
			if c.Name == cookieSession {
				sess = c
			}
		}
		return sess
	}

	lastUser = googleUserInfo{Email: "admin@example.com", VerifiedEmail: false, Name: "Admin"}
	require.Nil(t, doCallback())

	lastUser = googleUserInfo{Email: "stranger@example.com", VerifiedEmail: true, Name: "X"}
	require.Nil(t, doCallback())

	lastUser = googleUserInfo{Email: "Admin@Example.com", VerifiedEmail: true, Name: "Admin"}
	require.NotNil(t, doCallback())
}