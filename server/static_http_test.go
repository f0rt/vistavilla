package main

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

func newStaticRouter(t *testing.T) *echo.Echo {
	t.Helper()
	root, err := filepath.Abs("..")
	require.NoError(t, err)
	e := echo.New()
	e.GET("/*", func(c echo.Context) error {
		if strings.HasPrefix(c.Request().URL.Path, "/api/") {
			return serveNotFound(c)
		}
		return staticFile(root, c)
	})
	return e
}

func TestNonexistentPage404HTML(t *testing.T) {
	e := newStaticRouter(t)
	req := httptest.NewRequest(http.MethodGet, "/this-page-does-not-exist-qa", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusNotFound, rec.Code)
	require.Contains(t, rec.Header().Get("Content-Type"), "text/html")
	body := rec.Body.String()
	require.Contains(t, body, "404")
	require.Contains(t, body, `href="/"`)
	require.Contains(t, body, "не е намерена")
	require.Contains(t, body, "does not exist")
}

func TestAPIGet404JSON(t *testing.T) {
	e := newStaticRouter(t)
	req := httptest.NewRequest(http.MethodGet, "/api/enquiry", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusNotFound, rec.Code)
	require.Contains(t, rec.Header().Get("Content-Type"), "application/json")
}