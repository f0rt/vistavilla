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