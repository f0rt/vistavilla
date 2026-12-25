package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

func apiDELETE(t *testing.T, e *echo.Echo, path, token string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodDelete, path, nil)
	req.Host = "admin.test"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func TestStaysBufferConflictTable(t *testing.T) {
	Y, Z := "2027-07-20", "2027-07-25"
	cases := []struct {
		name   string
		in, out string
		allow  bool
	}{
		{"checkout15 next in 17", "2027-07-17", "2027-07-18", true},
		{"16 Jul rejected", "2027-07-16", "2027-07-19", false},
		{"checkout Y-1 rejected", "2027-07-18", "2027-07-19", false},
		{"after stay rejected", "2027-07-26", "2027-07-28", false},
		{"Z+2 allowed", "2027-07-27", "2027-07-29", true},
		{"identical", Y, Z, false},
		{"contained", "2027-07-21", "2027-07-24", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			conflict, err := staysBufferConflict(tc.in, tc.out, Y, Z)
			require.NoError(t, err)
			if tc.allow {
				require.False(t, conflict)
			} else {
				require.True(t, conflict)
			}
		})
	}
	_, err := staysBufferConflict("bad", "2027-07-18", Y, Z)
	require.Error(t, err)
}

func TestSameDayTurnoverBufferVsOverlap(t *testing.T) {
	ov, err := staysOverlap("2027-07-10", "2027-07-15", "2027-07-15", "2027-07-18")
	require.NoError(t, err)
	require.False(t, ov)
	bc, err := staysBufferConflict("2027-07-15", "2027-07-18", "2027-07-10", "2027-07-15")
	require.NoError(t, err)
	require.True(t, bc)
}

func TestClosedNightRules(t *testing.T) {
	D := "2027-08-10"
	require.False(t, closedNightInStay("2027-08-09", "2027-08-10", []string{D}))
	require.True(t, closedNightInStay("2027-08-09", "2027-08-11", []string{D}))
	require.True(t, closedNightInStay("2027-08-10", "2027-08-12", []string{D}))
	require.False(t, closedNightInStay("2027-08-11", "2027-08-13", []string{D}))
}

func TestReservationBlocksCalendarStatuses(t *testing.T) {
	now := mustSofia(t, 2027, 7, 18)
	require.False(t, reservationBlocksCalendar(reservation{Status: "received", Checkin: "2027-07-20", Checkout: "2027-07-25"}, now))
	require.False(t, reservationBlocksCalendar(reservation{Status: "cancelled_guest", Checkin: "2027-07-20", Checkout: "2027-07-25"}, now))
	require.True(t, reservationBlocksCalendar(reservation{Status: "approved", Checkin: "2027-07-20", Checkout: "2027-07-25"}, now))
	require.True(t, reservationBlocksCalendar(reservation{Status: "upcoming", Checkin: "2027-07-20", Checkout: "2027-07-25"}, now))
	require.True(t, reservationBlocksCalendar(reservation{Status: "in_house", Checkin: "2027-07-20", Checkout: "2027-07-25"}, now))
	require.True(t, reservationBlocksCalendar(reservation{Status: "completed", Checkin: "2027-07-20", Checkout: "2027-07-25"}, mustSofia(t, 2027, 7, 26)))
	require.False(t, reservationBlocksCalendar(reservation{Status: "completed", Checkin: "2027-07-20", Checkout: "2027-07-25"}, mustSofia(t, 2027, 7, 28)))
}

func TestEnquiryAvailability422(t *testing.T) {
	cfg := serverConfig{MinFillSeconds: 0}
	e, store := newTestEcho(t, cfg)
	seedRes(t, store, reservation{ID: "enq_exist00000001", Status: "approved", Checkin: "2027-07-20", Checkout: "2027-07-25", Name: "Secret Guest"})
	store.mu.Lock()
	store.doc.ClosedRanges = []closedRange{{ID: "cr_test0000001", From: "2027-08-10", To: "2027-08-10", Reason: "owner_use"}}
	store.mu.Unlock()

	started := time.Now().Add(-10 * time.Second).UnixMilli()
	post := func(body map[string]any) *httptest.ResponseRecorder {
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec
	}
	msgEN := enquiryDatesUnavailableMsg("en")
	msgBG := enquiryDatesUnavailableMsg("bg")

	rec := post(map[string]any{
		"name": "guest", "contact": "guest@example.com", "adults": 2,
		"checkin": "2027-07-18", "checkout": "2027-07-20", "nights": 2, "lang": "en", "form_started_at": started,
	})
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
	var resp map[string]map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	require.Equal(t, msgEN, resp["errors"]["checkout"])
	nBefore := len(store.doc.Reservations)

	rec = post(map[string]any{
		"name": "guest", "contact": "guest@example.com", "adults": 2,
		"checkin": "2027-08-09", "checkout": "2027-08-11", "nights": 2, "lang": "bg", "form_started_at": started,
	})
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	require.Equal(t, msgBG, resp["errors"]["checkout"])
	require.Len(t, store.doc.Reservations, nBefore)

	rec = post(map[string]any{
		"name": "guest", "contact": "guest@example.com", "adults": 2,
		"checkin": "2027-07-27", "checkout": "2027-07-29", "nights": 2, "total": 750, "lang": "en", "form_started_at": started,
	})
	require.Equal(t, http.StatusOK, rec.Code)

	rec = post(map[string]any{
		"name": "guest", "contact": "guest@example.com", "adults": 2,
		"checkin": "2027-07-17", "checkout": "2027-07-18", "nights": 1, "total": 750, "lang": "en", "form_started_at": started,
	})
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	require.Equal(t, minStayError("en"), resp["errors"]["checkout"])
	require.Len(t, store.doc.Reservations, nBefore+1)

	store.mu.Lock()
	store.doc.Reservations = append(store.doc.Reservations, reservation{
		ID: "enq_recv00000001", Status: "received", Checkin: "2027-09-01", Checkout: "2027-09-04",
	})
	store.mu.Unlock()
	rec = post(map[string]any{
		"name": "guest2", "contact": "guest2@example.com", "adults": 2,
		"checkin": "2027-09-01", "checkout": "2027-09-04", "nights": 3, "total": 900, "lang": "en", "form_started_at": started,
	})
	require.Equal(t, http.StatusOK, rec.Code)
}

func TestGetAvailabilityPublicResponse(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	now := mustSofia(t, 2027, 7, 1)
	art.setNow(now.UTC())
	seedRes(t, store, reservation{
		ID: "enq_av000000000001", Status: "approved", Checkin: "2027-06-28", Checkout: "2027-07-03",
		Name: "Leaky Name", TotalEurText: "999",
	})
	store.mu.Lock()
	store.doc.ClosedRanges = []closedRange{{
		ID: "cr_secret00001", From: "2027-08-10", To: "2027-08-11",
		Reason: "cleaning", Note: "SECRET_NOTE_XY",
	}}
	store.mu.Unlock()

	req := publicRequest(http.MethodGet, "/api/availability?from=2027-07-01&to=2027-08-15")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	require.NotContains(t, body, "Leaky Name")
	require.NotContains(t, body, "SECRET_NOTE_XY")
	require.NotContains(t, body, "cleaning")
	require.NotContains(t, body, "cr_secret")
	require.NotContains(t, body, "closed_by")
	require.NotContains(t, body, "closed_at")
	require.NotContains(t, body, "updated_at")
	require.NotContains(t, body, `"ranges"`)
	require.NotContains(t, body, `"closed"`)
	require.NotContains(t, body, `"blocked_checkin"`)
	require.NotContains(t, body, `"blocked_night"`)
	require.NotContains(t, body, `"start"`)
	require.NotContains(t, body, `"end"`)
	require.Contains(t, body, `"unavailable"`)
	require.Contains(t, body, "2027-06-26")
	require.Contains(t, body, "2027-08-10")
	require.Contains(t, body, "2027-08-11")

	req.Host = "admin.test"
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusNotFound, rec.Code)

	req = publicRequest(http.MethodGet, "/api/availability?from=2027-01-01&to=2029-01-01")
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	var wide availabilityResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &wide))
	require.Equal(t, "2027-01-01", wide.From)
}

func TestClosedRangesAdminAPI(t *testing.T) {
	e, art, _, store := newReadAPITestEcho(t)
	art.admin.APIToken = testAPIToken
	now := mustSofia(t, 2027, 6, 1)
	art.setNow(now.UTC())
	seedRes(t, store, reservation{ID: "enq_stay00000001", Status: "approved", Checkin: "2027-07-20", Checkout: "2027-07-25", Name: "Host Guest"})

	rec := apiPOST(t, e, "/api/admin/closed-ranges", testAPIToken, `{"from":"2027-07-22","to":"2027-07-22","reason":"maintenance","note":"pool"}`)
	require.Equal(t, http.StatusCreated, rec.Code)
	var created closedRangesResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &created))
	require.NotEmpty(t, created.Ranges)
	require.NotEmpty(t, created.Warnings)
	var posted closedRange
	for _, r := range created.Ranges {
		if r.From == "2027-07-22" && r.Note == "pool" {
			posted = r
			break
		}
	}
	require.Equal(t, "api token", posted.ClosedBy)
	require.False(t, posted.ClosedAt.IsZero())

	rec = apiPOST(t, e, "/api/admin/closed-ranges", testAPIToken, `{"from":"2027-09-01","to":"2027-09-02","reason":"bogus"}`)
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)

	rec = apiGET(t, e, "/api/admin/closed-ranges", testReadToken)
	require.Equal(t, http.StatusOK, rec.Code)
	var listed closedRangesResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &listed))
	require.NotEmpty(t, listed.Ranges[0].Reason)
	require.Equal(t, "pool", listed.Ranges[0].Note)

	rec = apiPOST(t, e, "/api/admin/closed-ranges", testReadToken, `{"from":"2027-10-01","to":"2027-10-01"}`)
	require.Equal(t, http.StatusForbidden, rec.Code)

	id := created.Ranges[len(created.Ranges)-1].ID
	rec = apiPOST(t, e, "/api/admin/closed-ranges", testAPIToken, `{"from":"2027-07-22","to":"2027-07-22","reason":"other"}`)
	require.Equal(t, http.StatusCreated, rec.Code)

	rec = apiPATCH(t, e, "/api/admin/closed-ranges/"+id, testAPIToken, `{"from":"2027-07-22","to":"2027-07-23","reason":"cleaning","note":"revised"}`)
	require.Equal(t, http.StatusOK, rec.Code)
	var patched closedRangesResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &patched))
	found := false
	for _, r := range patched.Ranges {
		if r.ID == id {
			require.Equal(t, "cleaning", r.Reason)
			require.Equal(t, "revised", r.Note)
			require.False(t, r.UpdatedAt.IsZero())
			found = true
		}
	}
	require.True(t, found)

	rec = apiPATCH(t, e, "/api/admin/closed-ranges/"+id, testReadToken, `{"from":"2027-07-22","to":"2027-07-22","reason":"other"}`)
	require.Equal(t, http.StatusForbidden, rec.Code)

	rec = apiDELETE(t, e, "/api/admin/closed-ranges/"+id, testAPIToken)
	require.Equal(t, http.StatusOK, rec.Code)
}

func apiPATCH(t *testing.T, e *echo.Echo, path, token, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPatch, path, bytes.NewBufferString(body))
	req.Host = "admin.test"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func TestBufferConflictCount(t *testing.T) {
	e, art, _, store := newReadAPITestEcho(t)
	now := mustSofia(t, 2027, 6, 1)
	art.setNow(now.UTC())
	seedRes(t, store, reservation{ID: "enq_a1", Status: "approved", Checkin: "2027-07-01", Checkout: "2027-07-05"})
	seedRes(t, store, reservation{ID: "enq_a2", Status: "approved", Checkin: "2027-07-06", Checkout: "2027-07-10"})
	seedRes(t, store, reservation{ID: "enq_r1", Status: "received", Checkin: "2027-07-06", Checkout: "2027-07-08"})
	rec := apiGET(t, e, "/api/admin/buffer-conflict-count", testReadToken)
	require.Equal(t, http.StatusOK, rec.Code)
	var m map[string]int
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m))
	require.Equal(t, 1, m["count"])
	require.Len(t, m, 1)
}

func TestStateAPIApproveConflictStructured(t *testing.T) {
	e, art, store := newAPITestEcho(t)
	now := mustSofia(t, 2027, 6, 1)
	art.setNow(now.UTC())
	id := "enq_cccccccccccccccc"
	seedRes(t, store, reservation{ID: "enq_bbbbbbbbbbbbbbbb", Version: 1, ReceivedAt: now.UTC(), Status: "approved", Checkin: "2027-08-02", Checkout: "2027-08-04"})
	seedRes(t, store, reservation{ID: id, Version: 1, ReceivedAt: now.UTC(), Status: "received", Checkin: "2027-08-03", Checkout: "2027-08-06"})

	rec := apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"approved"}`)
	require.Equal(t, http.StatusConflict, rec.Code, rec.Body.String())
	require.Contains(t, strings.ToLower(rec.Body.String()), "overlap")
	require.Contains(t, rec.Body.String(), "Overrides are only possible in the admin session.")
	var payload map[string]json.RawMessage
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &payload))
	require.NotNil(t, payload["conflict"])
	got, _ := store.get(id)
	require.Equal(t, "received", got.Status)

	rec = apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"approved","override_buffer":true}`)
	require.Equal(t, http.StatusConflict, rec.Code)
}

func TestConfirmApproveWithSessionOverride(t *testing.T) {
	e, _, fake, store := newAdminTestEcho(t)
	seedRes(t, store, reservation{ID: "enq_c3c3c3c3c3c3c3c3", Status: "approved", Checkin: "2027-07-20", Checkout: "2027-07-25", Name: "Stay A"})
	id := "enq_d4d4d4d4d4d4d4d4"
	seedRes(t, store, baseRes(id))
	store.mu.Lock()
	for i := range store.doc.Reservations {
		if store.doc.Reservations[i].ID == id {
			store.doc.Reservations[i].Checkin = "2027-07-26"
			store.doc.Reservations[i].Checkout = "2027-07-29"
		}
	}
	store.mu.Unlock()

	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=1&reply_text=Hi&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf = extractCSRF(t, html)
	form = "csrf=" + csrf + "&version=2&draft_action=approve&confirm=primary&override_buffer=true"
	req = adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code, rec.Body.String())
	got, ok := store.get(id)
	require.True(t, ok)
	require.NotNil(t, got.Pending)
	require.True(t, got.ApprovedBufferOverride)
	_ = fake
}

func TestConfirmApproveConflictNoOverride(t *testing.T) {
	e, _, fake, store := newAdminTestEcho(t)
	seedRes(t, store, reservation{ID: "enq_e5e5e5e5e5e5e5e5", Status: "approved", Checkin: "2027-07-20", Checkout: "2027-07-25", Name: "A"})
	id := "enq_f6f6f6f6f6f6f6f6"
	r := baseRes(id)
	r.Checkin = "2027-07-26"
	r.Checkout = "2027-07-29"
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
	require.Contains(t, strings.ToLower(rec.Body.String()), "gap")
	require.Contains(t, rec.Body.String(), "explicit override from the admin")
	require.NotContains(t, rec.Body.String(), "Overrides are only possible in the admin session.")
	require.Equal(t, 0, fake.count())
	got, _ := store.get(id)
	require.Equal(t, "received", got.Status)
}

func TestDetectApproveConflictEarliestCheckin(t *testing.T) {
	doc := &reservationsDoc{Reservations: []reservation{{
		ID: "enq_x", Status: "approved", Checkin: "2027-07-20", Checkout: "2027-07-25", Name: "Ned",
	}}}
	now := mustSofia(t, 2027, 7, 1)
	c, msg := detectApproveConflict(doc, "enq_new", "2027-07-26", "2027-07-29", now, true)
	require.NotEmpty(t, msg)
	require.NotNil(t, c)
	require.Equal(t, "gap", c.Kind)
	require.True(t, c.AllowOverride)
	require.Equal(t, "2027-07-27", c.EarliestCheckin)
	require.Contains(t, msg, "gap day")
	require.Contains(t, msg, "Overrides are only possible in the admin session.")
	require.True(t, isStayBookable(doc, "enq_new", c.EarliestCheckin, "2027-07-30", now))
}

func TestNightOverlapHardBlocksSessionOverride(t *testing.T) {
	now := mustSofia(t, 2027, 1, 1)
	doc := &reservationsDoc{Reservations: []reservation{
		{ID: "enq_a1a1a1a1a1a1a1a1", Status: "approved", Checkin: "2027-01-10", Checkout: "2027-01-14", Name: "Alpha"},
		{ID: "enq_b2b2b2b2b2b2b2b2", Status: "approved", Checkin: "2027-01-14", Checkout: "2027-01-17", Name: "Beta"},
	}}
	c, msg := detectApproveConflict(doc, "enq_c3c3c3c3c3c3c3c3", "2027-01-13", "2027-01-16", now, false)
	require.NotNil(t, c)
	require.Equal(t, "overlap", c.Kind)
	require.False(t, c.AllowOverride)
	require.GreaterOrEqual(t, len(c.Clashes), 2)
	require.Contains(t, strings.ToLower(msg), "overlap")
	require.Contains(t, msg, "cannot be approved")

	e, _, fake, store := newAdminTestEcho(t)
	art := e
	_ = art
	store.mu.Lock()
	store.doc = *doc
	store.mu.Unlock()
	id := "enq_c3c3c3c3c3c3c3c3"
	z := baseRes(id)
	z.Checkin = "2027-01-13"
	z.Checkout = "2027-01-16"
	seedRes(t, store, z)
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=1&reply_text=Hi&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/preview", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	html = getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	require.NotContains(t, html, "override_buffer")
	csrf = extractCSRF(t, html)
	form = "csrf=" + csrf + "&version=2&draft_action=approve&confirm=primary&override_buffer=true"
	req = adminRequest(http.MethodPost, "/admin/reservations/"+id+"/confirm", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusConflict, rec.Code)
	require.Equal(t, 0, fake.count())
}

func TestGapOnlyApproveWithSessionOverride(t *testing.T) {
	now := mustSofia(t, 2027, 1, 1)
	doc := &reservationsDoc{Reservations: []reservation{
		{ID: "enq_a1a1a1a1a1a1a1a1", Status: "approved", Checkin: "2027-01-10", Checkout: "2027-01-14", Name: "Alpha"},
	}}
	c, _ := detectApproveConflict(doc, "enq_d4d4d4d4d4d4d4d4", "2027-01-14", "2027-01-17", now, false)
	require.NotNil(t, c)
	require.Equal(t, "gap", c.Kind)
	require.True(t, c.AllowOverride)
}

func TestRetrySendHonorsBufferOverride(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	fake.err = errSMTPTest
	now := mustSofia(t, 2027, 7, 1)
	art.setNow(now.UTC())
	seedRes(t, store, reservation{ID: "enq_stay00000001", Status: "approved", Checkin: "2027-07-20", Checkout: "2027-07-25", Name: "Host"})
	id := "enq_e5e5e5e5e5e5e5e5"
	r := baseRes(id)
	r.Checkin = "2027-07-26"
	r.Checkout = "2027-07-29"
	r.Status = "approved"
	r.ApprovedBufferOverride = true
	r.BufferOverrideAt = now.UTC()
	r.BufferOverrideBy = "admin@example.com"
	r.Decision = &decisionRecord{
		Action: "approve", Delivery: "not_sent", Unresolved: true, ReplyChannel: "email",
		ReplyText: "Hello", At: now.UTC(),
	}
	seedRes(t, store, r)
	got, ok := store.get(id)
	require.True(t, ok)
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/legacy/reservations/"+id)
	csrf := extractCSRF(t, html)
	form := "csrf=" + csrf + "&version=" + strconv.Itoa(got.Version)
	req := adminRequest(http.MethodPost, "/admin/reservations/"+id+"/retry-send", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code, rec.Body.String())
}

func TestAvailabilityAPIRejectsInvertedRange(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	req := publicRequest(http.MethodGet, "/api/availability?from=2027-06-15&to=2027-06-01")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestAvailabilityAPIClampsWideRange(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	now := mustSofia(t, 2027, 6, 1)
	art.setNow(now.UTC())
	seedRes(t, store, reservation{ID: "enq_f1f1f1f1f1f1f1f1", Status: "approved", Checkin: "2028-06-01", Checkout: "2028-06-05", Name: "Far"})
	req := publicRequest(http.MethodGet, "/api/availability?from=2028-05-01&to=2029-01-01")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	var body availabilityResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, "2028-05-01", body.From)
	require.NotEmpty(t, body.Unavailable)
	require.Contains(t, body.Unavailable, "2028-05-30")
}

func TestGetAvailabilityMultiDayOwnerClosure(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	now := mustSofia(t, 2027, 8, 1)
	art.setNow(now.UTC())
	store.mu.Lock()
	store.doc.ClosedRanges = []closedRange{{
		ID: "cr_multi000001", From: "2027-09-05", To: "2027-09-07", Reason: "owner_use",
	}}
	store.mu.Unlock()

	req := publicRequest(http.MethodGet, "/api/availability?from=2027-09-01&to=2027-09-15")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	var resp availabilityResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
	require.NotContains(t, rec.Body.String(), `"blocked_checkin"`)
	require.NotContains(t, rec.Body.String(), `"blocked_night"`)
	require.Equal(t, []string{"2027-09-05", "2027-09-06", "2027-09-07"}, resp.Unavailable)
}

func TestAdminOneNightStayStillAllowed(t *testing.T) {
	_, _, _, store := newAdminTestEcho(t)
	id := "enq_onenight00001"
	seedRes(t, store, reservation{
		ID: id, Status: "received", Name: "One Night Guest", Contact: "g@test.com",
		Checkin: "2027-06-01", Checkout: "2027-06-02", Nights: 1,
	})
	got, ok := store.get(id)
	require.True(t, ok)
	require.Equal(t, 1, got.Nights)

	require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
		doc.Reservations = append(doc.Reservations, reservation{
			ID: "enq_manual00001", Status: "approved", Name: "Manual", Contact: "m@test.com",
			Checkin: "2027-10-01", Checkout: "2027-10-02", Nights: 1,
		})
		return nil
	}))
	got2, ok := store.get("enq_manual00001")
	require.True(t, ok)
	require.Equal(t, 1, got2.Nights)
}