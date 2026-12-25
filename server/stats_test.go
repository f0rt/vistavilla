package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

const browserUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

func postPublicStats(t *testing.T, e *echo.Echo, body string, extra func(*http.Request)) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/stats", strings.NewReader(body))
	req.Host = "vistavilla.test"
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.Header.Set("Origin", "http://vistavilla.test")
	req.Header.Set("User-Agent", browserUA)
	if extra != nil {
		extra(req)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func viewJSON(path string, visit bool, ref, utm, device string) string {
	m := map[string]any{
		"path": path, "event": "view", "visit": visit, "device": device, "referrer": ref,
	}
	if utm != "" {
		m["utm_source"] = utm
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func TestStatsUnknownPathAndEventNotCounted(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	rec := postPublicStats(t, e, viewJSON("/secret", true, "", "", "computer"), nil)
	require.Equal(t, http.StatusNoContent, rec.Code)
	rec = postPublicStats(t, e, `{"path":"/","event":"click","visit":true,"device":"computer"}`, nil)
	require.Equal(t, http.StatusNoContent, rec.Code)
	visits, views := art.stats.totals()
	require.Equal(t, 0, visits)
	require.Equal(t, 0, views)
}

func TestStatsClientCannotSendEnquiry(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	rec := postPublicStats(t, e, `{"path":"/","event":"enquiry","visit":true,"device":"computer"}`, nil)
	require.Equal(t, http.StatusNoContent, rec.Code)
	snap := art.stats.snapshot()
	require.Equal(t, 0, sumStatsRange(snap, sofiaDay(nowSofia()), sofiaDay(nowSofia())).Enquiry)
}

func TestStatsBotsNotCounted(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	rec := postPublicStats(t, e, viewJSON("/", true, "google.com", "", "computer"), func(req *http.Request) {
		req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; Googlebot/2.1)")
	})
	require.Equal(t, http.StatusNoContent, rec.Code)
	rec = postPublicStats(t, e, viewJSON("/", true, "", "", "computer"), func(req *http.Request) {
		req.Header.Set("User-Agent", "Mozilla/5.0 HeadlessChrome/120.0.0.0")
	})
	require.Equal(t, http.StatusNoContent, rec.Code)
	visits, views := art.stats.totals()
	require.Zero(t, visits)
	require.Zero(t, views)
}

func TestStatsAdminHostNotCounted(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	req := httptest.NewRequest(http.MethodPost, "/api/stats", strings.NewReader(viewJSON("/", true, "", "", "computer")))
	req.Host = "admin.test"
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.Header.Set("Origin", "http://admin.test")
	req.Header.Set("User-Agent", browserUA)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.True(t, rec.Code == http.StatusNoContent || rec.Code == http.StatusNotFound)
	visits, _ := art.stats.totals()
	require.Zero(t, visits)
}

func TestStatsCrossOriginNotCounted(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	rec := postPublicStats(t, e, viewJSON("/", true, "", "", "computer"), func(req *http.Request) {
		req.Header.Set("Origin", "https://evil.example")
	})
	require.Equal(t, http.StatusNoContent, rec.Code)
	visits, _ := art.stats.totals()
	require.Zero(t, visits)
}

func TestStatsViewAndVisitRules(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	rec := postPublicStats(t, e, viewJSON("/", true, "google.com", "", "computer"), nil)
	require.Equal(t, http.StatusNoContent, rec.Code)
	rec = postPublicStats(t, e, viewJSON("/", false, "google.com", "", "computer"), nil)
	require.Equal(t, http.StatusNoContent, rec.Code)
	rec = postPublicStats(t, e, viewJSON("/", true, "vistavilla.test", "", "computer"), nil)
	require.Equal(t, http.StatusNoContent, rec.Code)
	snap := art.stats.snapshot()
	day := snap.Days["2026-06-15"]
	require.NotNil(t, day)
	require.Equal(t, 3, day.Views)
	require.Equal(t, 1, day.Visits)
	require.Equal(t, 1, day.Sources[srcGoogle])
	require.Equal(t, 1, day.DeviceComputer)
}

func TestStatsUTMWinsAndUnknownNotStored(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	raw := `{"path":"/","event":"view","visit":true,"device":"phone","referrer":"google.com","utm_source":"weird-campaign-xyz"}`
	rec := postPublicStats(t, e, raw, nil)
	require.Equal(t, http.StatusNoContent, rec.Code)
	art.stats.Flush()
	data, err := os.ReadFile(art.stats.path)
	require.NoError(t, err)
	require.NotContains(t, string(data), "weird-campaign-xyz")
	require.NotContains(t, string(data), `"ip"`)
	require.NotContains(t, string(data), "user-agent")
	require.NotContains(t, string(data), `"referrer"`)
	require.NotContains(t, string(data), browserUA)
	day := art.stats.snapshot().Days["2026-06-15"]
	require.Equal(t, 1, day.Sources[srcOtherSites])
	require.Equal(t, 0, day.Sources[srcGoogle])
}

func TestStatsFileNoSecretsAndRestart(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "stats.json")
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	s := newStatsStore(path)
	s.recordHit(statsHit{Path: "/", Event: "view", Referrer: "bing.com", UTM: "", Device: "phone", Visit: true})
	s.Flush()
	raw, err := os.ReadFile(path)
	require.NoError(t, err)
	require.NotContains(t, string(raw), "127.0.0.1")
	require.NotContains(t, string(raw), "User-Agent")
	require.NotContains(t, string(raw), "http://")
	s2 := newStatsStore(path)
	visits, views := s2.totals()
	require.Equal(t, 1, visits)
	require.Equal(t, 1, views)
}

func TestStatsDamagedFileStartsFresh(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "stats.json")
	require.NoError(t, os.WriteFile(path, []byte("not-json{{{"), 0o600))
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	s := newStatsStore(path)
	require.Empty(t, s.snapshot().Days)
	matches, _ := filepath.Glob(path + ".bad.*")
	require.NotEmpty(t, matches)
}

func TestStatsTwentyFiveMonthCleanup(t *testing.T) {
	t.Setenv("VV_NOW", "2026-12-25T12:00:00+02:00")
	s := newStatsStore(filepath.Join(t.TempDir(), "stats.json"))
	s.mu.Lock()
	s.doc.Since = "2024-10-01"
	s.doc.Days["2024-10-01"] = &statsDay{Visits: 9, Views: 9}
	s.doc.Days["2024-11-25"] = &statsDay{Visits: 3, Views: 3}
	s.mu.Unlock()
	s.recordHit(statsHit{Path: "/", Event: "view", Device: "computer", Visit: true})
	snap := s.snapshot()
	require.Nil(t, snap.Days["2024-10-01"])
	require.NotNil(t, snap.Days["2024-11-25"])
	require.NotNil(t, snap.Days["2026-12-25"])
}

func TestStatsVVNowClock(t *testing.T) {
	t.Setenv("VV_NOW", "2025-01-02T08:00:00+02:00")
	s := newStatsStore(filepath.Join(t.TempDir(), "stats.json"))
	s.recordHit(statsHit{Path: "/en/", Event: "view", Device: "phone", Visit: true})
	require.NotNil(t, s.snapshot().Days["2025-01-02"])
}

func TestStatsSourceClassification(t *testing.T) {
	require.Equal(t, srcAI, classifyReferrerHost("gemini.google.com"))
	require.Equal(t, srcGoogle, classifyReferrerHost("www.google.com"))
	require.Equal(t, srcGoogle, classifyReferrerHost("news.google.com"))
	require.Equal(t, srcOtherSites, classifyReferrerHost("notgoogle.com"))
	require.Equal(t, srcAI, classifyReferrerHost("copilot.microsoft.com"))
	require.Equal(t, srcFacebook, classifyReferrerHost("l.facebook.com"))
	require.Equal(t, srcFacebook, classifyReferrerHost("lm.facebook.com"))
	require.Equal(t, srcFacebook, classifyReferrerHost("l.instagram.com"))
	require.Equal(t, srcFacebook, classifyReferrerHost("m.me"))
	require.Equal(t, srcOLX, classifyReferrerHost("m.olx.bg"))
	require.Equal(t, srcHomes, classifyReferrerHost("www.homes.bg"))
	require.Equal(t, srcImot, classifyReferrerHost("m.imot.bg"))
	require.Equal(t, srcOink, classifyReferrerHost("www.oink.bg"))
	require.Equal(t, srcBGVakancia, classifyReferrerHost("www.bgvakancia.com"))
	require.Equal(t, srcCasai, classifyReferrerHost("m.casai.com"))
	require.Equal(t, srcDirect, classifyReferrerHost(""))
	src, ok := classifyUTM("weird")
	require.True(t, ok)
	require.Equal(t, srcOtherSites, src)
	require.Equal(t, srcGoogle, classifyVisitSource("google", "facebook.com"))
	require.Equal(t, srcAI, classifyUTMMust(t, "chatgpt.com"))
	require.Equal(t, srcAI, classifyUTMMust(t, "perplexity.ai"))
	require.Equal(t, srcFacebook, classifyUTMMust(t, "facebook.com"))
	require.Equal(t, srcOLX, classifyUTMMust(t, "olx.bg"))
	require.Equal(t, srcAirbnb, classifyUTMMust(t, "airbnb.com"))
	require.Equal(t, srcGoogle, classifyReferrerHost(referrerHostOnly("android-app://com.google.android.googlequicksearchbox/")))
	require.Equal(t, srcOtherSites, classifyReferrerHost("mail.google.com"))
	require.Equal(t, srcOtherSites, classifyReferrerHost("com.google.android.gm"))
}

func classifyUTMMust(t *testing.T, utm string) string {
	t.Helper()
	src, ok := classifyUTM(utm)
	require.True(t, ok)
	return src
}

func TestStatsPeriodComparison(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.FixedZone("EET", 2*3600))
	doc := statsDoc{Since: "2026-12-01", Days: map[string]*statsDay{
		"2026-12-20": {Visits: 10, Views: 20},
		"2026-12-25": {Visits: 5, Views: 7},
	}}
	view := buildStatsView(doc, now, 30)
	require.False(t, view.Empty)
	require.False(t, view.HasEarlier)
	require.Equal(t, 15, view.Visits)
	require.Empty(t, view.VisitsDelta.Text)
	require.Contains(t, view.SincePretty, "2026")

	doc.Since = "2026-10-01"
	doc.Days["2026-11-01"] = &statsDay{Visits: 8, Views: 8}
	view = buildStatsView(doc, now, 30)
	require.True(t, view.HasEarlier)
	require.True(t, view.VisitsDelta.HasEarlier)
	require.NotEmpty(t, view.VisitsDelta.Text)
	require.NotContains(t, view.VisitsDelta.Text, "No earlier data")

	empty := buildStatsView(statsDoc{Days: map[string]*statsDay{}}, now, 30)
	require.True(t, empty.Empty)
	require.Equal(t, "—", empty.RateText)
}

func TestStatsEnquiryCountedOnlyAfterAccept(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Ana", "contact": "ana@example.com", "adults": 2, "children": 0,
		"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3, "total": 900,
		"lang": "en", "form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Host = "vistavilla.test"
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.Header.Set("User-Agent", browserUA)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, 1, art.stats.snapshot().Days[nowSofia().Format("2006-01-02")].Enquiry)

	body["checkin"] = "2027-02-10"
	body["checkout"] = "2027-02-13"
	b, _ = json.Marshal(body)
	req = httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Host = "vistavilla.test"
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	req.Header.Set("X-VV-No-Stats", "1")
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	require.Equal(t, 1, art.stats.snapshot().Days[nowSofia().Format("2006-01-02")].Enquiry)
}

func TestStatsPageNeedsLoginAndPublicHost404(t *testing.T) {
	e, _, _, _ := newAdminTestEcho(t)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/admin/statistics", nil)
	req.Host = "admin.test"
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusFound, rec.Code)
	require.Contains(t, rec.Header().Get("Location"), "/auth/login")

	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/admin/statistics", nil)
	req.Host = "vistavilla.test"
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusNotFound, rec.Code)

	cookie := loginAdmin(t, e)
	req = adminRequest(http.MethodGet, "/admin/statistics")
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Contains(t, rec.Header().Get("X-Robots-Tag"), "noindex")
	html := rec.Body.String()
	require.Contains(t, html, ">Statistics<")
	require.Contains(t, html, "/admin/statistics")
	require.Contains(t, html, "noindex")
	require.Contains(t, html, "No visits counted yet")
	require.NotContains(t, html, "unique visitors")
	require.Contains(t, getAdminHTML(t, e, cookie, "/admin"), "/admin/statistics")
}

func TestStatsPageFilledPeriodAndNoDivisionByZero(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-12-25T12:00:00+02:00")
	art.stats.recordHit(statsHit{Path: "/", Event: "view", Referrer: "olx.bg", Device: "phone", Visit: true})
	art.stats.recordHit(statsHit{Path: "/en/", Event: "view", Device: "computer", Visit: true})
	art.stats.recordHit(statsHit{Event: "enquiry"})
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/statistics?days=7")
	require.Contains(t, html, "aria-current=\"page\">7 days<")
	require.Contains(t, html, "Home (Bulgarian)")
	require.Contains(t, html, "Home (English)")
	require.Contains(t, html, "OLX")
	require.Contains(t, html, "Enquiries per 100 visits")
	require.Contains(t, html, "1 of 2 visits")
	require.NotContains(t, html, "+Inf")
	require.Equal(t, 1, strings.Count(html, "unique visitors"))
	require.Contains(t, html, "count this device")
	require.Contains(t, html, "https://vistavilla.estate/?nostats=1")
	require.Contains(t, html, `role="img"`)
	require.Contains(t, html, "<caption>Visits per day</caption>")
	require.Contains(t, html, "No earlier data to compare with yet.")
	require.NotContains(t, html, `<th scope="col">Change</th>`)
	require.NotContains(t, html, `class="stat-delta"`)
	require.Contains(t, html, "19 Dec")
	require.Contains(t, html, "25 Dec")
	require.Contains(t, html, "Most: 2 on 25 Dec")
}

func TestStatsPageChangeColumnWhenEarlierPeriodExists(t *testing.T) {
	e, art, _, _ := newAdminTestEcho(t)
	t.Setenv("VV_NOW", "2026-12-25T12:00:00+02:00")
	art.stats.mu.Lock()
	art.stats.doc.Since = "2026-10-01"
	art.stats.doc.Days["2026-11-20"] = &statsDay{Visits: 10, Views: 12, DevicePhone: 10, Pages: map[string]int{"/": 12}, Sources: map[string]int{srcOLX: 10}}
	art.stats.doc.Days["2026-12-20"] = &statsDay{Visits: 8, Views: 9, DevicePhone: 8, Pages: map[string]int{"/": 9}, Sources: map[string]int{srcOLX: 8}}
	art.stats.mu.Unlock()
	cookie := loginAdmin(t, e)
	html := getAdminHTML(t, e, cookie, "/admin/statistics")
	require.Contains(t, html, `<th scope="col">Change</th>`)
	require.Contains(t, html, `class="stat-delta"`)
	require.NotContains(t, html, "No earlier data to compare with yet.")
	require.Contains(t, html, "26 Nov")
	require.Contains(t, html, "Most:")
}

func TestStatsParallelHitsSafe(t *testing.T) {
	t.Setenv("VV_NOW", "2026-06-15T12:00:00+03:00")
	s := newStatsStore(filepath.Join(t.TempDir(), "stats.json"))
	var wg sync.WaitGroup
	for i := 0; i < 40; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			s.recordHit(statsHit{Path: "/", Event: "view", Device: "computer", Visit: true})
		}()
	}
	wg.Wait()
	visits, views := s.totals()
	require.Equal(t, 40, visits)
	require.Equal(t, 40, views)
}

func TestReferrerHostOnlyStripsURL(t *testing.T) {
	require.Equal(t, "google.com", referrerHostOnly("https://google.com/search?q=villa"))
	require.Equal(t, "google.com", referrerHostOnly("google.com"))
	require.Equal(t, "", referrerHostOnly("google.com/search"))
}
