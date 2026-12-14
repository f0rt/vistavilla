package main

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

func main() {
	cfg := loadConfig()
	e := echo.New()
	e.HideBanner = true
	e.Pre(middleware.RemoveTrailingSlash())
	e.Use(middleware.Secure())
	e.Use(middleware.Gzip())
	e.Use(middleware.BodyLimit("16K"))

	enquiryLimiter := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: newIPRateStore(5, 10*time.Minute),
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, map[string]string{
				"error": "rate limit exceeded",
			})
		},
	})

	staticRoot, err := filepath.Abs(cfg.StaticDir)
	if err != nil {
		log.Fatal(err)
	}

	e.GET("/healthz", func(c echo.Context) error {
		return c.NoContent(http.StatusOK)
	})

	api := e.Group("/api")
	api.POST("/enquiry", handleEnquiry(cfg), enquiryLimiter)
	api.POST("/newsletter", handleNewsletter(cfg), enquiryLimiter)

	e.GET("/*", func(c echo.Context) error {
		if strings.HasPrefix(c.Request().URL.Path, "/api/") {
			return echo.NotFoundHandler(c)
		}
		return staticFile(staticRoot, c)
	})

	addr := envOr("PORT", "8080")
	log.Printf("listening on :%s static=%s log=%s", addr, staticRoot, cfg.EnquiryLogPath)
	if err := e.Start(":" + addr); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func staticFile(root string, c echo.Context) error {
	urlPath := c.Request().URL.Path
	if urlPath == "/" {
		urlPath = "/index.html"
	}
	clean := filepath.Clean(urlPath)
	if strings.Contains(clean, "..") {
		return echo.NotFoundHandler(c)
	}
	full := filepath.Join(root, filepath.FromSlash(strings.TrimPrefix(clean, "/")))
	info, err := os.Stat(full)
	if err != nil || info.IsDir() {
		return echo.NotFoundHandler(c)
	}

	ext := strings.ToLower(filepath.Ext(full))
	cache := "public, max-age=3600"
	if ext == ".html" {
		cache = "no-cache"
	}
	c.Response().Header().Set("Cache-Control", cache)
	return c.File(full)
}