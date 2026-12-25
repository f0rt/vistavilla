package main

import (
	"os"
	"strconv"
	"strings"
	"time"
)

// MinStayNights is the minimum stay for public booking enquiries (independent of promo rules).
const MinStayNights = 2

type bookingRulesConfig struct {
	MinLeadDays int
	sofia       *time.Location
}

func loadBookingRulesConfig() bookingRulesConfig {
	loc, err := time.LoadLocation("Europe/Sofia")
	if err != nil {
		loc = time.FixedZone("EET", 2*3600)
	}
	cfg := bookingRulesConfig{
		MinLeadDays: 4,
		sofia:       loc,
	}
	if v := strings.TrimSpace(os.Getenv("BOOKING_MIN_LEAD_DAYS")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 {
			cfg.MinLeadDays = n
		}
	}
	return cfg
}

func (cfg bookingRulesConfig) leadDaysSofia(bookingTime time.Time, checkin string) (int, bool) {
	arrival, ok := parseIsoDate(checkin)
	if !ok {
		return 0, false
	}
	bookLocal := bookingTime.In(cfg.sofia)
	y1, m1, d1 := bookLocal.Date()
	y2, m2, d2 := arrival.Date()
	return calendarDaysBetween(y1, m1, d1, y2, m2, d2), true
}

type bookingConfigPublic struct {
	MinBookingLeadDays int `json:"minBookingLeadDays"`
}

func (cfg bookingRulesConfig) public() bookingConfigPublic {
	return bookingConfigPublic{MinBookingLeadDays: cfg.MinLeadDays}
}