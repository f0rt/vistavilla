package main

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestLateUndoRendersAdminMessage(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	id := "enq_cccccccc33333334"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	flowConfirmEmail(t, e, cookie, id, "Late undo test body", "approve")
	art.setNow(time.Now().UTC().Add(80 * time.Millisecond))
	art.processDueSends(art.nowTime())
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.NotContains(t, html, "undo-panel")
	got, _ := store.get(id)
	require.NotNil(t, got.Decision)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=" + strconv.Itoa(got.Version) + "&pending_token=invalid-token"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/undo", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusConflict, rec.Code)
	body := rec.Body.String()
	require.Contains(t, body, "viewport")
	require.Contains(t, body, "Too late to undo")
	require.Contains(t, body, "already sent")
	require.Contains(t, body, "/admin/reservations/"+id)
}