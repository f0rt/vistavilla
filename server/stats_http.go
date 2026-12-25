package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

const statsMaxBody = 2048

var allowedStatsEvents = map[string]bool{
	"view":  true,
	"dates": true,
	"phone": true,
}

type statsClientBody struct {
	Path     string `json:"path"`
	Event    string `json:"event"`
	Referrer string `json:"referrer"`
	UTM      string `json:"utm_source"`
	Device   string `json:"device"`
	Visit    bool   `json:"visit"`
}

func handleStats(stats *statsStore, admin adminConfig, limiter middleware.RateLimiterStore) echo.HandlerFunc {
	return func(c echo.Context) error {
		silent := func() error { return c.NoContent(http.StatusNoContent) }

		if stats == nil {
			return silent()
		}
		if admin.Enabled && admin.hostMatches(c.Request().Host) {
			return silent()
		}
		if !sameOriginRequest(c) {
			return silent()
		}
		if isBotUserAgent(c.Request().Header.Get("User-Agent")) {
			return silent()
		}
		if limiter != nil {
			id := c.RealIP()
			ok, err := limiter.Allow(id)
			if err != nil || !ok {
				return silent()
			}
		}

		body, err := io.ReadAll(io.LimitReader(c.Request().Body, statsMaxBody+1))
		if err != nil || len(body) == 0 || len(body) > statsMaxBody {
			return silent()
		}
		var in statsClientBody
		if json.Unmarshal(body, &in) != nil {
			return silent()
		}
		event := strings.ToLower(strings.TrimSpace(in.Event))
		if !allowedStatsEvents[event] {
			return silent()
		}
		path := strings.TrimSpace(in.Path)
		if !knownPublicPath(path) {
			return silent()
		}
		refHost := referrerHostOnly(in.Referrer)
		reqHost := stripHostPort(c.Request().Host)
		visit := in.Visit && event == "view"
		if visit && refHost != "" && refHost == reqHost {
			visit = false
		}
		device := strings.ToLower(strings.TrimSpace(in.Device))
		if visit && device != "phone" && device != "computer" {
			return silent()
		}
		if !visit {
			device = ""
		}

		stats.recordHit(statsHit{
			Path:     path,
			Event:    event,
			Referrer: refHost,
			UTM:      strings.TrimSpace(in.UTM),
			Device:   device,
			Visit:    visit,
		})
		return silent()
	}
}

func headerNoStats(c echo.Context) bool {
	v := strings.TrimSpace(c.Request().Header.Get("X-VV-No-Stats"))
	return v == "1" || strings.EqualFold(v, "true") || v == "yes"
}

func sameOriginRequest(c echo.Context) bool {
	host := stripHostPort(c.Request().Host)
	if host == "" {
		return false
	}
	if origin := strings.TrimSpace(c.Request().Header.Get("Origin")); origin != "" {
		u, err := url.Parse(origin)
		if err != nil {
			return false
		}
		return stripHostPort(u.Host) == host
	}
	if ref := strings.TrimSpace(c.Request().Header.Get("Referer")); ref != "" {
		u, err := url.Parse(ref)
		if err != nil {
			return false
		}
		return stripHostPort(u.Host) == host
	}
	return false
}

func isBotUserAgent(ua string) bool {
	ua = strings.ToLower(strings.TrimSpace(ua))
	if ua == "" {
		return true
	}
	needles := []string{
		"bot", "crawler", "spider", "slurp", "headless", "phantomjs", "phantom",
		"puppeteer", "playwright", "selenium", "wget", "curl/", "python-requests",
		"go-http-client", "httpie", "scrapy", "facebookexternalhit", "ia_archiver",
		"preview", "monitor", "uptime", "pingdom", "statuscake",
	}
	for _, n := range needles {
		if strings.Contains(ua, n) {
			return true
		}
	}
	return false
}
