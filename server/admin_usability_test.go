package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

func TestDenyPreviewUsesDenyTemplateNotApprove(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	id := "enq_dddddddddddddddd"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	denyT, err := renderReplyTemplate("en", "deny", r)
	require.NoError(t, err)
	csrf := extractCSRF(t, getAdminHTML(t, e, cookie, "/admin/reservations/"+id))
	form := "csrf=" + csrf + "&version=1&reply_text=" + urlQueryBody(denyT) + "&draft_action=deny"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	confirmHTML := getAdminHTML(t, e, cookie, "/admin/reservations/"+id)
	require.NotContains(t, confirmHTML, "Your stay at Vista Villa is confirmed")
	require.Contains(t, confirmHTML, "We cannot confirm")
	require.Contains(t, confirmHTML, "Deny and send this reply")
}

func TestDenyActionRejectedIfApproveTemplateOnConfirm(t *testing.T) {
	e, _, fake, store := newAdminTestEcho(t)
	id := "enq_eeeeeeeeeeeeeeee"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	approveT, _ := renderReplyTemplate("en", "approve", r)
	require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
		for i := range doc.Reservations {
			if doc.Reservations[i].ID == id {
				doc.Reservations[i].DraftReply = approveT
				doc.Reservations[i].DraftAction = "deny"
				doc.Reservations[i].DraftStep = "confirm"
				doc.Reservations[i].Version = 2
				return nil
			}
		}
		return nil
	}))
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/reservations/"+id)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=2&draft_action=deny&reply_text=" + urlQueryBody(approveT) + "&confirm=primary"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
	require.Contains(t, rec.Body.String(), "viewport")
	require.Equal(t, 0, fake.count())
}

func TestNotSentShowsPlainLanguageAndRetry(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	fake.err = errSMTPTest
	id := "enq_ffffffff11111111"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	flowConfirmEmail(t, e, cookie, id, "Hello guest", "approve")
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	html := getAdminHTML(t, e, cookie, "/admin/reservations/"+id)
	require.Contains(t, html, "The reply was not sent")
	require.Contains(t, html, "guest has not been told")
	require.Contains(t, html, "Try sending again")
	require.Contains(t, html, "I replied by phone")
	require.Contains(t, html, "Reply not sent")
	require.Contains(t, html, "<details")
	got, _ := store.get(id)
	require.True(t, got.Decision.Unresolved)
}

func TestOverlapBlockRendersAdminLayout(t *testing.T) {
	e, _, fake, store := newAdminTestEcho(t)
	a := baseRes("enq_aaaa111111111111")
	a.Status = "approved"
	a.Checkin = "2027-01-10"
	a.Checkout = "2027-01-13"
	b := baseRes("enq_bbbb222222222222")
	b.Contact = "guest@example.com"
	b.ContactKind = "email"
	b.Checkin = "2027-01-12"
	b.Checkout = "2027-01-15"
	seedRes(t, store, a)
	seedRes(t, store, b)
	cookie := loginAdmin(t, e)
	flowPreviewApprove(t, e, cookie, b.ID)
	html := getAdminHTML(t, e, cookie, "/admin/reservations/"+b.ID)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=2&draft_action=approve&reply_text=Hi&confirm=primary"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+b.ID+"/confirm", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusConflict, rec.Code)
	body := rec.Body.String()
	require.Contains(t, body, "viewport")
	require.Contains(t, body, b.Name)
	require.Contains(t, body, "10.01.2027")
	require.Equal(t, 0, fake.count())
	list := getAdminHTML(t, e, cookie, "/admin?status=new")
	require.Contains(t, list, "Overlap")
}

func TestApprovedDetailShowsSummaryAndReply(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	id := "enq_cccc333333333333"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	body := "Approved stay summary reply UNIQUE-BODY"
	flowConfirmEmail(t, e, cookie, id, body, "approve")
	art.setNow(time.Now().UTC().Add(80 * time.Millisecond))
	art.processDueSends(art.nowTime())
	html := getAdminHTML(t, e, cookie, "/admin/reservations/"+id)
	require.Contains(t, html, "Final reply")
	require.Contains(t, html, "UNIQUE-BODY")
	require.Contains(t, html, "3 nights")
	require.Contains(t, html, "guest@example.com")
	require.Contains(t, html, "Approved")
}

func TestBackKeepsDraftText(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	id := "enq_dddd444444444444"
	seedRes(t, store, baseRes(id))
	cookie := loginAdmin(t, e)
	text := "My edited draft keeps here"
	flowPreviewApprove(t, e, cookie, id)
	_ = store.mutate(func(doc *reservationsDoc) error {
		for i := range doc.Reservations {
			if doc.Reservations[i].ID == id {
				doc.Reservations[i].DraftReply = text
				return nil
			}
		}
		return nil
	})
	req := adminRequest(http.MethodGet, "/admin/reservations/"+id+"?back=1")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	html := getAdminHTML(t, e, cookie, "/admin/reservations/"+id)
	require.Contains(t, html, text)
}

func urlQueryBody(s string) string {
	return strings.ReplaceAll(strings.TrimSpace(s), "\n", "%0A")
}

func flowConfirmEmail(t *testing.T, e *echo.Echo, cookie *http.Cookie, id, reply, action string) {
	t.Helper()
	flowPreviewWithAction(t, e, cookie, id, reply, action)
	html := getAdminHTML(t, e, cookie, "/admin/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&draft_action=" + action + "&reply_text=" + urlQueryBody(reply) + "&confirm=primary"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
}

func flowPreviewWithAction(t *testing.T, e *echo.Echo, cookie *http.Cookie, id, reply, action string) {
	t.Helper()
	html := getAdminHTML(t, e, cookie, "/admin/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&reply_text=" + urlQueryBody(reply) + "&draft_action=" + action
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
}

func flowPreviewApprove(t *testing.T, e *echo.Echo, cookie *http.Cookie, id string) {
	flowPreviewWithAction(t, e, cookie, id, "Test reply", "approve")
}

func extractVer(t *testing.T, html string) string {
	t.Helper()
	i := strings.Index(html, `name="version" value="`)
	require.Greater(t, i, 0)
	html = html[i+len(`name="version" value="`):]
	j := strings.Index(html, `"`)
	return html[:j]
}

var errSMTPTest = errors.New("dial refused")