package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

func seedRes(t *testing.T, store *reservationStore, r reservation) {
	t.Helper()
	require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
		doc.Reservations = append(doc.Reservations, r)
		return nil
	}))
}

func baseRes(id string) reservation {
	return reservation{
		ID: id, Version: 1, ReceivedAt: time.Now().UTC(), Status: "received",
		Name: "Guest", Contact: "guest@example.com", ContactKind: "email",
		Checkin: "2027-04-10", Checkout: "2027-04-13", Nights: 3,
		Adults: 2, Children: 0,
		TotalEurText: "900.00", Lang: "en",
		History: []historyEntry{{At: time.Now().UTC(), Action: "received"}},
	}
}

func TestHoldThenSendRecordsSMTPOK(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	id := "enq_cccccccccccccccc"
	seedRes(t, store, baseRes(id))
	cookie := loginAdmin(t, e)
	flowConfirm(t, e, cookie, id)
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	got, _ := store.get(id)
	require.Equal(t, "approved", got.Status)
	require.Equal(t, "sent", got.Decision.Delivery)
	require.Equal(t, 1, fake.count())
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "Sent")
	require.NotContains(t, html, "Approve and send this reply")
}

func flowConfirm(t *testing.T, e *echo.Echo, cookie *http.Cookie, id string) {
	t.Helper()
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	ver := extractVer(t, html)
	form := "csrf=" + csrf + "&version=" + ver + "&reply_text=Confirmed+stay&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code, rec.Body.String())
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf = extractCSRF(t, html)
	ver = extractVer(t, html)
	form = "csrf=" + csrf + "&version=" + ver + "&draft_action=approve&confirm=primary"
	req = adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code, rec.Body.String())
}

func TestConfirmThenUndoSendsNothing(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	id := "enq_dddddddddddddddd"
	seedRes(t, store, baseRes(id))
	cookie := loginAdmin(t, e)
	flowConfirm(t, e, cookie, id)
	got, _ := store.get(id)
	require.NotNil(t, got.Pending)
	sendAfter := got.Pending.SendAfter
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/undo",
		"csrf="+extractCSRF(t, getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id))+
			"&version=3&pending_token="+got.Pending.Token)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	require.Equal(t, 0, fake.count())
	art.setNow(sendAfter.Add(time.Second))
	art.processDueSends(sendAfter.Add(time.Second))
	require.Equal(t, 0, fake.count())
}

func TestSMTPFailureRecordsNotSent(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	fake.err = errors.New("dial refused")
	id := "enq_eeeeeeeeeeeeeeee"
	seedRes(t, store, baseRes(id))
	cookie := loginAdmin(t, e)
	flowConfirm(t, e, cookie, id)
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	got, _ := store.get(id)
	require.Equal(t, "approved", got.Status)
	require.Equal(t, "not_sent", got.Decision.Delivery)
	require.Contains(t, got.Decision.DeliveryDetail, "dial refused")
	require.Equal(t, 1, fake.count())
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "The reply was not sent")
}

func TestEnquiryPhoneContactAdminApproveFlow(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	art.now = nil
	art.admin.UndoHold = 200 * time.Millisecond
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Phone Guest", "contact": "+359 00 000 000", "adults": 2, "children": 0,
		"checkin": "2027-09-10", "checkout": "2027-09-13", "nights": 3, "total": 900,
		"lang": "en", "form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Host = "vistavilla.test"
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	var id string
	store.mu.Lock()
	require.Len(t, store.doc.Reservations, 1)
	id = store.doc.Reservations[0].ID
	store.mu.Unlock()

	cookie := loginAdmin(t, e)
	flowConfirmPhone(t, e, cookie, id)
	time.Sleep(300 * time.Millisecond)
	getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	got, _ := store.get(id)
	require.Equal(t, "approved", got.Status)
	require.Equal(t, "not_applicable", got.Decision.Delivery)
	require.Equal(t, 0, fake.count())
}

func TestPhoneApproveCompletesAfterUndoHoldRealClock(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	art.now = nil
	id := "enq_cccccccccccccccc"
	r := baseRes(id)
	r.Contact = "+359 00 000 000"
	r.ContactKind = "phone"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	flowConfirmPhone(t, e, cookie, id)
	time.Sleep(120 * time.Millisecond)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	got, _ := store.get(id)
	require.Equal(t, "approved", got.Status)
	require.NotNil(t, got.Decision)
	require.Equal(t, "not_applicable", got.Decision.Delivery)
	require.Equal(t, 0, fake.count())
	require.Contains(t, html, "Reply recorded by phone")
}

func TestPhoneOnlySendsNothing(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	id := "enq_ffffffffffffffff"
	r := baseRes(id)
	r.Contact = "+359 00 000 000"
	r.ContactKind = "phone"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	detail := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, detail, "Continue to confirm (approve)")
	flowConfirmPhone(t, e, cookie, id)
	now := time.Now().UTC().Add(80 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	require.Equal(t, 0, fake.count())
	got, _ := store.get(id)
	require.Equal(t, "not_applicable", got.Decision.Delivery)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "Reply recorded by phone")
}

func flowConfirmPhone(t *testing.T, e *echo.Echo, cookie *http.Cookie, id string) {
	t.Helper()
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=1&reply_text=Phone+note&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf = extractCSRF(t, html)
	form = "csrf=" + csrf + "&version=2&draft_action=approve&confirm=primary"
	req = adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
}

func TestButtonsUseExactBilingualLabels(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	id := "enq_1111111111111111"
	seedRes(t, store, baseRes(id))
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "Continue to confirm (approve)")
	require.Contains(t, html, "Continue to confirm (deny)")
}

func TestConfirmPageShowsFullReply(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	id := "enq_2222222222222222"
	seedRes(t, store, baseRes(id))
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	sentence := "UNIQUE-REPLY-SENTENCE"
	form := "csrf=" + csrf + "&version=1&reply_text=" + sentence + "&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, sentence)
	require.Contains(t, html, "Guest")
}

func TestListNewFirstAndFilters(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	t1 := time.Now().UTC().Add(-2 * time.Hour)
	t2 := time.Now().UTC().Add(-1 * time.Hour)
	seedRes(t, store, reservation{ID: "enq_3333333333333331", Version: 1, ReceivedAt: t1, Status: "received", Name: "Older", TotalEurText: "1", Nights: 1, Checkin: "2027-05-01", Checkout: "2027-05-02", History: []historyEntry{{At: t1, Action: "received"}}})
	seedRes(t, store, reservation{ID: "enq_3333333333333332", Version: 1, ReceivedAt: t2, Status: "received", Name: "Newer", TotalEurText: "2", Nights: 2, Checkin: "2027-05-03", Checkout: "2027-05-05", History: []historyEntry{{At: t2, Action: "received"}}})
	seedRes(t, store, reservation{ID: "enq_3333333333333333", Version: 1, ReceivedAt: t2, Status: "approved", Name: "ApprovedOne", TotalEurText: "3", Nights: 1, History: []historyEntry{{At: t2, Action: "received"}}})
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin?state=awaiting_approval")
	require.Contains(t, html, "Older")
	require.Contains(t, html, "Newer")
	require.NotContains(t, html, "ApprovedOne")
	require.Less(t, strings.Index(html, "Newer"), strings.Index(html, "Older"))
	html = getAdminHTML(t, e, cookie, "/admin/legacy?status=approved")
	require.Contains(t, html, "ApprovedOne")
	html = getAdminHTML(t, e, cookie, "/admin/legacy?status=declined")
	require.Contains(t, html, "Nothing in this list.")
}

func TestApproveBlockedWhenOverlapRecheckedAtConfirm(t *testing.T) {
	e, _, fake, store := newAdminTestEcho(t)
	seedRes(t, store, reservation{ID: "enq_4444444444444441", Version: 1, Status: "approved", Checkin: "2027-01-10", Checkout: "2027-01-13", Name: "A", TotalEurText: "1", History: []historyEntry{{At: time.Now().UTC(), Action: "received"}}})
	id := "enq_4444444444444442"
	r := baseRes(id)
	r.Checkin = "2027-01-12"
	r.Checkout = "2027-01-15"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=1&reply_text=Hi&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf = extractCSRF(t, html)
	form = "csrf=" + csrf + "&version=2&draft_action=approve&confirm=primary"
	req = adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusConflict, rec.Code)
	require.Contains(t, strings.ToLower(rec.Body.String()), "overlap")
	require.Equal(t, 0, fake.count())
	got, _ := store.get(id)
	require.Equal(t, "received", got.Status)
	require.Nil(t, got.Pending)
}

func TestGuestNoteIsEscaped(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	id := "enq_5555555555555555"
	r := baseRes(id)
	r.Note = "<script>alert(1)</script>"
	seedRes(t, store, r)
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.Contains(t, html, "&lt;script&gt;")
	require.NotContains(t, html, "<script>alert")
}

func TestPublicEnquiryResponseHasNoIDAndNoAdminData(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := `{"name":"Guest Example","contact":"guest@example.com","adults":2,"children":0,"checkin":"2027-06-10","checkout":"2027-06-13","nights":3,"total":900,"lang":"en","form_started_at":` + strconv.FormatInt(started, 10) + `}`
	req := publicRequest(http.MethodPost, "/api/enquiry")
	req.Body = http.NoBody
	req = httptest.NewRequest(http.MethodPost, "/api/enquiry", strings.NewReader(body))
	req.Host = "vistavilla.test"
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.JSONEq(t, `{"ok":true}`, strings.TrimSpace(rec.Body.String()))
	promoRec := httptest.NewRecorder()
	e.ServeHTTP(promoRec, publicRequest(http.MethodGet, "/api/promo"))
	require.NotContains(t, promoRec.Body.String(), "2027-06-10")
	cfgRec := httptest.NewRecorder()
	e.ServeHTTP(cfgRec, publicRequest(http.MethodGet, "/api/config"))
	require.NotContains(t, cfgRec.Body.String(), "PROMO_MIN_TOTAL")
}

func TestNewsletterFileIsSeparate(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	body := `{"email":"guest@example.com","lang":"en"}`
	req := httptest.NewRequest(http.MethodPost, "/api/newsletter", strings.NewReader(body))
	req.Host = "vistavilla.test"
	req.Header.Set("Content-Type", "application/json")
	e.ServeHTTP(httptest.NewRecorder(), req)
	data, err := os.ReadFile(store.path)
	_ = data
	store.mu.Lock()
	n := len(store.doc.Reservations)
	store.mu.Unlock()
	require.Equal(t, 0, n)
	nlPath := os.Getenv("NEWSLETTER_LOG_PATH")
	b, err := os.ReadFile(nlPath)
	require.NoError(t, err)
	require.Contains(t, string(b), "guest@example.com")
	require.NotContains(t, string(b), `"ip"`)
	require.NotContains(t, string(b), "192.0.2.1", "the test client's address must not be saved")
}