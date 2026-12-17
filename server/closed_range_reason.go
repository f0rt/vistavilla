package main

import "strings"

// ClosedRangeReasons is the allowed reason values for owner-closed date ranges.
var ClosedRangeReasons = []string{
	"cleaning",
	"maintenance",
	"owner_use",
	"other",
}

const defaultClosedRangeReason = "other"

func normalizeClosedRangeReason(raw string) (string, bool) {
	s := strings.TrimSpace(strings.ToLower(raw))
	if s == "" {
		return defaultClosedRangeReason, true
	}
	for _, r := range ClosedRangeReasons {
		if s == r {
			return s, true
		}
	}
	return "", false
}