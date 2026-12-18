package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

func TestBuildAdminCalendarDayTypes(t *testing.T) {
	now := mustSofia(t, 2027, 1, 3)
	doc := reservationsDoc{
		Reservations: []reservation{
			{ID: "enq_alpha00000001", Status: "approved", Name: "Test Guest Alpha", Contact: "a@example.test", Checkin: "2027-01-08", Checkout: "2027-01-12", Nights: 4},
			{ID: "enq_beta000000001", Status: "approved", Name: "Test Guest Beta", Contact: "b@example.test", Checkin: "2027-01-22", Checkout: "2027-01-25", Nights: 3},
			{ID: "enq_pend000000001", Status: "received", Name: "Pending Guest", Contact: "p@example.test", Checkin: "2027-01-15", Checkout: "2027-01-17", Nights: 2},
		},
		ClosedRanges: []closedRange{
			{ID: "cr_owner01", From: "2027-01-18", To: "2027-01-19", Reason: "owner_use"},
			{ID: "cr_maint01", From: "2027-01-29", To: "2027-01-29", Reason: "maintenance"},
			{ID: "cr_clean01", From: "2027-01-30", To: "2027-01-30", Reason: "cleaning", Note: "manual"},
		},
	}
	payload, err := buildAdminCalendar(&doc, 2027, 1, now.UTC())
	require.NoError(t, err)
	require.Equal(t, 31, len(payload.Days))

	byDate := map[string]adminCalendarDay{}
	for _, d := range payload.Days {
		byDate[d.Date] = d
	}
	require.Contains(t, byDate["2027-01-08"].Classes, "ad--stay")
	require.Contains(t, byDate["2027-01-06"].Classes, "ad--cleaning")
	require.Contains(t, byDate["2027-01-15"].Classes, "ad--pending")
	require.NotContains(t, byDate["2027-01-15"].Classes, "ad--struck")
	require.Contains(t, byDate["2027-01-18"].Classes, "ad--owner")
	require.Contains(t, byDate["2027-01-30"].Classes, "ad--cleaning")
	require.NotContains(t, byDate["2027-01-30"].Classes, "ad--owner")
	require.Contains(t, byDate["2027-01-01"].Classes, "ad--free")
}

func TestAdminCalendarAPIAuth(t *testing.T) {
	e, art, _, store := newReadAPITestEcho(t)
	now := mustSofia(t, 2027, 2, 1)
	art.setNow(now.UTC())
	seedRes(t, store, reservation{ID: "enq_cal000000001", Status: "approved", Checkin: "2027-02-10", Checkout: "2027-02-12", Name: "Cal Guest", Contact: "c@example.test"})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/admin/calendar?year=2027&month=2", nil)
	req.Host = "admin.test"
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusUnauthorized, rec.Code)

	rec = apiGET(t, e, "/api/admin/calendar?year=2027&month=2", testReadToken)
	require.Equal(t, http.StatusOK, rec.Code)
	var payload adminCalendarPayload
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &payload))
	require.NotEmpty(t, payload.Days)

	rec = apiPOST(t, e, "/api/admin/closed-ranges", testReadToken, `{"from":"2027-02-20","to":"2027-02-20","reason":"owner_use"}`)
	require.Equal(t, http.StatusForbidden, rec.Code)
}

func TestAdminCalendarPageRequiresSession(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/admin/calendar", nil)
	req.Host = "admin.test"
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code)
	require.True(t, strings.Contains(rec.Header().Get("Location"), "login") || rec.Code == http.StatusFound)

	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/calendar")
	require.Contains(t, html, "Calendar")
	require.Contains(t, html, "/admin/calendar")
	require.NotContains(t, html, "Overview")
	require.NotContains(t, html, "Later")
	require.Contains(t, html, "calendar.js")
}

func TestAdminCalendarEmptyMonthReturnsEmptyLists(t *testing.T) {
	e, art, _, _ := newReadAPITestEcho(t)
	now := mustSofia(t, 2027, 11, 1)
	art.setNow(now.UTC())
	rec := apiGET(t, e, "/api/admin/calendar?year=2027&month=11", testReadToken)
	require.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	require.Contains(t, body, `"closed_ranges":[]`)
	require.Contains(t, body, `"stays":[]`)
	var payload adminCalendarPayload
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &payload))
	require.NotNil(t, payload.ClosedRanges)
	require.NotNil(t, payload.Stays)
	require.Len(t, payload.ClosedRanges, 0)
	require.Len(t, payload.Stays, 0)
}

func TestClosedRangeExactDuplicate409(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	now := mustSofia(t, 2027, 3, 1)
	art.setNow(now.UTC())
	store.mu.Lock()
	store.doc.ClosedRanges = []closedRange{{ID: "cr_dup01", From: "2027-03-10", To: "2027-03-12", Reason: "owner_use"}}
	store.mu.Unlock()

	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/calendar")
	csrf := extractCalendarCSRF(t, html)
	rec := adminCalendarJSON(t, e, cookie, csrf, http.MethodPost, "/api/admin/closed-ranges",
		`{"from":"2027-03-10","to":"2027-03-12","reason":"owner_use"}`)
	require.Equal(t, http.StatusConflict, rec.Code)
	require.Contains(t, rec.Body.String(), "already closed")

	rec = adminCalendarJSON(t, e, cookie, csrf, http.MethodPost, "/api/admin/closed-ranges",
		`{"from":"2027-03-10","to":"2027-03-12","reason":"owner_use","preview":true}`)
	require.Equal(t, http.StatusConflict, rec.Code)
}

func extractCalendarCSRF(t *testing.T, html string) string {
	t.Helper()
	const mark = `data-csrf="`
	i := strings.Index(html, mark)
	require.Greater(t, i, 0)
	html = html[i+len(mark):]
	j := strings.Index(html, `"`)
	require.Greater(t, j, 0)
	return html[:j]
}

func adminCalendarJSON(t *testing.T, e *echo.Echo, cookie *http.Cookie, csrf, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Host = "admin.test"
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-CSRF-Token", csrf)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}