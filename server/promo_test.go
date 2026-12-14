package main

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func promoCfgFromEnv(t *testing.T) bookingPromoConfig {
	t.Helper()
	prevAmount := os.Getenv("PROMO_AMOUNT_EUR")
	prevEnd := os.Getenv("PROMO_END")
	prevMinNights := os.Getenv("PROMO_MIN_NIGHTS")
	prevMinTotal := os.Getenv("PROMO_MIN_TOTAL_EUR")
	prevMinLead := os.Getenv("PROMO_MIN_LEAD_DAYS")
	prevStack := os.Getenv("PROMO_STACKS_WITH_CODE")
	t.Cleanup(func() {
		restoreEnv("PROMO_AMOUNT_EUR", prevAmount)
		restoreEnv("PROMO_END", prevEnd)
		restoreEnv("PROMO_MIN_NIGHTS", prevMinNights)
		restoreEnv("PROMO_MIN_TOTAL_EUR", prevMinTotal)
		restoreEnv("PROMO_MIN_LEAD_DAYS", prevMinLead)
		restoreEnv("PROMO_STACKS_WITH_CODE", prevStack)
	})
	os.Setenv("PROMO_AMOUNT_EUR", "500")
	os.Setenv("PROMO_END", "2027-01-31")
	os.Setenv("PROMO_MIN_NIGHTS", "2")
	os.Setenv("PROMO_MIN_TOTAL_EUR", "0")
	os.Setenv("PROMO_MIN_LEAD_DAYS", "4")
	os.Setenv("PROMO_STACKS_WITH_CODE", "true")
	return loadBookingPromoConfig()
}

func restoreEnv(key, val string) {
	if val == "" {
		os.Unsetenv(key)
	} else {
		os.Setenv(key, val)
	}
}

func sofiaInstant(t *testing.T, isoDate string, hour, min int) time.Time {
	t.Helper()
	loc, err := time.LoadLocation("Europe/Sofia")
	require.NoError(t, err)
	day, ok := parseIsoDate(isoDate)
	require.True(t, ok)
	y, m, d := day.Date()
	return time.Date(y, m, d, hour, min, 0, 0, loc)
}

func TestBookingPromoBoundarySofia(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	lastValid := sofiaInstant(t, "2027-01-31", 23, 59)
	firstInvalid := sofiaInstant(t, "2027-02-01", 0, 0)

	p, ok := quoteStayPricing("2027-02-04", "2027-02-07", "", cfg, lastValid, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)

	p, ok = quoteStayPricing("2027-02-05", "2027-02-08", "", cfg, firstInvalid, nil)
	require.True(t, ok)
	require.False(t, p.BookingPromoApplied)
}

func TestBookingPromoLeadDays(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-10", 12, 0)

	p, ok := quoteStayPricing("2027-01-14", "2027-01-17", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 400, p.GrandTotalEur, 0.01)

	p, ok = quoteStayPricing("2027-01-13", "2027-01-16", "", cfg, when, nil)
	require.True(t, ok)
	require.False(t, p.BookingPromoApplied)
	require.InDelta(t, 900, p.GrandTotalEur, 0.01)
}

func TestBookingPromoMinTwoNights(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-05", 12, 0)

	p, ok := quoteStayPricing("2027-01-10", "2027-01-11", "", cfg, when, nil)
	require.True(t, ok)
	require.False(t, p.BookingPromoApplied)

	p, ok = quoteStayPricing("2027-01-10", "2027-01-12", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 100, p.GrandTotalEur, 0.01)
}

func TestBookingPromoMarchStayBookedInJanuary(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-15", 12, 0)
	p, ok := quoteStayPricing("2027-03-01", "2027-03-04", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 550, p.GrandTotalEur, 0.01)
}

func TestBookingPromoNeverNegativeTotal(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-05", 10, 0)
	p, ok := quoteStayPricing("2027-01-10", "2027-01-12", "VISTA10", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 40, p.GrandTotalEur, 0.01)

	p, ok = quoteStayPricing("2027-01-10", "2027-01-12", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 100, p.GrandTotalEur, 0.01)
}

func TestBookingPromoMinNightsAndMinTotal(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-05", 10, 0)
	prev := os.Getenv("PROMO_MIN_NIGHTS")
	os.Setenv("PROMO_MIN_NIGHTS", "7")
	cfg = loadBookingPromoConfig()
	t.Cleanup(func() { restoreEnv("PROMO_MIN_NIGHTS", prev) })

	p, ok := quoteStayPricing("2027-01-10", "2027-01-13", "", cfg, when, nil)
	require.True(t, ok)
	require.False(t, p.BookingPromoApplied)

	os.Setenv("PROMO_MIN_NIGHTS", "2")
	os.Setenv("PROMO_MIN_TOTAL_EUR", "1000")
	cfg = loadBookingPromoConfig()
	p, ok = quoteStayPricing("2027-01-10", "2027-01-13", "", cfg, when, nil)
	require.True(t, ok)
	require.False(t, p.BookingPromoApplied)
}

func TestBookingPromoDisabledWhenAmountZero(t *testing.T) {
	prev := os.Getenv("PROMO_AMOUNT_EUR")
	os.Setenv("PROMO_AMOUNT_EUR", "0")
	os.Setenv("PROMO_END", "2027-01-31")
	t.Cleanup(func() { restoreEnv("PROMO_AMOUNT_EUR", prev) })
	cfg := loadBookingPromoConfig()
	when := sofiaInstant(t, "2027-01-05", 10, 0)
	p, ok := quoteStayPricing("2027-01-10", "2027-01-13", "", cfg, when, nil)
	require.True(t, ok)
	require.False(t, p.BookingPromoApplied)
	require.InDelta(t, 900, p.GrandTotalEur, 0.01)
}

func TestBookingPromoStackingFlag(t *testing.T) {
	when := sofiaInstant(t, "2027-01-05", 10, 0)
	os.Setenv("PROMO_AMOUNT_EUR", "500")
	os.Setenv("PROMO_END", "2027-01-31")
	os.Setenv("PROMO_MIN_LEAD_DAYS", "4")
	t.Cleanup(func() {
		os.Unsetenv("PROMO_AMOUNT_EUR")
		os.Unsetenv("PROMO_END")
		os.Unsetenv("PROMO_STACKS_WITH_CODE")
		os.Unsetenv("PROMO_MIN_LEAD_DAYS")
	})

	os.Setenv("PROMO_STACKS_WITH_CODE", "false")
	cfg := loadBookingPromoConfig()
	p, ok := quoteStayPricing("2027-01-10", "2027-01-13", "VISTA10", cfg, when, nil)
	require.True(t, ok)
	require.False(t, p.BookingPromoApplied)
	require.InDelta(t, 810, p.GrandTotalEur, 0.01)

	os.Setenv("PROMO_STACKS_WITH_CODE", "true")
	cfg = loadBookingPromoConfig()
	p, ok = quoteStayPricing("2027-01-10", "2027-01-13", "VISTA10", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 310, p.GrandTotalEur, 0.01)
}

func TestEnquiryEmailMentionsBookingPromo(t *testing.T) {
	body := formatEnquiryEmail(enquiryRecord{
		Name:                "Test",
		Contact:             "a@b.com",
		Nights:              3,
		TotalEur:            400,
		PrePromoTotalEur:    900,
		BookingPromoApplied: true,
		BookingPromoAmount:  500,
	})
	require.Contains(t, body, "Booking promo")
	require.Contains(t, strings.ToLower(body), "promo")
}

func TestPromoPublicIncludesMinLeadDays(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	pub := cfg.publicAt(sofiaInstant(t, "2027-01-10", 12, 0))
	require.Equal(t, 4, pub.MinLeadDays)
	require.Equal(t, 2, pub.MinNights)
}