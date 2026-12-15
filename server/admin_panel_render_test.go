package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestAdminPanelPaginationEndsHTML(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	now := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	for i := 1; i <= 13; i++ {
		r := baseRes(fmt.Sprintf("enq_pager%016d", i))
		r.Name = fmt.Sprintf("Pager Guest %02d", i)
		r.Contact = fmt.Sprintf("pager%d.fake@example.test", i)
		r.ReceivedAt = now.Add(time.Duration(i) * time.Hour)
		seedRes(t, store, r)
	}
	cookie := loginAdmin(t, e)
	req := adminRequest(http.MethodGet, "/admin")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	require.True(t, strings.HasSuffix(strings.TrimSpace(body), "</html>"), "panel HTML should end with </html>")
	require.Contains(t, body, "page=2")
	require.Contains(t, body, "fonts.googleapis.com/css2?family=Onest")
}