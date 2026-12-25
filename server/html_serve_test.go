package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

func doReq(e *echo.Echo, method, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func TestEnglishPageServed(t *testing.T) {
	e := newStaticRouter(t)
	for _, path := range []string{"/en/", "/en"} {
		rec := doReq(e, http.MethodGet, path)
		if path == "/en" {
			require.Equal(t, http.StatusMovedPermanently, rec.Code, path)
			require.Equal(t, "/en/", rec.Header().Get("Location"))
			continue
		}
		require.Equal(t, http.StatusOK, rec.Code, path)
		body := rec.Body.String()
		require.Contains(t, body, `lang="en"`)
		require.Contains(t, body, "Vista Villa: 2-bedroom mountain home in Katarino, near Bansko")
		require.Contains(t, body, "Mountain home with Pirin views")
		require.NotContains(t, body, "Планински дом с гледка към Пирин")
	}
}

func TestHomeNavAndMosaicLabels(t *testing.T) {
	e := newStaticRouter(t)
	bg := doReq(e, http.MethodGet, "/").Body.String()
	en := doReq(e, http.MethodGet, "/en/").Body.String()
	require.Contains(t, bg, ">За дома<")
	require.Contains(t, bg, ">Усетете дома<")
	require.NotContains(t, bg, ">Вилата<")
	require.Contains(t, en, ">The home<")
	require.Contains(t, en, ">Feel the home<")
	require.NotContains(t, en, ">The Villa<")
}

func TestBulgarianPageServed(t *testing.T) {
	e := newStaticRouter(t)
	rec := doReq(e, http.MethodGet, "/")
	require.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	require.Contains(t, body, `lang="bg"`)
	require.Contains(t, body, "Vista Villa: дом с камина под наем в Катарино, до Банско")
	require.Contains(t, body, "Планински дом с гледка към Пирин")
}

func TestIndexHTMLRedirects(t *testing.T) {
	e := newStaticRouter(t)
	rec := doReq(e, http.MethodGet, "/index.html")
	require.Equal(t, http.StatusMovedPermanently, rec.Code)
	require.Equal(t, "/", rec.Header().Get("Location"))

	rec = doReq(e, http.MethodGet, "/en/index.html")
	require.Equal(t, http.StatusMovedPermanently, rec.Code)
	require.Equal(t, "/en/", rec.Header().Get("Location"))

	req := httptest.NewRequest(http.MethodGet, "/en?ref=1", nil)
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusMovedPermanently, rec.Code)
	require.Equal(t, "/en/?ref=1", rec.Header().Get("Location"))
}

func TestHeadPublicOK(t *testing.T) {
	e := newStaticRouter(t)
	for _, path := range []string{"/", "/en", "/sitemap.xml", "/robots.txt"} {
		rec := doReq(e, http.MethodHead, path)
		if path == "/en" {
			require.Equal(t, http.StatusMovedPermanently, rec.Code, path)
			continue
		}
		require.Equal(t, http.StatusOK, rec.Code, path)
		require.Empty(t, rec.Body.Bytes(), path)
	}
	rec := doReq(e, http.MethodHead, "/en/")
	require.Equal(t, http.StatusOK, rec.Code)
	require.Empty(t, rec.Body.Bytes())
}

func TestHTMLNoRelativeAssets(t *testing.T) {
	e := newStaticRouter(t)
	for _, path := range []string{"/", "/en/"} {
		rec := doReq(e, http.MethodGet, path)
		require.Equal(t, http.StatusOK, rec.Code, path)
		body := rec.Body.String()
		re := regexp.MustCompile(`(?:href|src|srcset)="([^"]+)"`)
		var hits []string
		for _, m := range re.FindAllStringSubmatch(body, -1) {
			v := m[1]
			if strings.HasPrefix(v, "/") || strings.HasPrefix(v, "http://") || strings.HasPrefix(v, "https://") ||
				strings.HasPrefix(v, "mailto:") || strings.HasPrefix(v, "tel:") || strings.HasPrefix(v, "#") {
				continue
			}
			hits = append(hits, v)
		}
		require.Empty(t, hits, "relative assets on %s: %v", path, hits)
	}
}

func TestCanonicalHreflang(t *testing.T) {
	e := newStaticRouter(t)
	bg := doReq(e, http.MethodGet, "/").Body.String()
	en := doReq(e, http.MethodGet, "/en/").Body.String()
	require.Contains(t, bg, `rel="canonical" href="https://vistavilla.estate/"`)
	require.Contains(t, en, `rel="canonical" href="https://vistavilla.estate/en/"`)
	for _, body := range []string{bg, en} {
		require.Contains(t, body, `hreflang="bg" href="https://vistavilla.estate/"`)
		require.Contains(t, body, `hreflang="en" href="https://vistavilla.estate/en/"`)
		require.Contains(t, body, `hreflang="x-default" href="https://vistavilla.estate/en/"`)
	}
}

func TestJSONLDVacationRental(t *testing.T) {
	e := newStaticRouter(t)
	for _, path := range []string{"/", "/en/"} {
		body := doReq(e, http.MethodGet, path).Body.String()
		re := regexp.MustCompile(`<script type="application/ld\+json">([\s\S]*?)</script>`)
		m := re.FindStringSubmatch(body)
		require.Len(t, m, 2, path)
		var ld map[string]any
		require.NoError(t, json.Unmarshal([]byte(m[1]), &ld), path)
		require.Equal(t, "VacationRental", ld["@type"])
		require.Equal(t, "vistavilla-estate", ld["identifier"])
		require.Equal(t, "Вила Виста", ld["alternateName"])
		_, hasVillaType := ld["additionalType"]
		require.False(t, hasVillaType, "no additionalType Villa")
		imgs, _ := ld["image"].([]any)
		require.GreaterOrEqual(t, len(imgs), 8)
		place, _ := ld["containsPlace"].(map[string]any)
		require.NotNil(t, place)
		require.Equal(t, "Accommodation", place["@type"])
		_, entire := place["additionalType"]
		require.False(t, entire, "no EntirePlace")
		raw, _ := json.Marshal(ld)
		s := strings.ToLower(string(raw))
		require.NotContains(t, s, `"review"`)
		require.NotContains(t, s, "aggregaterating")
		require.NotContains(t, s, `"price"`)
		require.NotContains(t, s, "entireplace")
		require.NotContains(t, s, "additionaltype")
	}
}

func TestSitemapHreflangLastmod(t *testing.T) {
	e := newStaticRouter(t)
	rec := doReq(e, http.MethodGet, "/sitemap.xml")
	require.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	require.Contains(t, body, "<lastmod>2026-12-25</lastmod>")
	require.Contains(t, body, "<loc>https://vistavilla.estate/</loc>")
	require.Contains(t, body, "<loc>https://vistavilla.estate/en/</loc>")
	require.Contains(t, body, "<loc>https://vistavilla.estate/sabitia-bansko-razlog</loc>")
	require.Contains(t, body, "<loc>https://vistavilla.estate/en/events-bansko-razlog</loc>")
	require.Regexp(t, regexp.MustCompile(`<loc>https://vistavilla.estate/sabitia-bansko-razlog</loc>\s*<lastmod>\d{4}-\d{2}-\d{2}</lastmod>`), body)
	require.Regexp(t, regexp.MustCompile(`<loc>https://vistavilla.estate/en/events-bansko-razlog</loc>\s*<lastmod>\d{4}-\d{2}-\d{2}</lastmod>`), body)
	require.Contains(t, body, `hreflang="bg"`)
	require.Contains(t, body, `hreflang="en"`)
	require.Contains(t, body, `hreflang="x-default"`)
}

func TestPublicRobotsNotShadowedWhenAdminEnabled(t *testing.T) {
	root, err := filepath.Abs("..")
	require.NoError(t, err)
	e, art, _, _ := newAdminTestEcho(t)
	art.cfg.StaticDir = root
	e.Pre(removeTrailingSlashKeepingEnglish())
	registerPublicStatic(e, root)

	do := func(method, path, host string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, nil)
		req.Host = host
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec
	}

	publicGet := do(http.MethodGet, "/robots.txt", "vistavilla.estate")
	require.Equal(t, http.StatusOK, publicGet.Code)
	require.Contains(t, publicGet.Body.String(), "Sitemap:")
	require.NotContains(t, publicGet.Body.String(), "Disallow: /")

	publicHead := do(http.MethodHead, "/robots.txt", "vistavilla.estate")
	require.Equal(t, http.StatusOK, publicHead.Code)
	require.Empty(t, publicHead.Body.Bytes())

	adminGet := do(http.MethodGet, "/robots.txt", "admin.test")
	require.Equal(t, http.StatusOK, adminGet.Code)
	require.Contains(t, adminGet.Body.String(), "Disallow: /")

	for _, path := range []string{"/", "/en/", "/sitemap.xml"} {
		rec := do(http.MethodGet, path, "vistavilla.estate")
		require.Equal(t, http.StatusOK, rec.Code, path)
		if path == "/sitemap.xml" {
			require.Contains(t, rec.Body.String(), "<urlset")
		}
	}
}

func TestAdminHostHidesEnglishPage(t *testing.T) {
	root, err := filepath.Abs("..")
	require.NoError(t, err)
	adminCfg := adminConfig{Enabled: true, Host: "admin.test"}
	e := echo.New()
	e.Use(adminHostOnlyMiddleware(adminCfg))
	registerPublicStatic(e, root)

	for _, path := range []string{"/", "/en", "/en/"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = "admin.test"
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		require.Equal(t, http.StatusNotFound, rec.Code, path)
	}
}

func attrInner(html, attr string) string {
	re := regexp.MustCompile(regexp.QuoteMeta(attr) + `[^>]*>([^<]*)`)
	m := re.FindStringSubmatch(html)
	if len(m) < 2 {
		return ""
	}
	return m[1]
}

func TestServedRateCardsUsePageLanguage(t *testing.T) {
	e := newStaticRouter(t)
	loc, err := time.LoadLocation("Europe/Sofia")
	require.NoError(t, err)

	prev := nowFn
	t.Cleanup(func() { nowFn = prev })

	type want struct {
		week  string
		month string
	}
	cases := []struct {
		name string
		when time.Time
		path string
		want want
	}{
		{"bg-jan", time.Date(2027, 1, 31, 12, 0, 0, 0, loc), "/", want{"€1\u00a0785", "€6\u00a0300"}},
		{"en-jan", time.Date(2027, 1, 31, 12, 0, 0, 0, loc), "/en/", want{"€1,785", "€6,300"}},
		{"bg-feb", time.Date(2027, 2, 1, 0, 0, 0, 0, loc), "/", want{"€2\u00a0082,50", "€7\u00a0350"}},
		{"en-feb", time.Date(2027, 2, 1, 0, 0, 0, 0, loc), "/en/", want{"€2,082.50", "€7,350"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			nowFn = func() time.Time { return tc.when }
			rec := doReq(e, http.MethodGet, tc.path)
			require.Equal(t, http.StatusOK, rec.Code, tc.path)
			body := rec.Body.String()
			require.Equal(t, tc.want.week, attrInner(body, "data-week-eur"), "week %s", tc.path)
			require.Equal(t, tc.want.month, attrInner(body, "data-month-eur"), "month %s", tc.path)
		})
	}
}

func TestHTMLPricesFollowSofiaDate(t *testing.T) {
	e := newStaticRouter(t)
	loc, err := time.LoadLocation("Europe/Sofia")
	require.NoError(t, err)

	prev := nowFn
	t.Cleanup(func() { nowFn = prev })

	nowFn = func() time.Time { return time.Date(2027, 1, 31, 23, 0, 0, 0, loc) }
	jan := doReq(e, http.MethodGet, "/").Body.String()
	require.Contains(t, jan, `id="booking-nightly-rate"`)
	require.Regexp(t, `id="booking-nightly-rate"[^>]*>€300`, jan)

	nowFn = func() time.Time { return time.Date(2027, 2, 1, 0, 0, 0, 0, loc) }
	feb := doReq(e, http.MethodGet, "/").Body.String()
	en := doReq(e, http.MethodGet, "/en/").Body.String()
	for name, body := range map[string]string{"bg": feb, "en": en} {
		require.Regexp(t, `id="booking-nightly-rate"[^>]*>€350`, body, name)
		require.Regexp(t, `id="mobile-bar-rate"[^>]*>€350`, body, name)
		require.NotRegexp(t, `id="booking-nightly-rate"[^>]*>€300`, body, name)
		require.Contains(t, body, `id="booking-future-rate"`)
		future := regexp.MustCompile(`id="booking-future-rate"[^>]*>`).FindString(body)
		require.Contains(t, future, "hidden", name)
	}
}

func TestDockerfileCopiesEnglishPage(t *testing.T) {
	root := filepath.Join("..")
	df, err := os.ReadFile(filepath.Join(root, "Dockerfile"))
	require.NoError(t, err)
	docker := string(df)
	require.Contains(t, docker, "COPY en /static/en")
	require.Contains(t, docker, "sabitia-bansko-razlog.html")
	require.Contains(t, docker, "COPY img /static/img")
}

func TestEventsPagesServed(t *testing.T) {
	e := newStaticRouter(t)
	bg := doReq(e, http.MethodGet, "/sabitia-bansko-razlog")
	en := doReq(e, http.MethodGet, "/en/events-bansko-razlog")
	require.Equal(t, http.StatusOK, bg.Code)
	require.Equal(t, http.StatusOK, en.Code)
	bgBody := bg.Body.String()
	enBody := en.Body.String()

	require.Contains(t, bgBody, `lang="bg"`)
	require.Contains(t, enBody, `lang="en"`)
	require.Contains(t, bgBody, "Събития край Банско и Разлог през 2027 г. | Vista Villa")
	require.Contains(t, enBody, "Events near Bansko and Razlog in 2027 | Vista Villa")
	require.Contains(t, bgBody, `rel="canonical" href="https://vistavilla.estate/sabitia-bansko-razlog"`)
	require.Contains(t, enBody, `rel="canonical" href="https://vistavilla.estate/en/events-bansko-razlog"`)
	for _, body := range []string{bgBody, enBody} {
		require.Contains(t, body, `hreflang="bg" href="https://vistavilla.estate/sabitia-bansko-razlog"`)
		require.Contains(t, body, `hreflang="en" href="https://vistavilla.estate/en/events-bansko-razlog"`)
		require.Contains(t, body, `hreflang="x-default" href="https://vistavilla.estate/en/events-bansko-razlog"`)
		require.NotContains(t, body, `application/ld+json`)
		require.Equal(t, 1, strings.Count(strings.ToLower(body), "<h1"))
	}

	ids := []string{"starchevata", "snowboard-world-cup", "nomad-fest", "bike-fest", "jazz-festival", "pirin-ultra"}
	for _, id := range ids {
		require.Contains(t, bgBody, `id="`+id+`"`)
		require.Contains(t, enBody, `id="`+id+`"`)
	}
	star := strings.Index(bgBody, `id="starchevata"`)
	pirin := strings.Index(bgBody, `id="pirin-ultra"`)
	require.Greater(t, pirin, star)

	require.Contains(t, bgBody, `target="_blank"`)
	require.Contains(t, bgBody, `rel="noopener"`)
	require.Contains(t, bgBody, `href="/#booking"`)
	require.Contains(t, enBody, `href="/en/#booking"`)
	require.Contains(t, bgBody, "Тук можете да проверите дати само за престой във Vista Villa")
	require.Contains(t, enBody, "Here you can check dates only for a stay at Vista Villa")
	require.Contains(t, bgBody, "Международен кукерски карнавал „Старчевата“")
	require.Contains(t, enBody, "Starchevata International Kukeri Carnival")
}

func TestEventsPageRedirects(t *testing.T) {
	e := newStaticRouter(t)
	cases := []struct {
		from string
		to   string
	}{
		{"/sabitia-bansko-razlog/", "/sabitia-bansko-razlog"},
		{"/sabitia-bansko-razlog.html", "/sabitia-bansko-razlog"},
		{"/en/events-bansko-razlog/", "/en/events-bansko-razlog"},
		{"/en/events-bansko-razlog.html", "/en/events-bansko-razlog"},
	}
	for _, tc := range cases {
		rec := doReq(e, http.MethodGet, tc.from)
		require.Equal(t, http.StatusMovedPermanently, rec.Code, tc.from)
		require.Equal(t, tc.to, rec.Header().Get("Location"), tc.from)
		head := doReq(e, http.MethodHead, tc.from)
		require.Equal(t, http.StatusMovedPermanently, head.Code, "HEAD "+tc.from)
		require.Equal(t, tc.to, head.Header().Get("Location"), "HEAD "+tc.from)
	}
}

func TestAPIPostTrailingSlashNotRedirected(t *testing.T) {
	e := echo.New()
	e.Pre(removeTrailingSlashKeepingEnglish())
	e.POST("/api/enquiry", func(c echo.Context) error {
		return c.NoContent(http.StatusNoContent)
	})
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry/", strings.NewReader("{}"))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.NotEqual(t, http.StatusMovedPermanently, rec.Code)
	require.NotEqual(t, http.StatusFound, rec.Code)
	require.Equal(t, http.StatusNoContent, rec.Code)
}

func TestHeadSitemapRobotsNoBody(t *testing.T) {
	e := newStaticRouter(t)
	rec := doReq(e, http.MethodHead, "/sitemap.xml")
	require.Equal(t, http.StatusOK, rec.Code)
	_, _ = io.Copy(io.Discard, rec.Result().Body)
}
