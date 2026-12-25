package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

func envInt(key string, def int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return def
}

func main() {
	trustedProxies, err := parseTrustedProxies(os.Getenv("TRUSTED_PROXIES"))
	if err != nil {
		log.Fatal(err)
	}
	if list := formatTrustedProxies(trustedProxies); len(list) == 0 {
		log.Print("TRUSTED_PROXIES: (empty) rate limit uses direct peer IP; X-Forwarded-For ignored")
	} else {
		log.Printf("TRUSTED_PROXIES: %s", strings.Join(list, ", "))
	}

	cfg := loadConfig()
	logEnquiryWebhookStartup(cfg)
	recipients, err := resolveEnquiryRecipients(cfg)
	if err != nil {
		log.Fatal(err)
	}
	cfg.EnquiryRecipients = recipients

	adminCfg := loadAdminConfig()
	cfg.AdminEnabled = adminCfg.Enabled
	cfg.AdminPublicURL = adminCfg.PublicURL

	backup := newBackupManager(adminCfg.BackupDir, filepath.Join(filepathDir(adminCfg.ReservationsPath), "backup_status.json"), adminCfg.BackupKeep)
	backup.loadStatus()

	store := newReservationStore(adminCfg.ReservationsPath, func() {
		backup.afterReservationWrite(adminCfg.ReservationsPath)
	})
	store.onPreMigrate = backup.writePreMigrationCopy
	if err := store.load(); err != nil && !os.IsNotExist(err) {
		log.Printf("reservation store load failed: %v", err)
	}
	if err := runMigrationIfNeeded(cfg, store); err != nil {
		log.Printf("migration failed: %v", err)
		adminCfg.Enabled = false
		cfg.AdminEnabled = false
	} else if adminCfg.Enabled && len(store.doc.Reservations) > 0 || fileExists(adminCfg.ReservationsPath) {
		if fileExists(adminCfg.ReservationsPath) && backup.status.At.IsZero() {
			backup.afterReservationWrite(adminCfg.ReservationsPath)
		}
	}

	statsPath := envOr("STATS_PATH", filepath.Join(filepathDir(adminCfg.ReservationsPath), "stats.json"))
	stats := newStatsStore(statsPath)
	stats.startFlusher()

	var mailer mailSender = &smtpGuestMailer{cfg: cfg}
	adminRT := newAdminRuntime(cfg, adminCfg, store, backup, mailer, trustedProxies)
	adminRT.stats = stats

	e := echo.New()
	e.HideBanner = true
	e.IPExtractor = ipExtractorForTrustedProxies(trustedProxies)
	e.Pre(removeTrailingSlashKeepingEnglish())
	e.Use(middleware.Secure())
	e.Use(middleware.Gzip())
	e.Use(middleware.BodyLimit("16K"))
	e.Use(hostGateMiddleware(adminCfg))
	e.Use(adminHostOnlyMiddleware(adminCfg))
	e.Use(noindexMiddleware())

	rateMax := 5
	if v := os.Getenv("ENQUIRY_RATE_LIMIT"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			rateMax = n
		}
	}
	enquiryLimiter := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: newIPRateStore(rateMax, 10*time.Minute),
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, map[string]string{
				"error": "rate limit exceeded",
			})
		},
	})
	oauthLimiter := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: newIPRateStore(20, 10*time.Minute),
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.String(http.StatusTooManyRequests, "rate limit exceeded")
		},
	})
	statsLimiter := newIPRateStore(120, time.Minute)

	staticRoot, err := filepath.Abs(cfg.StaticDir)
	if err != nil {
		log.Fatal(err)
	}

	registerAdminRoutes(e, adminRT, oauthLimiter)

	e.GET("/healthz", func(c echo.Context) error {
		if adminCfg.Enabled && adminCfg.hostMatches(c.Request().Host) {
			return c.NoContent(http.StatusNoContent)
		}
		return c.NoContent(http.StatusOK)
	})

	api := e.Group("/api")
	api.GET("/promo", handlePromoAPI(cfg.BookingPromo))
	api.GET("/config", handleConfigAPI(cfg.BookingRules))
	api.GET("/availability", handleAvailabilityAPI(store))
	if rateMax > 0 {
		api.POST("/enquiry", handleEnquiryStats(cfg, store, stats), enquiryLimiter)
		api.POST("/newsletter", handleNewsletter(cfg), enquiryLimiter)
	} else {
		api.POST("/enquiry", handleEnquiryStats(cfg, store, stats))
		api.POST("/newsletter", handleNewsletter(cfg))
	}
	api.POST("/stats", handleStats(stats, adminCfg, statsLimiter))

	registerPublicStatic(e, staticRoot)

	if adminCfg.Enabled {
		go func() {
			tick := time.NewTicker(time.Second)
			defer tick.Stop()
			for range tick.C {
				adminRT.processDueSends(adminRT.nowTime())
			}
		}()
	}

	addr := envOr("PORT", "8080")
	log.Printf("listening on :%s static=%s reservations=%s", addr, staticRoot, adminCfg.ReservationsPath)
	go func() {
		ch := make(chan os.Signal, 1)
		signal.Notify(ch, os.Interrupt, syscall.SIGTERM)
		<-ch
		stats.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = e.Shutdown(ctx)
	}()
	if err := e.Start(":" + addr); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
	stats.Close()
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

func staticFile(root string, c echo.Context) error {
	urlPath := c.Request().URL.Path
	if urlPath == "/" {
		urlPath = "/index.html"
	}
	clean := filepath.Clean(urlPath)
	if strings.Contains(clean, "..") {
		return serveNotFound(c)
	}
	full := filepath.Join(root, filepath.FromSlash(strings.TrimPrefix(clean, "/")))
	info, err := os.Stat(full)
	if err != nil || info.IsDir() {
		return serveNotFound(c)
	}

	ext := strings.ToLower(filepath.Ext(full))
	cache := "public, max-age=3600"
	if ext == ".html" {
		cache = "no-cache"
	}
	c.Response().Header().Set("Cache-Control", cache)
	return c.File(full)
}
