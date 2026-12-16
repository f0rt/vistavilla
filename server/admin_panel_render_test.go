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

func TestGuestNameLongWrapClass(t *testing.T) {
	require.False(t, guestNameNeedsWrap("Test Guest Yankee"))
	require.False(t, guestNameNeedsWrap(strings.Repeat("x", 28)))
	require.True(t, guestNameNeedsWrap(strings.Repeat("x", 29)))
}

func TestReservationListEmailContactUsesWbr(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	seedRes(t, store, reservation{
		ID: "enq_wbrtest00000001", Version: 1, ReceivedAt: now, Status: "received",
		Name: "Wbr Guest", Contact: "long.local@example.test", ContactKind: "email",
		Checkin: "2027-02-01", Checkout: "2027-02-03", Nights: 2, TotalEurText: "500", Lang: "en",
		History: []historyEntry{{At: now, Action: "received"}},
	})
	cookie := loginAdmin(t, e)
	body := getAdminHTML(t, e, cookie, "/admin?q=Wbr+Guest")
	require.Contains(t, body, `contact__val--email">long.local@<wbr>example.test`)
}

func TestContactsPagesRenderStateIcons(t *testing.T) {
	e, _, _, store := newAdminTestEcho(t)
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	seedRes(t, store, reservation{
		ID: "enq_contacts00000001", Version: 1, ReceivedAt: now, Status: "received",
		Name: "SVG Contact Guest", Contact: "svg.fake@example.test", ContactKind: "email",
		Checkin: "2027-02-01", Checkout: "2027-02-03", Nights: 2, TotalEurText: "500", Lang: "en",
		History: []historyEntry{{At: now, Action: "received"}},
	})
	cookie := loginAdmin(t, e)
	listBody := getAdminHTML(t, e, cookie, "/admin/contacts?q=SVG+Contact")
	require.NotContains(t, listBody, "&lt;svg")
	require.Contains(t, listBody, `<svg class="si"`)
	key := contactKey("svg.fake@example.test", "email")
	detailBody := getAdminHTML(t, e, cookie, "/admin/contacts/"+key)
	require.NotContains(t, detailBody, "&lt;svg")
	require.Contains(t, detailBody, `<svg class="si"`)
}

func TestOverdueStageUsesAllStyleTable(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	art.setNow(now)
	seedRes(t, store, reservation{
		ID: "enq_overdue00000001", Version: 1, ReceivedAt: now, Status: "received",
		Name: "Overdue Layout Guest", Contact: "od.fake@example.test", ContactKind: "email",
		Checkin: "2027-01-01", Checkout: "2027-01-03", Nights: 2, TotalEurText: "500", Lang: "en",
		History: []historyEntry{{At: now.Add(-72 * time.Hour), Action: "received"}},
	})
	cookie := loginAdmin(t, e)
	body := getAdminHTML(t, e, cookie, "/admin?stage=overdue&q=Overdue+Layout")
	require.Contains(t, body, `class="res-view all-view"`)
	require.NotContains(t, body, "Waiting for ·")
	require.Contains(t, body, `<th scope="col">Nights</th>`)
}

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

func TestReplyPillTodoVsAllLayout(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	decAt := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	art.setNow(now)
	seedRes(t, store, reservation{
		ID: "enq_replylayout0001", Version: 1, ReceivedAt: now, Status: "approved", DepositPaid: true,
		Checkin: "2027-04-01", Checkout: "2027-04-04", Name: "Reply Layout Guest", Contact: "rl.fake@example.test", ContactKind: "email",
		TotalEurText: "500", Nights: 2,
		Decision:  &decisionRecord{At: decAt, Delivery: "not_sent"},
		History:   []historyEntry{{At: now, Action: "received"}, {At: now, Action: "api_state_set", Actor: "api", Detail: "received → approved"}},
	})
	cookie := loginAdmin(t, e)
	todoBody := getAdminHTML(t, e, cookie, "/admin?q=Reply+Layout")
	require.Contains(t, todoBody, "od-pill")
	chunk := todoBody[strings.Index(todoBody, "Reply Layout Guest"):]
	st := strings.Index(chunk, `<td><span class="stcell">`)
	end := strings.Index(chunk[st:], "</td>")
	require.NotContains(t, chunk[st:st+end], "od-pill")
	allBody := getAdminHTML(t, e, cookie, "/admin?stage=all&q=Reply+Layout")
	chunkAll := allBody[strings.Index(allBody, "Reply Layout Guest"):]
	stAll := strings.Index(chunkAll, `<td><span class="stcell">`)
	endAll := strings.Index(chunkAll[stAll:], "</td>")
	require.Contains(t, chunkAll[stAll:stAll+endAll], "od-pill")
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