package main

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestValidateContact(t *testing.T) {
	require.True(t, validContact("name@example.com"))
	require.True(t, validContact("+359 896 840 077"))
	require.True(t, validContact("0896840077"))
	require.False(t, validContact("not-a-contact"))
	require.False(t, validContact("12345"))
}

func TestValidateEnquiryFields(t *testing.T) {
	in := enquiryInput{
		Name:     "Test",
		Contact:  "test@example.com",
		Adults:   2,
		Children: 0,
		Checkin:  "2027-01-10",
		Checkout: "2027-01-13",
		Nights:   3,
	}
	cfg := serverConfig{BookingRules: loadBookingRulesConfig()}
	errs, _, ok := validateEnquiry(in, "bg", cfg, time.Now())
	require.True(t, ok)
	require.Empty(t, errs)

	in.Contact = "bad"
	errs, _, ok = validateEnquiry(in, "en", cfg, time.Now())
	require.True(t, ok)
	require.NotEmpty(t, errs["contact"])
}

func TestValidateEnquiryMinStay(t *testing.T) {
	cfg := serverConfig{BookingRules: loadBookingRulesConfig()}
	when := sofiaInstant(t, "2026-12-15", 12, 0)
	base := enquiryInput{
		Name:     "Test",
		Contact:  "test@example.com",
		Adults:   2,
		Children: 0,
		Checkin:  "2027-05-15",
		Checkout: "2027-05-16",
		Nights:   1,
	}
	errs, _, ok := validateEnquiry(base, "bg", cfg, when)
	require.True(t, ok)
	require.Equal(t, "Минималният престой е 2 нощувки.", errs["checkout"])

	errs, _, ok = validateEnquiry(base, "en", cfg, when)
	require.True(t, ok)
	require.Equal(t, "The minimum stay is 2 nights.", errs["checkout"])

	base.Checkout = "2027-05-17"
	base.Nights = 2
	errs, _, ok = validateEnquiry(base, "bg", cfg, when)
	require.True(t, ok)
	require.Empty(t, errs)

	// Client nights field must not bypass the server date check.
	base.Checkout = "2027-05-16"
	base.Nights = 2
	errs, _, ok = validateEnquiry(base, "en", cfg, when)
	require.True(t, ok)
	require.Equal(t, "The minimum stay is 2 nights.", errs["checkout"])
}

func TestValidateEnquiryRejectsShortBookingLead(t *testing.T) {
	cfg := serverConfig{BookingRules: loadBookingRulesConfig()}
	when := sofiaInstant(t, "2027-01-10", 12, 0)
	in := enquiryInput{
		Name:     "Test",
		Contact:  "test@example.com",
		Adults:   2,
		Children: 0,
		Checkin:  "2027-01-13",
		Checkout: "2027-01-16",
		Nights:   3,
	}
	errs, _, ok := validateEnquiry(in, "bg", cfg, when)
	require.True(t, ok)
	require.Contains(t, errs["checkin"], "4 дни")
	require.NotContains(t, errs["checkin"], "промо")

	errs, _, ok = validateEnquiry(in, "en", cfg, when)
	require.True(t, ok)
	require.Contains(t, errs["checkin"], "at least 4 days")
	require.NotContains(t, strings.ToLower(errs["checkin"]), "promo")
}