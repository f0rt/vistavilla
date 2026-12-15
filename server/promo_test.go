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
	prevPerNight := os.Getenv("PROMO_PER_NIGHT_EUR")
	prevEnd := os.Getenv("PROMO_END")
	prevMinNights := os.Getenv("PROMO_MIN_NIGHTS")
	prevMinTotal := os.Getenv("PROMO_MIN_TOTAL_EUR")
	prevMinLead := os.Getenv("PROMO_MIN_LEAD_DAYS")
	prevStack := os.Getenv("PROMO_STACKS_WITH_CODE")
	t.Cleanup(func() {
		restoreEnv("PROMO_PER_NIGHT_EUR", prevPerNight)
		restoreEnv("PROMO_END", prevEnd)
		restoreEnv("PROMO_MIN_NIGHTS", prevMinNights)
		restoreEnv("PROMO_MIN_TOTAL_EUR", prevMinTotal)
		restoreEnv("PROMO_MIN_LEAD_DAYS", prevMinLead)
		restoreEnv("PROMO_STACKS_WITH_CODE", prevStack)
	})
	os.Setenv("PROMO_PER_NIGHT_EUR", "50")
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

func TestBookingPromoWeeklySevenNightsBeforePercent(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-01", 12, 0)
	p, ok := quoteStayPricing("2027-01-10", "2027-01-17", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 350, p.BookingPromoDiscountEur, 0.01)
	require.InDelta(t, 1750, p.ReducedSubtotalEur, 0.01)
	require.InDelta(t, 1487.5, p.GrandTotalEur, 0.01)
}

func TestBookingPromoVistaTwoNights(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-05", 12, 0)
	p, ok := quoteStayPricing("2027-01-10", "2027-01-12", "VISTA10", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 450, p.GrandTotalEur, 0.01)
}

func TestBookingPromoLeadDays(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-01-10", 12, 0)

	p, ok := quoteStayPricing("2027-01-14", "2027-01-17", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 750, p.GrandTotalEur, 0.01)

	p, ok = quoteStayPricing("2027-01-13", "2027-01-16", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 750, p.GrandTotalEur, 0.01)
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
	require.InDelta(t, 100, p.BookingPromoDiscountEur, 0.01)
	require.InDelta(t, 500, p.GrandTotalEur, 0.01)
}

func TestBookingPromoNeverNegativeTotal(t *testing.T) {
	when := sofiaInstant(t, "2027-01-05", 10, 0)
	os.Setenv("PROMO_PER_NIGHT_EUR", "400")
	os.Setenv("PROMO_END", "2027-01-31")
	os.Setenv("PROMO_MIN_LEAD_DAYS", "4")
	t.Cleanup(func() {
		os.Unsetenv("PROMO_PER_NIGHT_EUR")
		os.Unsetenv("PROMO_END")
		os.Unsetenv("PROMO_MIN_LEAD_DAYS")
	})
	cfg := loadBookingPromoConfig()
	p, ok := quoteStayPricing("2027-01-10", "2027-01-12", "", cfg, when, nil)
	require.True(t, ok)
	require.True(t, p.BookingPromoApplied)
	require.InDelta(t, 0, p.ReducedSubtotalEur, 0.01)
	require.InDelta(t, 0, p.GrandTotalEur, 0.01)
}

func TestBookingPromoStackingFlag(t *testing.T) {
	when := sofiaInstant(t, "2027-01-05", 10, 0)
	os.Setenv("PROMO_PER_NIGHT_EUR", "50")
	os.Setenv("PROMO_END", "2027-01-31")
	os.Setenv("PROMO_MIN_LEAD_DAYS", "4")
	t.Cleanup(func() {
		os.Unsetenv("PROMO_PER_NIGHT_EUR")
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
	require.InDelta(t, 675, p.GrandTotalEur, 0.01)
}

func TestEnquiryEmailMentionsBookingPromo(t *testing.T) {
	body := formatEnquiryEmail(enquiryRecord{
		Name:                    "Test",
		Contact:                 "a@b.com",
		Nights:                  3,
		TotalEur:                750,
		PrePromoTotalEur:        900,
		BookingPromoApplied:     true,
		BookingPromoPerNightEur: 50,
		BookingPromoDiscountEur: 150,
	}, serverConfig{}, "")
	require.Contains(t, body, "Booking promo")
	require.Contains(t, body, "€50.00/night")
	require.Contains(t, strings.ToLower(body), "promo")
}

func TestPromoPublicIncludesMinLeadDays(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	pub := cfg.publicAt(sofiaInstant(t, "2027-01-10", 12, 0))
	require.Equal(t, 4, pub.MinLeadDays)
	require.Equal(t, 2, pub.MinNights)
	require.InDelta(t, 50, pub.PerNight, 0.01)
	require.True(t, pub.StacksWithCode)
}

func TestPromoLeadDaysCalendarAroundDSTMarch2027(t *testing.T) {
	cfg := promoCfgFromEnv(t)
	when := sofiaInstant(t, "2027-03-28", 3, 30)
	lead, ok := promoLeadDaysSofia(cfg, when, "2027-04-01")
	require.True(t, ok)
	require.Equal(t, 4, lead)

	when = sofiaInstant(t, "2027-03-27", 23, 30)
	lead, ok = promoLeadDaysSofia(cfg, when, "2027-03-31")
	require.True(t, ok)
	require.Equal(t, 4, lead)
}

func TestCalendarDaysBetweenDSTSafe(t *testing.T) {
	require.Equal(t, 4, calendarDaysBetween(2027, time.March, 28, 2027, time.April, 1))
	require.Equal(t, 4, calendarDaysBetween(2027, time.March, 27, 2027, time.March, 31))
}