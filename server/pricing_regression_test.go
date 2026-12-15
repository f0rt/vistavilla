package main

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestPricingRegressionLocked(t *testing.T) {
	loc, _ := time.LoadLocation("Europe/Sofia")
	bookingTime := time.Date(2026, 12, 15, 12, 0, 0, 0, loc)
	endDay, ok := parseIsoDate("2027-01-31")
	require.True(t, ok)
	y, m, d := endDay.Date()
	promo := bookingPromoConfig{
		PerNightEur: 50, EndDateISO: "2027-01-31", MinNights: 2, MinLeadDays: 4,
		MinTotalEur: 0, StacksWithCode: true, sofia: loc,
		EndExclusive: time.Date(y, m, d+1, 0, 0, 0, 0, loc),
	}
	p, ok := quoteStayPricing("2027-01-14", "2027-01-17", "", promo, bookingTime, nil)
	require.True(t, ok)
	require.InDelta(t, 750, p.GrandTotalEur, 0.01)
	p, ok = quoteStayPricing("2027-01-10", "2027-01-17", "", promo, bookingTime, nil)
	require.True(t, ok)
	require.InDelta(t, 1487.50, p.GrandTotalEur, 0.01)
	p, ok = quoteStayPricing("2027-01-10", "2027-01-12", "VISTA10", promo, bookingTime, nil)
	require.True(t, ok)
	require.InDelta(t, 450, p.GrandTotalEur, 0.01)
}