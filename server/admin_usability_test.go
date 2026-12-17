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
	csrf := extractCSRF(t, getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id))
	form := "csrf=" + csrf + "&version=1&reply_text=" + urlQueryBody(denyT) + "&draft_action=deny"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	confirmHTML := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.NotContains(t, confirmHTML, "Your stay at Vista Villa is confirmed")
	require.Contains(t, confirmHTML, "We cannot confirm")
	require.Contains(t, confirmHTML, "Deny and send this reply")
}

func TestEditedApproveThenDenySendsDenyTemplateCRLF(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	id := "enq_eeeeeeeeeeeeeeee"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	approveT, _ := renderReplyTemplate("en", "approve", r)
	custom := strings.ReplaceAll(approveT, "confirmed", "CONFIRMED-EDIT") + "\r\nExtra line\r\n"
	cookie := loginAdmin(t, e)
	flowPreviewWithAction(t, e, cookie, id, custom, "approve")
	got, _ := store.get(id)
	require.Contains(t, got.DraftApprove, "CONFIRMED-EDIT")
	approveCRLF := strings.ReplaceAll(custom, "\n", "\r\n")
	reqBack := adminRequest(http.MethodGet, "/admin/legacy/reservations/"+id+"?back=1")
	reqBack.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), reqBack)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	denyForm := "csrf=" + csrf + "&version=" + ver + "&reply_text=" + urlQueryBodyCRLF(approveCRLF) + "&draft_action=deny"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", denyForm)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "We cannot confirm")
	require.NotContains(t, html, "CONFIRMED-EDIT")
	require.NotContains(t, html, "your stay is confirmed")
	csrf = extractCSRF(t, html)
	ver = extractVer(t, html)
	cform := "csrf=" + csrf + "&version=" + ver + "&draft_action=deny&confirm=primary"
	req = adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", cform)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	art.setNow(time.Now().UTC().Add(80 * time.Millisecond))
	art.processDueSends(art.nowTime())
	got, _ = store.get(id)
	require.Equal(t, "declined", got.Status)
	require.Equal(t, 1, fake.count())
	require.Contains(t, strings.ToLower(got.Decision.ReplyText), "we cannot confirm")
	require.NotContains(t, got.Decision.ReplyText, "CONFIRMED-EDIT")
}

func TestTamperedDenyDraftRejectedAtConfirm(t *testing.T) {
	e, _, fake, store := newAdminTestEcho(t)
	id := "enq_aaaaaaaa11111112"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	approveT, _ := renderReplyTemplate("en", "approve", r)
	cookie := loginAdmin(t, e)
	flowPreviewWithAction(t, e, cookie, id, "", "deny")
	_ = store.mutate(func(doc *reservationsDoc) error {
		for i := range doc.Reservations {
			if doc.Reservations[i].ID == id {
				doc.Reservations[i].DraftDeny = approveT
				return nil
			}
		}
		return nil
	})
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&draft_action=deny&confirm=primary"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
	require.Contains(t, rec.Body.String(), "Wrong reply template")
	require.Contains(t, rec.Body.String(), "Reset to the deny template")
	require.Equal(t, 0, fake.count())
}

func TestPhoneRecordDenyInsteadUsesDenyDraft(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	id := "enq_bbbbbbbb22222223"
	r := baseRes(id)
	r.Contact = "guest@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	flowPreviewWithAction(t, e, cookie, id, "", "deny")
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&draft_action=deny&confirm=phone_instead"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	art.setNow(time.Now().UTC().Add(80 * time.Millisecond))
	art.processDueSends(art.nowTime())
	got, _ := store.get(id)
	require.Equal(t, "declined", got.Status)
	require.Equal(t, "phone", got.Decision.ReplyChannel)
	require.Contains(t, got.Decision.ReplyText, "We cannot confirm")
	require.Equal(t, 0, fake.count())
}

func TestApprovePreviewWithCRLFBody(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	id := "enq_bbbbccccddddeeee"
	r := baseRes(id)
	r.Contact = "approve-crlf@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	approveT, _ := renderReplyTemplate("en", "approve", r)
	approveCRLF := strings.ReplaceAll(approveT, "\n", "\r\n")
	cookie := loginAdmin(t, e)
	form := "csrf=" + extractCSRF(t, getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)) +
		"&version=1&reply_text=" + urlQueryBodyCRLF(approveCRLF) + "&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "Your stay at Vista Villa is confirmed")
}

func TestDenyPreviewWithCRLFBody(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	id := "enq_aabbccccddddeeee"
	r := baseRes(id)
	r.Contact = "crlf@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	approveT, _ := renderReplyTemplate("en", "approve", r)
	approveCRLF := strings.ReplaceAll(approveT, "\n", "\r\n")
	cookie := loginAdmin(t, e)
	form := "csrf=" + extractCSRF(t, getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)) +
		"&version=1&reply_text=" + urlQueryBodyCRLF(approveCRLF) + "&draft_action=deny"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "We cannot confirm")
}

func TestPhoneConfirmRecordsPhoneChannel(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	id := "enq_ffff111166666666"
	r := baseRes(id)
	r.Contact = "+359 88 000 000"
	r.ContactKind = "phone"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	flowPreviewWithAction(t, e, cookie, id, "", "approve")
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "Approve — record reply by phone")
	require.NotContains(t, html, "Approve and send this reply")
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&draft_action=approve&reply_text=&confirm=primary"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	got, _ := store.get(id)
	require.Equal(t, "phone", got.Decision.ReplyChannel)
	require.Equal(t, "not_applicable", got.Decision.Delivery)
	require.Equal(t, 0, fake.count())
}

func TestOverlapConfirmStepShowsOverride(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	a := baseRes("enq_00000000aaaaaaa1")
	a.Status = "approved"
	a.Checkin = "2027-01-10"
	a.Checkout = "2027-01-13"
	b := baseRes("enq_00000000bbbbbbb2")
	b.Contact = "overlap@example.com"
	b.ContactKind = "email"
	b.Checkin = "2027-01-14"
	b.Checkout = "2027-01-17"
	seedRes(t, store, a)
	seedRes(t, store, b)
	cookie := loginAdmin(t, e)
	flowPreviewApprove(t, e, cookie, b.ID)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+b.ID)
	require.Contains(t, html, "Confirm")
	require.Contains(t, html, "override_buffer")
	require.Contains(t, html, "explicit override from the admin")
	require.Contains(t, html, "gap day")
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
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "The reply was not sent")
	require.Contains(t, html, "guest has not been told")
	require.Contains(t, html, "Try sending again")
	require.Contains(t, html, "I replied by phone")
	require.Contains(t, html, "Reply not sent")
	require.NotContains(t, html, "Still not sent")
	require.Contains(t, html, "<details")
	got, _ := store.get(id)
	require.True(t, got.Decision.Unresolved)
}

func TestRetryFailureShowsStillNotSent(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	fake.err = errSMTPTest
	id := "enq_a1a2a3a4b5b6c7d8"
	r := baseRes(id)
	r.Contact = "retry@example.com"
	r.ContactKind = "email"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	flowConfirmEmail(t, e, cookie, id, "Retry body", "approve")
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/retry-send", "csrf="+csrf+"&version="+ver)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "Still not sent")
	require.Contains(t, html, "last attempt")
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
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+b.ID)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=2&draft_action=approve&confirm=primary"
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
	list := getAdminHTML(t, e, cookie, "/admin/legacy?status=received")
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
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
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
				doc.Reservations[i].DraftApprove = text
				return nil
			}
		}
		return nil
	})
	req := adminRequest(http.MethodGet, "/admin/legacy/reservations/"+id+"?back=1")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, text)
}

func urlQueryBody(s string) string {
	return strings.ReplaceAll(strings.TrimSpace(s), "\n", "%0A")
}

func urlQueryBodyCRLF(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(s), "\r\n", "%0D%0A"), "\n", "%0D%0A")
}

func flowConfirmEmail(t *testing.T, e *echo.Echo, cookie *http.Cookie, id, reply, action string) {
	t.Helper()
	flowPreviewWithAction(t, e, cookie, id, reply, action)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&draft_action=" + action + "&confirm=primary"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
}

func flowPreviewWithAction(t *testing.T, e *echo.Echo, cookie *http.Cookie, id, reply, action string) {
	t.Helper()
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&draft_action=" + action
	if draftActionNorm(action) == "approve" && strings.TrimSpace(reply) != "" {
		form += "&reply_text=" + urlQueryBody(reply)
	}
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

func TestLegacyDetailOverlapPanelListsClashes(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	now := mustSofia(t, 2027, 1, 1)
	art.setNow(now.UTC())
	seedRes(t, store, reservation{
		ID: "enq_a1a1a1a1a1a1a1a1", Status: "approved",
		Checkin: "2027-01-10", Checkout: "2027-01-14", Name: "Alpha",
		Contact: "a@example.test", ContactKind: "email", Nights: 4,
	})
	id := "enq_c3c3c3c3c3c3c3c3"
	seedRes(t, store, reservation{
		ID: id, Status: "received", Checkin: "2027-01-14", Checkout: "2027-01-17",
		Name: "Gap Guest", Contact: "c@example.test", ContactKind: "email", Nights: 3,
		DraftStep: "confirm", DraftAction: "approve", Version: 1,
	})
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "overlap-panel")
	require.Contains(t, html, "gap day")
	require.Contains(t, html, "Earliest check-in without clash")
	require.Contains(t, html, `name="override_buffer"`)
}