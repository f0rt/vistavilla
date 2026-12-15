package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestOverlapRecheckedAgainBeforeSend(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	idA := "enq_aaaaaaaaaaaaaaaa"
	idB := "enq_bbbbbbbbbbbbbbbb"
	a := baseRes(idA)
	a.Checkin = "2027-01-12"
	a.Checkout = "2027-01-15"
	seedRes(t, store, a)
	r := baseRes(idB)
	r.Checkin = "2027-01-12"
	r.Checkout = "2027-01-15"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	flowConfirm(t, e, cookie, idA)
	require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
		i, _ := docFind(doc, idB)
		doc.Reservations[i].Status = "approved"
		return nil
	}))
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	got, _ := store.get(idA)
	require.Equal(t, "received", got.Status)
	require.Equal(t, 0, fake.count())
}

func TestDenyDoesNotBlockDates(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	denied := baseRes("enq_cccccccccccccccc")
	denied.Status = "declined"
	seedRes(t, store, denied)
	id := "enq_dddddddddddddddd"
	seedRes(t, store, baseRes(id))
	cookie := loginAdmin(t, e)
	flowConfirm(t, e, cookie, id)
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	got, _ := store.get(id)
	require.Equal(t, "approved", got.Status)
	require.Equal(t, 1, fake.count())
}

func TestNewDoesNotBlockDates(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	idA := "enq_eeeeeeeeeeeeeeee"
	idB := "enq_ffffffffffffffff"
	seedRes(t, store, baseRes(idA))
	seedRes(t, store, baseRes(idB))
	cookie := loginAdmin(t, e)
	flowConfirm(t, e, cookie, idA)
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	require.Equal(t, 1, fake.count())
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+idB)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=1&reply_text=Second&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+idB+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+idB)
	csrf = extractCSRF(t, html)
	form = "csrf=" + csrf + "&version=2&draft_action=approve&confirm=primary"
	req = adminRequest(http.MethodPost, "/admin/reservations/"+idB+"/confirm", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusConflict, rec.Code)
	require.Contains(t, strings.ToLower(rec.Body.String()), "overlap")
}

func TestOAuthStateMismatch(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	req := adminRequest(http.MethodGet, "/auth/callback?state=wrong&code=x")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code)
	require.Contains(t, rec.Header().Get("Location"), "/auth/login")
}