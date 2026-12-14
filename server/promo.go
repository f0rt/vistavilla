package main

import (
	"math"
	"os"
	"strconv"
	"strings"
	"time"
)

type bookingPromoConfig struct {
	AmountEur      float64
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
	if v := strings.TrimSpace(os.Getenv("PROMO_AMOUNT_EUR")); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			cfg.AmountEur = f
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
	if cfg.AmountEur <= 0 || cfg.EndExclusive.IsZero() {
		return false
	}
	return bookingTime.In(cfg.sofia).Before(cfg.EndExclusive)
}

type promoPublic struct {
	Active      bool    `json:"active"`
	Amount      float64 `json:"amount"`
	Until       string  `json:"until"`
	MinNights   int     `json:"minNights"`
	MinLeadDays int     `json:"minLeadDays"`
}

func (cfg bookingPromoConfig) publicAt(now time.Time) promoPublic {
	out := promoPublic{
		Active:      false,
		Amount:      0,
		Until:       cfg.EndDateISO,
		MinNights:   cfg.MinNights,
		MinLeadDays: cfg.MinLeadDays,
	}
	if cfg.AmountEur <= 0 || cfg.EndDateISO == "" {
		return out
	}
	out.Amount = cfg.AmountEur
	out.Active = cfg.activeAt(now)
	return out
}

func promoLeadDaysSofia(cfg bookingPromoConfig, bookingTime time.Time, checkin string) (int, bool) {
	arrival, ok := parseIsoDate(checkin)
	if !ok {
		return 0, false
	}
	bookLocal := bookingTime.In(cfg.sofia)
	y1, m1, d1 := bookLocal.Date()
	y2, m2, d2 := arrival.Date()
	start := time.Date(y1, m1, d1, 0, 0, 0, 0, cfg.sofia)
	end := time.Date(y2, m2, d2, 0, 0, 0, 0, cfg.sofia)
	return int(end.Sub(start).Hours() / 24), true
}

func applyBookingPromo(cfg bookingPromoConfig, bookingTime time.Time, checkin string, prePromoTotal float64, nights int, vistaActive bool) (applied bool, amount float64) {
	if !cfg.activeAt(bookingTime) {
		return false, 0
	}
	if nights < cfg.MinNights || prePromoTotal+1e-9 < cfg.MinTotalEur {
		return false, 0
	}
	if lead, ok := promoLeadDaysSofia(cfg, bookingTime, checkin); !ok || lead < cfg.MinLeadDays {
		return false, 0
	}
	if vistaActive && !cfg.StacksWithCode {
		return false, 0
	}
	amount = cfg.AmountEur
	if amount > prePromoTotal {
		amount = prePromoTotal
	}
	return true, roundMoney(amount)
}

func finalizePricingWithPromo(base *pricingResult, cfg bookingPromoConfig, bookingTime time.Time, checkin string, clientTotal *float64) *pricingResult {
	if base == nil {
		return nil
	}
	prePromo := base.GrandTotalEur
	applied, amt := applyBookingPromo(cfg, bookingTime, checkin, prePromo, base.Nights, base.VistaActive)
	if applied {
		base.PrePromoTotalEur = prePromo
		base.BookingPromoApplied = true
		base.BookingPromoAmount = amt
		base.GrandTotalEur = roundMoney(prePromo - amt)
		if base.GrandTotalEur < 0 {
			base.GrandTotalEur = 0
		}
	}
	if clientTotal != nil && math.Abs(*clientTotal-base.GrandTotalEur) > 0.01 {
		base.ClientTotalMismatch = true
	}
	return base
}