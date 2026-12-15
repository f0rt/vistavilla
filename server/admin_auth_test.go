package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestAdminRoutes404OnPublicHost(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	cookie := loginAdmin(t, e)
	for _, path := range []string{"/admin", "/auth/login", "/api/admin/reservations"} {
		req := publicRequest(http.MethodGet, path)
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		require.Equal(t, http.StatusNotFound, rec.Code, path)
	}
}

func TestAdminSharedAssetAllowlist(t *testing.T) {
	require.True(t, adminSharedAsset("/css/styles.css"))
	require.True(t, adminSharedAsset("/img/logo-gold.png"))
	require.True(t, adminSharedAsset("/img/logo-espresso.png"))
	require.False(t, adminSharedAsset("/img/logo-other.png"))
	require.False(t, adminSharedAsset("/js/app.js"))
}

func TestAdminHostBlocksNonPanelPaths(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	for _, path := range []string{"/", "/js/app.js", "/api/config", "/img/other.png"} {
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, adminRequest(http.MethodGet, path))
		require.Equal(t, http.StatusNotFound, rec.Code, path)
	}
}

func TestAdminHostDoesNotServePublicSite(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	for _, path := range []string{"/", "/api/config"} {
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, adminRequest(http.MethodGet, path))
		require.Equal(t, http.StatusNotFound, rec.Code)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, adminRequest(http.MethodGet, "/healthz"))
	require.Equal(t, http.StatusNoContent, rec.Code)
}

func TestAdminAPIRequiresSession(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, adminRequest(http.MethodGet, "/api/admin/reservations"))
	require.Equal(t, http.StatusUnauthorized, rec.Code)
	var m map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m))
	require.Contains(t, strings.ToLower(m["error"]), "authentication required")
	cookie := loginAdmin(t, e)
	rec = httptest.NewRecorder()
	req := adminRequest(http.MethodGet, "/api/admin/reservations")
	req.AddCookie(cookie)
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Body.String(), "[")
}

func TestCSRFRequiredOnPost(t *testing.T) {
	e, _, fake, store := newAdminTestEcho(t)
	seedRes(t, store, baseRes("enq_6666666666666666"))
	cookie := loginAdmin(t, e)
	req := adminRequest(http.MethodPost, "/admin/reservations/enq_6666666666666666/confirm",
		"version=1&reply_text=x&confirm=email_approve")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusForbidden, rec.Code)
	require.Equal(t, 0, fake.count())
}

func TestNoindexHeader(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, adminRequest(http.MethodGet, "/auth/login"))
	require.Contains(t, rec.Header().Get("X-Robots-Tag"), "noindex")
	require.Contains(t, rec.Body.String(), "noindex")
	cookie := loginAdmin(t, e)
	rec = httptest.NewRecorder()
	req := adminRequest(http.MethodGet, "/admin")
	req.AddCookie(cookie)
	e.ServeHTTP(rec, req)
	require.Contains(t, rec.Header().Get("X-Robots-Tag"), "noindex")
	require.Contains(t, rec.Body.String(), "noindex")
}

func TestSessionCookieFlags(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	cookie := loginAdmin(t, e)
	require.Equal(t, cookieSession, cookie.Name)
	require.True(t, cookie.HttpOnly)
	require.Equal(t, http.SameSiteLaxMode, cookie.SameSite)
	require.False(t, cookie.Secure)
}

func TestSecureCookieIgnoredFromUntrustedProxy(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	req := adminRequest(http.MethodPost, "/auth/test-login", "email=admin@example.com")
	req.Header.Set("X-Forwarded-Proto", "https")
	req.RemoteAddr = "203.0.113.5:443"
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	var sess *http.Cookie
	for _, c := range rec.Result().Cookies() {
		if c.Name == cookieSession {
			sess = c
		}
	}
	require.NotNil(t, sess)
	require.False(t, sess.Secure)
}