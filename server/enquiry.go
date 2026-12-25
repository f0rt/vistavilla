package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

type enquiryInput struct {
	Name            string  `json:"name" form:"name"`
	Contact         string  `json:"contact" form:"contact"`
	Note            string  `json:"note" form:"note"`
	Optin           bool    `json:"optin" form:"optin"`
	Checkin         string  `json:"checkin" form:"checkin"`
	Checkout        string  `json:"checkout" form:"checkout"`
	Adults          int     `json:"adults" form:"adults"`
	Children        int     `json:"children" form:"children"`
	Promo           string  `json:"promo" form:"promo"`
	Nights          int     `json:"nights" form:"nights"`
	Total           float64 `json:"total" form:"total"`
	Lang            string  `json:"lang" form:"lang"`
	Website         string  `json:"website" form:"website"`
	FormStartedAt   int64   `json:"form_started_at" form:"form_started_at"`
	ClientTimestamp int64   `json:"client_timestamp" form:"client_timestamp"`
}

type enquiryRecord struct {
	ReceivedAt              time.Time `json:"received_at"`
	IP                      string    `json:"ip"`
	Name                    string    `json:"name"`
	Contact                 string    `json:"contact"`
	Note                    string    `json:"note,omitempty"`
	Optin                   bool      `json:"optin"`
	Checkin                 string    `json:"checkin,omitempty"`
	Checkout                string    `json:"checkout,omitempty"`
	Adults                  int       `json:"adults"`
	Children                int       `json:"children"`
	Promo                   string    `json:"promo,omitempty"`
	Nights                  int       `json:"nights,omitempty"`
	TotalEur                float64   `json:"total_eur"`
	ClientTotalEur          float64   `json:"client_total_eur,omitempty"`
	PrePromoTotalEur        float64   `json:"pre_promo_total_eur,omitempty"`
	BookingPromoApplied     bool      `json:"booking_promo_applied,omitempty"`
	BookingPromoPerNightEur float64   `json:"booking_promo_per_night_eur,omitempty"`
	BookingPromoDiscountEur float64   `json:"booking_promo_discount_eur,omitempty"`
	Lang                    string    `json:"lang"`
	TotalMismatch           bool      `json:"client_total_mismatch,omitempty"`
}

type serverConfig struct {
	StaticDir            string
	EnquiryLogPath       string
	NewsletterLogPath    string
	ReservationsPath     string
	AdminPublicURL       string
	AdminEnabled         bool
	BookingPromo         bookingPromoConfig
	BookingRules         bookingRulesConfig
	SMTPHost             string
	SMTPPort             string
	SMTPUser             string
	SMTPPass             string
	EnquiryTo            string
	EnquiryFrom          string
	EnquiryRecipients    []string
	TelegramToken        string
	TelegramChatID       string
	MinFillSeconds       float64
	SMTPDialTimeout      time.Duration
	SMTPTotalTimeout     time.Duration
	EnquiryWebhookURL    string
	EnquiryWebhookSecret string
}

func loadConfig() serverConfig {
	return serverConfig{
		StaticDir:            envOr("STATIC_DIR", "."),
		EnquiryLogPath:       envOr("ENQUIRY_LOG_PATH", "/data/enquiries.jsonl"),
		NewsletterLogPath:    envOr("NEWSLETTER_LOG_PATH", "/data/newsletter.jsonl"),
		ReservationsPath:     envOr("RESERVATIONS_PATH", "/data/reservations.json"),
		BookingPromo:         loadBookingPromoConfig(),
		BookingRules:         loadBookingRulesConfig(),
		SMTPHost:             envOr("SMTP_HOST", "smtp-relay.brevo.com"),
		SMTPPort:             envOr("SMTP_PORT", "2525"),
		SMTPUser:             os.Getenv("SMTP_USER"),
		SMTPPass:             os.Getenv("SMTP_PASS"),
		EnquiryTo:            os.Getenv("ENQUIRY_TO"),
		EnquiryFrom:          os.Getenv("ENQUIRY_FROM"),
		TelegramToken:        os.Getenv("TELEGRAM_BOT_TOKEN"),
		TelegramChatID:       os.Getenv("TELEGRAM_CHAT_ID"),
		MinFillSeconds:       envFloat("MIN_FILL_SECONDS", 3),
		EnquiryWebhookURL:    strings.TrimSpace(os.Getenv("ENQUIRY_WEBHOOK_URL")),
		EnquiryWebhookSecret: strings.TrimSpace(os.Getenv("ENQUIRY_WEBHOOK_SECRET")),
	}
}

func envFloat(key string, def float64) float64 {
	if v := os.Getenv(key); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			return f
		}
	}
	return def
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func bindEnquiry(c echo.Context) (enquiryInput, error) {
	var in enquiryInput
	ct := c.Request().Header.Get("Content-Type")
	if strings.HasPrefix(ct, "application/json") {
		if err := c.Bind(&in); err != nil {
			return in, err
		}
		return in, nil
	}
	if err := c.Bind(&in); err != nil {
		return in, err
	}
	// form values for bool/int may need coercion from Bind — echo handles most
	if in.Adults == 0 {
		if a := c.FormValue("adults"); a != "" {
			in.Adults, _ = strconv.Atoi(a)
		}
	}
	if in.Children == 0 && c.FormValue("children") != "" {
		in.Children, _ = strconv.Atoi(c.FormValue("children"))
	}
	if in.Nights == 0 && c.FormValue("nights") != "" {
		in.Nights, _ = strconv.Atoi(c.FormValue("nights"))
	}
	if in.Total == 0 && c.FormValue("total") != "" {
		in.Total, _ = strconv.ParseFloat(c.FormValue("total"), 64)
	}
	if c.FormValue("optin") == "true" || c.FormValue("optin") == "yes" || c.FormValue("optin") == "1" {
		in.Optin = true
	}
	return in, nil
}

func handleEnquiry(cfg serverConfig, store *reservationStore) echo.HandlerFunc {
	return handleEnquiryStats(cfg, store, nil)
}

func handleEnquiryStats(cfg serverConfig, store *reservationStore, stats *statsStore) echo.HandlerFunc {
	return func(c echo.Context) error {
		in, err := bindEnquiry(c)
		if err != nil {
			return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid body"})
		}

		lang := strings.ToLower(strings.TrimSpace(in.Lang))
		if lang != "en" {
			lang = "bg"
		}

		if strings.TrimSpace(in.Website) != "" {
			return c.JSON(http.StatusOK, map[string]bool{"ok": true})
		}

		started := in.FormStartedAt
		if started == 0 {
			started = in.ClientTimestamp
		}
		if cfg.MinFillSeconds > 0 && started > 0 {
			elapsed := float64(time.Now().UnixMilli()-started) / 1000
			if elapsed < cfg.MinFillSeconds {
				return c.JSON(http.StatusOK, map[string]bool{"ok": true})
			}
		}

		errs, pricing, validated := validateEnquiry(in, lang, cfg, time.Now())
		if !validated {
			return c.JSON(http.StatusOK, map[string]bool{"ok": true})
		}
		if len(errs) > 0 {
			return c.JSON(http.StatusUnprocessableEntity, map[string]any{"errors": errs})
		}

		total := 0.0
		nights := 0
		if pricing != nil {
			total = pricing.GrandTotalEur
			nights = pricing.Nights
			if pricing.ClientTotalMismatch {
				log.Printf("enquiry total mismatch: client=%v server=%v name=%q", in.Total, total, in.Name)
			}
		} else if in.Nights > 0 {
			nights = in.Nights
			total = in.Total
		}

		rec := enquiryRecord{
			ReceivedAt:          time.Now().UTC(),
			IP:                  c.RealIP(),
			Name:                strings.TrimSpace(in.Name),
			Contact:             strings.TrimSpace(in.Contact),
			Note:                strings.TrimSpace(in.Note),
			Optin:               in.Optin,
			Checkin:             in.Checkin,
			Checkout:            in.Checkout,
			Adults:              in.Adults,
			Children:            in.Children,
			Promo:               strings.TrimSpace(in.Promo),
			Nights:              nights,
			TotalEur:            total,
			ClientTotalEur:      in.Total,
			Lang:                lang,
			TotalMismatch:       pricing != nil && pricing.ClientTotalMismatch,
			BookingPromoApplied: pricing != nil && pricing.BookingPromoApplied,
		}
		if pricing != nil {
			if pricing.BookingPromoApplied {
				rec.BookingPromoPerNightEur = pricing.BookingPromoPerNightEur
				rec.BookingPromoDiscountEur = pricing.BookingPromoDiscountEur
				rec.PrePromoTotalEur = pricing.PrePromoTotalEur
			}
		}

		resID, err := store.insertFromEnquiry(rec)
		if errors.Is(err, errDatesUnavailable) {
			return c.JSON(http.StatusUnprocessableEntity, map[string]any{
				"errors": map[string]string{"checkout": enquiryDatesUnavailableMsg(lang)},
			})
		}
		if err != nil {
			log.Printf("reservation save failed: %v", err)
			return c.JSON(http.StatusServiceUnavailable, map[string]string{
				"error": msg(lang,
					"Възникна проблем при изпращането. Моля, опитайте отново.",
					"Something went wrong while sending your request. Please try again."),
			})
		}

		go deliverEnquiry(cfg, rec, resID)
		go deliverEnquiryWebhook(cfg, resID, rec.ReceivedAt)

		if stats != nil && !headerNoStats(c) {
			stats.recordHit(statsHit{Event: "enquiry"})
		}

		return c.JSON(http.StatusOK, map[string]bool{"ok": true})
	}
}

func appendEnquiryLog(path string, rec enquiryRecord) error {
	if dir := filepathDir(path); dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	line, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	_, err = f.Write(append(line, '\n'))
	return err
}

func filepathDir(path string) string {
	if i := strings.LastIndex(path, "/"); i >= 0 {
		return path[:i]
	}
	return ""
}

func deliverEnquiry(cfg serverConfig, rec enquiryRecord, resID string) {
	body := formatEnquiryEmail(rec, cfg, resID)
	subject := enquirySubject(rec)
	replyTo := guestReplyTo(rec.Contact)
	if cfg.SMTPHost != "" && cfg.EnquiryFrom != "" && len(cfg.EnquiryRecipients) > 0 {
		if err := sendSMTP(cfg, cfg.EnquiryRecipients, subject, body, replyTo); err != nil {
			log.Printf("smtp delivery failed: %v", err)
		}
	}
	if cfg.TelegramToken != "" && cfg.TelegramChatID != "" {
		if err := sendTelegram(cfg.TelegramToken, cfg.TelegramChatID, subject+"\n\n"+body); err != nil {
			log.Printf("telegram delivery failed: %v", err)
		}
	}
}

func formatEnquiryEmail(rec enquiryRecord, cfg serverConfig, resID string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Име / Name: %s\n", rec.Name)
	fmt.Fprintf(&b, "Контакт / Contact: %s\n", rec.Contact)
	if rec.Checkin != "" {
		fmt.Fprintf(&b, "Дати / Dates: %s – %s (%d nights)\n", rec.Checkin, rec.Checkout, rec.Nights)
	}
	fmt.Fprintf(&b, "Гости / Guests: %d adults, %d children\n", rec.Adults, rec.Children)
	if rec.Promo != "" {
		fmt.Fprintf(&b, "Промо / Promo: %s\n", rec.Promo)
	}
	if rec.BookingPromoApplied {
		fmt.Fprintf(&b, "Промо резервация / Booking promo: €%.2f/night × %d nights = −€%.2f (сума / subtotal: €%.2f)\n",
			rec.BookingPromoPerNightEur, rec.Nights, rec.BookingPromoDiscountEur, rec.PrePromoTotalEur)
	}
	fmt.Fprintf(&b, "Общо / Total: €%.2f\n", rec.TotalEur)
	if rec.Note != "" {
		fmt.Fprintf(&b, "\nСъобщение / Message:\n%s\n", rec.Note)
	}
	fmt.Fprintf(&b, "Opt-in: %v\n", rec.Optin)
	fmt.Fprintf(&b, "Lang: %s\n", rec.Lang)
	if cfg.AdminEnabled && resID != "" {
		url := strings.TrimRight(cfg.AdminPublicURL, "/") + "/admin/reservations/" + resID
		fmt.Fprintf(&b, "Admin: %s\n", url)
	}
	return b.String()
}
