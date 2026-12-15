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

func TestAdminV7PanelChrome(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	seedRes(t, store, reservation{
		ID: "enq_b100000000000001", Version: 1, ReceivedAt: now, Status: "received",
		Name: "Test Guest Alpha", Contact: "alpha.fake@example.test", ContactKind: "email",
		Checkin: "2027-02-12", Checkout: "2027-02-15", Nights: 3, TotalEurText: "1487.50", Lang: "en",
		History: []historyEntry{{At: now, Action: "received"}},
	})
	seedRes(t, store, reservation{
		ID: "enq_b100000000000002", Version: 1, ReceivedAt: now, Status: "approved",
		Name: "Test Guest Beta", Contact: "beta.fake@example.test", ContactKind: "email",
		Checkin: "2027-03-01", Checkout: "2027-03-03", Nights: 2, TotalEurText: "750.00", Lang: "en",
		History: []historyEntry{{At: now, Action: "received"}, {At: now, Action: "api_state_set", Actor: "api", Detail: "received → approved"}},
	})
	cookie := loginAdmin(t, e)
	body := getAdminHTML(t, e, cookie, "/admin")
	require.Contains(t, body, "To do")
	require.Contains(t, body, "Overdue")
	require.NotContains(t, body, "Turnover")
	require.NotContains(t, body, `<nav class="tabs">`)
	require.NotContains(t, body, "Confirmed by guest")
	require.NotContains(t, body, `<th scope="col"><button`)
	require.Contains(t, body, "€1,487.50")
	require.Contains(t, body, ">€750<")
	require.NotContains(t, body, "€750.00")
}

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