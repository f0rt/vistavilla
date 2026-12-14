package main

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestPricingScenarios(t *testing.T) {
	cases := []struct {
		name     string
		checkin  string
		checkout string
		promo    string
		want     float64
	}{
		{"3 Jan 2027", "2027-01-10", "2027-01-13", "", 900},
		{"3 Jan VISTA10", "2027-01-10", "2027-01-13", "VISTA10", 810},
		{"3 Feb 2027", "2027-02-10", "2027-02-13", "", 1050},
		{"straddle", "2027-01-30", "2027-02-03", "", 1300},
		{"7 Jan weekly", "2027-01-10", "2027-01-17", "", 1785},
		{"7 Jan VISTA10 non-stack", "2027-01-10", "2027-01-17", "VISTA10", 1785},
		{"7 Feb weekly", "2027-02-05", "2027-02-12", "", 2082.5},
		{"30 Jan monthly", "2027-01-01", "2027-01-31", "", 6300},
		{"30 Feb monthly", "2027-02-01", "2027-03-03", "", 7350},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p, ok := computeStayPricing(tc.checkin, tc.checkout, tc.promo, nil)
			require.True(t, ok)
			require.InDelta(t, tc.want, p.GrandTotalEur, 0.01)
		})
	}
}