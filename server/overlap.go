package main

import "errors"

var errBadDate = errors.New("bad date")

// staysOverlap reports whether [aIn, aOut) intersects [bIn, bOut).
// Dates are YYYY-MM-DD from parseIsoDate. Checkout is exclusive.
func staysOverlap(aIn, aOut, bIn, bOut string) (bool, error) {
	ai, ok := parseIsoDate(aIn)
	if !ok {
		return false, errBadDate
	}
	ao, ok := parseIsoDate(aOut)
	if !ok {
		return false, errBadDate
	}
	bi, ok := parseIsoDate(bIn)
	if !ok {
		return false, errBadDate
	}
	bo, ok := parseIsoDate(bOut)
	if !ok {
		return false, errBadDate
	}
	return ai.Before(bo) && bi.Before(ao), nil
}