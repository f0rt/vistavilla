package main

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestStaysOverlapTable(t *testing.T) {
	cases := []struct {
		name    string
		aIn     string
		aOut    string
		bIn     string
		bOut    string
		overlap bool
	}{
		{"checkout day is free", "2027-01-10", "2027-01-13", "2027-01-13", "2027-01-16", false},
		{"touches at check-in boundary", "2027-01-10", "2027-01-13", "2027-01-08", "2027-01-10", false},
		{"one night overlap", "2027-01-10", "2027-01-13", "2027-01-12", "2027-01-15", true},
		{"identical range", "2027-01-10", "2027-01-13", "2027-01-10", "2027-01-13", true},
		{"contained", "2027-01-10", "2027-01-13", "2027-01-11", "2027-01-12", true},
		{"adjacent one night", "2027-01-10", "2027-01-11", "2027-01-11", "2027-01-12", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := staysOverlap(tc.aIn, tc.aOut, tc.bIn, tc.bOut)
			require.NoError(t, err)
			require.Equal(t, tc.overlap, got)
		})
	}
}