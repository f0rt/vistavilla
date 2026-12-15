package main

import (
	"os"
	"strconv"
	"strings"
	"time"
)

type bookingPromoConfig struct {
	PerNightEur    float64
	EndExclusive   time.Time
	EndDateISO     string
	MinNights      int
	MinTotalEur    float64
	MinLeadDays    int
	StacksWithCode bool
	sofia          *time.Location
}

func loadBookingPromoConfig() bookingPromoConfig {
	loc, err := time.LoadLocation("Europe/Sofia")
	if err != nil {
		loc = time.FixedZone("EET", 2*3600)
	}
	cfg := bookingPromoConfig{
		MinNights:      2,
		MinTotalEur:    0,
		MinLeadDays:    4,
		StacksWithCode: true,
		sofia:          loc,
	}
	if v := os.Getenv("PROMO_STACKS_WITH_CODE"); v != "" {
		lower := strings.ToLower(strings.TrimSpace(v))
		cfg.StacksWithCode = lower != "false" && lower != "0" && lower != "no"
	}
	if v := strings.TrimSpace(os.Getenv("PROMO_PER_NIGHT_EUR")); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			cfg.PerNightEur = f
		}
	}
	if v := strings.TrimSpace(os.Getenv("PROMO_MIN_NIGHTS")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			cfg.MinNights = n
		}
	}
	if v := strings.TrimSpace(os.Getenv("PROMO_MIN_TOTAL_EUR")); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			cfg.MinTotalEur = f
		}
	}
	if v := strings.TrimSpace(os.Getenv("PROMO_MIN_LEAD_DAYS")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 {
			cfg.MinLeadDays = n
		}
	}
	endStr := strings.TrimSpace(os.Getenv("PROMO_END"))
	if endStr != "" {
		endDay, ok := parseIsoDate(endStr)
		if ok {
			cfg.EndDateISO = endStr
			y, m, d := endDay.Date()
			cfg.EndExclusive = time.Date(y, m, d+1, 0, 0, 0, 0, loc)
		}
	}
	return cfg
}

func (cfg bookingPromoConfig) activeAt(bookingTime time.Time) bool {
	if cfg.PerNightEur <= 0 || cfg.EndExclusive.IsZero() {
		return false
	}
	return bookingTime.In(cfg.sofia).Before(cfg.EndExclusive)
}

type promoPublic struct {
	Active         bool    `json:"active"`
	PerNight       float64 `json:"perNight"`
	Until          string  `json:"until"`
	MinNights      int     `json:"minNights"`
	MinLeadDays    int     `json:"minLeadDays"`
	StacksWithCode bool    `json:"stacksWithCode"`
}

func (cfg bookingPromoConfig) publicAt(now time.Time) promoPublic {
	out := promoPublic{
		Active:      false,
		PerNight:    0,
		Until:       cfg.EndDateISO,
		MinNights:   cfg.MinNights,
		MinLeadDays: cfg.MinLeadDays,
	}
	if cfg.PerNightEur <= 0 || cfg.EndDateISO == "" {
		return out
	}
	out.PerNight = cfg.PerNightEur
	out.StacksWithCode = cfg.StacksWithCode
	out.Active = cfg.activeAt(now)
	return out
}

// calendarDaysBetween counts whole calendar days from (y1,m1,d1) to (y2,m2,d2), date-only (no DST).
func calendarDaysBetween(y1 int, m1 time.Month, d1, y2 int, m2 time.Month, d2 int) int {
	from := time.Date(y1, m1, d1, 12, 0, 0, 0, time.UTC)
	to := time.Date(y2, m2, d2, 12, 0, 0, 0, time.UTC)
	return int(to.Sub(from).Hours() / 24)
}

func promoLeadDaysSofia(cfg bookingPromoConfig, bookingTime time.Time, checkin string) (int, bool) {
	arrival, ok := parseIsoDate(checkin)
	if !ok {
		return 0, false
	}
	bookLocal := bookingTime.In(cfg.sofia)
	y1, m1, d1 := bookLocal.Date()
	y2, m2, d2 := arrival.Date()
	return calendarDaysBetween(y1, m1, d1, y2, m2, d2), true
}

func reducedSubtotalWithPerNightPromo(checkin, checkout string, perNightOff float64) (float64, bool) {
	start, ok := parseIsoDate(checkin)
	if !ok {
		return 0, false
	}
	end, ok := parseIsoDate(checkout)
	if !ok {
		return 0, false
	}
	nights := int(end.Sub(start).Hours() / 24)
	if nights <= 0 {
		return 0, false
	}
	change, _ := parseIsoDate(rateChangeDateISO)
	var sum float64
	for i := 0; i < nights; i++ {
		day := start.AddDate(0, 0, i)
		rate := currentNightlyEur
		if !day.Before(change) {
			rate = nextNightlyEur
		}
		effective := rate - perNightOff
		if effective < 0 {
			effective = 0
		}
		sum += effective
	}
	return roundMoney(sum), true
}

func bookingPromoEligible(cfg bookingPromoConfig, bookingTime time.Time, checkin, checkout string, nights int, vistaEntered bool) bool {
	if !cfg.activeAt(bookingTime) || nights < cfg.MinNights {
		return false
	}
	if lead, ok := promoLeadDaysSofia(cfg, bookingTime, checkin); !ok || lead < cfg.MinLeadDays {
		return false
	}
	vistaActive := vistaEntered && nights < 7
	if vistaActive && !cfg.StacksWithCode {
		return false
	}
	reduced, ok := reducedSubtotalWithPerNightPromo(checkin, checkout, cfg.PerNightEur)
	if !ok || reduced+1e-9 < cfg.MinTotalEur {
		return false
	}
	return true
}