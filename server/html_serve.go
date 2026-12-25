package main

import (
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

var nowFn = time.Now

type siteRates struct {
	changeDate time.Time
	current    float64
	next       float64
	weekJan    float64
	weekFeb    float64
	monthJan   float64
	monthFeb   float64
}

func nowSofia() time.Time {
	loc, err := time.LoadLocation("Europe/Sofia")
	if err != nil {
		loc = time.FixedZone("EET", 2*3600)
	}
	if v := os.Getenv("VV_NOW"); v != "" {
		if t, err := time.Parse(time.RFC3339, v); err == nil {
			return t.In(loc)
		}
	}
	return nowFn().In(loc)
}

func originalURLPath(r *http.Request) string {
	raw := r.RequestURI
	if raw == "" {
		return r.URL.Path
	}
	u, err := url.Parse(raw)
	if err != nil || u.Path == "" {
		return r.URL.Path
	}
	return u.Path
}

func redirectKeepQuery(c echo.Context, path string) error {
	loc := path
	if q := c.Request().URL.RawQuery; q != "" {
		loc = path + "?" + q
	}
	return c.Redirect(http.StatusMovedPermanently, loc)
}

func removeTrailingSlashKeepingEnglish() echo.MiddlewareFunc {
	return middleware.RemoveTrailingSlashWithConfig(middleware.TrailingSlashConfig{
		Skipper: func(c echo.Context) bool {
			p := originalURLPath(c.Request())
			if p == "/en" || p == "/en/" {
				return true
			}
			method := c.Request().Method
			if method != http.MethodGet && method != http.MethodHead {
				return false
			}
			if !strings.HasSuffix(p, "/") || p == "/" {
				return false
			}
			trimmed := strings.TrimSuffix(p, "/")
			page, ok := lookupPublicPageByPath(trimmed)
			return ok && page.Path == trimmed
		},
	})
}

type publicHTMLPage struct {
	Path string
	File string
	Lang string
	Name string
}

func publicHTMLPages() []publicHTMLPage {
	return []publicHTMLPage{
		{Path: "/", File: "index.html", Lang: "bg", Name: "Home"},
		{Path: "/en/", File: "en/index.html", Lang: "en", Name: "Home"},
		{Path: "/sabitia-bansko-razlog", File: "sabitia-bansko-razlog.html", Lang: "bg", Name: "Events"},
		{Path: "/en/events-bansko-razlog", File: "en/events-bansko-razlog.html", Lang: "en", Name: "Events"},
		{Path: "/ski-bansko-katarino", File: "ski-bansko-katarino.html", Lang: "bg", Name: "Skiing"},
		{Path: "/en/skiing-bansko-katarino", File: "en/skiing-bansko-katarino.html", Lang: "en", Name: "Skiing"},
		{Path: "/kak-da-stignete-ot-sofia", File: "kak-da-stignete-ot-sofia.html", Lang: "bg", Name: "Getting here"},
		{Path: "/en/getting-here-from-sofia", File: "en/getting-here-from-sofia.html", Lang: "en", Name: "Getting here"},
		{Path: "/sedmichen-i-mesechen-prestoy", File: "sedmichen-i-mesechen-prestoy.html", Lang: "bg", Name: "Weekly and monthly stays"},
		{Path: "/en/weekly-and-monthly-stays", File: "en/weekly-and-monthly-stays.html", Lang: "en", Name: "Weekly and monthly stays"},
	}
}

func lookupPublicPageByPath(path string) (publicHTMLPage, bool) {
	for _, p := range publicHTMLPages() {
		if p.Path == path {
			return p, true
		}
	}
	return publicHTMLPage{}, false
}

func lookupPublicPageByFile(urlPath string) (publicHTMLPage, bool) {
	clean := strings.TrimPrefix(urlPath, "/")
	for _, p := range publicHTMLPages() {
		if p.File == clean {
			return p, true
		}
	}
	return publicHTMLPage{}, false
}

func registerPublicStatic(e *echo.Echo, staticRoot string) {
	h := func(c echo.Context) error {
		if strings.HasPrefix(c.Request().URL.Path, "/api/") {
			return serveNotFound(c)
		}
		return servePublic(staticRoot, c)
	}
	e.GET("/*", h)
	e.HEAD("/*", h)
}

func servePublic(root string, c echo.Context) error {
	orig := originalURLPath(c.Request())
	if orig == "/en" {
		return redirectKeepQuery(c, "/en/")
	}
	if page, ok := lookupPublicPageByFile(orig); ok && orig != page.Path {
		return redirectKeepQuery(c, page.Path)
	}
	if strings.HasSuffix(orig, "/") && orig != "/" {
		trimmed := strings.TrimSuffix(orig, "/")
		if page, ok := lookupPublicPageByPath(trimmed); ok && page.Path == trimmed {
			return redirectKeepQuery(c, page.Path)
		}
	}

	path := c.Request().URL.Path
	if page, ok := lookupPublicPageByPath(orig); ok {
		return servePageHTML(root, page.File, page.Lang, c)
	}
	if page, ok := lookupPublicPageByPath(path); ok {
		return servePageHTML(root, page.File, page.Lang, c)
	}
	return staticFile(root, c)
}

func servePageHTML(root, rel, lang string, c echo.Context) error {
	full := filepath.Join(root, filepath.FromSlash(rel))
	raw, err := os.ReadFile(full)
	if err != nil {
		return serveNotFound(c)
	}
	rates, err := loadSiteRates(root)
	if err != nil {
		return err
	}
	if lang == "" {
		lang = "bg"
		if strings.HasPrefix(filepath.ToSlash(rel), "en/") {
			lang = "en"
		}
	}
	body := rewriteHTMLPrices(string(raw), rates, nowSofia(), lang)
	c.Response().Header().Set("Cache-Control", "no-cache")
	if c.Request().Method == http.MethodHead {
		c.Response().Header().Set("Content-Type", "text/html; charset=utf-8")
		c.Response().Header().Set("Content-Length", strconv.Itoa(len(body)))
		return c.NoContent(http.StatusOK)
	}
	return c.Blob(http.StatusOK, "text/html; charset=utf-8", []byte(body))
}

func loadSiteRates(root string) (siteRates, error) {
	var out siteRates
	cfg, err := os.ReadFile(filepath.Join(root, "js", "config.js"))
	if err != nil {
		return out, err
	}
	pr, err := os.ReadFile(filepath.Join(root, "js", "pricing.js"))
	if err != nil {
		return out, err
	}
	cfgS := string(cfg)
	prS := string(pr)

	change := firstString(cfgS, `rateChangeDate:\s*'([0-9-]+)'`)
	loc, locErr := time.LoadLocation("Europe/Sofia")
	if locErr != nil {
		loc = time.FixedZone("EET", 2*3600)
	}
	if t, ok := parseIsoDate(change); ok {
		y, m, d := t.Date()
		out.changeDate = time.Date(y, m, d, 0, 0, 0, 0, loc)
	}

	currentBlock := firstString(cfgS, `currentTier:\s*\{([^}]*)\}`)
	nextBlock := firstString(cfgS, `nextTier:\s*\{([^}]*)\}`)
	out.current = firstFloat(currentBlock, `nightlyEur:\s*([0-9.]+)`)
	out.next = firstFloat(nextBlock, `nightlyEur:\s*([0-9.]+)`)
	out.weekJan = firstFloat(prS, `RATE_CARD_WEEKLY_JAN_EUR\s*=\s*([0-9.]+)`)
	out.weekFeb = firstFloat(prS, `RATE_CARD_WEEKLY_FEB_EUR\s*=\s*([0-9.]+)`)
	out.monthJan = firstFloat(prS, `RATE_CARD_MONTHLY_JAN_EUR\s*=\s*([0-9.]+)`)
	out.monthFeb = firstFloat(prS, `RATE_CARD_MONTHLY_FEB_EUR\s*=\s*([0-9.]+)`)
	return out, nil
}

func firstString(src, pattern string) string {
	re := regexp.MustCompile(pattern)
	m := re.FindStringSubmatch(src)
	if len(m) < 2 {
		return ""
	}
	return m[1]
}

func firstFloat(src, pattern string) float64 {
	s := firstString(src, pattern)
	if s == "" {
		return 0
	}
	n, _ := strconv.ParseFloat(s, 64)
	return n
}

func rewriteHTMLPrices(html string, rates siteRates, now time.Time, lang string) string {
	after := !now.Before(rates.changeDate)
	nightly := rates.current
	week := rates.weekJan
	month := rates.monthJan
	if after {
		nightly = rates.next
		week = rates.weekFeb
		month = rates.monthFeb
	}
	html = replaceInnerByID(html, "booking-nightly-rate", formatEurHTML(nightly, lang))
	html = replaceInnerByID(html, "mobile-bar-rate", formatEurHTML(nightly, lang))
	html = replaceInnerByID(html, "hero-offer-total", formatEurHTML(nightly, lang))
	html = replaceInnerByAttr(html, "data-week-eur", formatEurHTML(week, lang))
	html = replaceInnerByAttr(html, "data-month-eur", formatEurHTML(month, lang))
	if after {
		html = setHiddenByID(html, "booking-future-rate")
		html = setHiddenByClass(html, "rate-card__sub")
		html = setHiddenByID(html, "hero-promo-badge")
	}
	return html
}

func replaceInnerByID(html, id, inner string) string {
	re := regexp.MustCompile(`(id="` + regexp.QuoteMeta(id) + `"[^>]*>)([^<]*)`)
	return re.ReplaceAllString(html, `${1}`+inner)
}

func replaceInnerByAttr(html, attr, inner string) string {
	re := regexp.MustCompile(`(` + regexp.QuoteMeta(attr) + `[^>]*>)([^<]*)`)
	return re.ReplaceAllString(html, `${1}`+inner)
}

func setHiddenByID(html, id string) string {
	re := regexp.MustCompile(`<[^>]*id="` + regexp.QuoteMeta(id) + `"[^>]*>`)
	return re.ReplaceAllStringFunc(html, addHiddenAttr)
}

func setHiddenByClass(html, class string) string {
	re := regexp.MustCompile(`<[^>]*class="[^"]*` + regexp.QuoteMeta(class) + `[^"]*"[^>]*>`)
	return re.ReplaceAllStringFunc(html, addHiddenAttr)
}

func addHiddenAttr(tag string) string {
	if strings.Contains(tag, " hidden") || strings.Contains(tag, "hidden>") || strings.Contains(tag, `hidden="`) {
		return tag
	}
	return strings.TrimSuffix(tag, ">") + " hidden>"
}

func formatEurHTML(amount float64, lang string) string {
	cents := int(amount*100 + 0.5)
	neg := cents < 0
	if neg {
		cents = -cents
	}
	whole := cents / 100
	frac := cents % 100
	sign := ""
	if neg {
		sign = "−"
	}
	if lang == "bg" {
		w := strconv.Itoa(whole)
		var b strings.Builder
		n := len(w)
		for i, ch := range w {
			if i > 0 && (n-i)%3 == 0 {
				b.WriteRune('\u00A0')
			}
			b.WriteRune(ch)
		}
		body := b.String()
		if frac != 0 {
			body += "," + pad2(frac)
		}
		return sign + "€" + body
	}
	w := strconv.Itoa(whole)
	var b strings.Builder
	n := len(w)
	for i, ch := range w {
		if i > 0 && (n-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(ch)
	}
	body := b.String()
	if frac != 0 {
		body += "." + pad2(frac)
	}
	return sign + "€" + body
}

func pad2(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}
