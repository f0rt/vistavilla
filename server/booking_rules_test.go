package main

import (
	"os"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestBookingConfigPublicMinLeadDays(t *testing.T) {
	prev := os.Getenv("BOOKING_MIN_LEAD_DAYS")
	t.Cleanup(func() { restoreEnv("BOOKING_MIN_LEAD_DAYS", prev) })
	os.Setenv("BOOKING_MIN_LEAD_DAYS", "5")
	cfg := loadBookingRulesConfig()
	pub := cfg.public()
	require.Equal(t, 5, pub.MinBookingLeadDays)
}