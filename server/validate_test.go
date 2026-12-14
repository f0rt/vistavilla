package main

import (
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
	errs, _, ok := validateEnquiry(in, "bg", bookingPromoConfig{}, time.Now())
	require.True(t, ok)
	require.Empty(t, errs)

	in.Contact = "bad"
	errs, _, ok = validateEnquiry(in, "en", bookingPromoConfig{}, time.Now())
	require.True(t, ok)
	require.NotEmpty(t, errs["contact"])
}