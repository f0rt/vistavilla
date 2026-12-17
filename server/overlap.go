package main

import (
	"errors"
	"time"
)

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

// staysBufferConflict reports whether a new stay [newIn, newOut) conflicts with
// an existing stay [existCI, existCO) including two-day buffers before/after.
func staysBufferConflict(newIn, newOut, existCI, existCO string) (bool, error) {
	ni, ok := parseIsoDate(newIn)
	if !ok {
		return false, errBadDate
	}
	no, ok := parseIsoDate(newOut)
	if !ok {
		return false, errBadDate
	}
	ci, ok := parseIsoDate(existCI)
	if !ok {
		return false, errBadDate
	}
	co, ok := parseIsoDate(existCO)
	if !ok {
		return false, errBadDate
	}
	existEnd := co.AddDate(0, 0, 2)
	existStart := ci.AddDate(0, 0, -2)
	return ni.Before(existEnd) && existStart.Before(no), nil
}

func addIsoDays(iso string, days int) (string, bool) {
	t, ok := parseIsoDate(iso)
	if !ok {
		return "", false
	}
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days).Format("2006-01-02"), true
}

// closedNightInStay is true when any closed calendar day falls on a booked night [in, out).
func closedNightInStay(checkin, checkout string, closedDates []string) bool {
	if checkin == "" || checkout == "" || len(closedDates) == 0 {
		return false
	}
	in, ok1 := parseIsoDate(checkin)
	out, ok2 := parseIsoDate(checkout)
	if !ok1 || !ok2 {
		return false
	}
	closedSet := make(map[string]struct{}, len(closedDates))
	for _, d := range closedDates {
		closedSet[d] = struct{}{}
	}
	for cur := in; cur.Before(out); cur = cur.AddDate(0, 0, 1) {
		iso := cur.Format("2006-01-02")
		if _, ok := closedSet[iso]; ok {
			return true
		}
	}
	return false
}

func reservationBlocksCalendar(r reservation, now time.Time) bool {
	stored := normalizeStoredStatus(r.Status)
	if stored == "received" || stored == "declined" || stored == "cancelled_guest" ||
		stored == "cancelled_host" || stored == "no_show" {
		return false
	}
	eff := effectiveState(r, now)
	if statusOccupiesDates(stored, eff) {
		return true
	}
	if stored == "completed" || eff == "completed" {
		co, ok := parseISODay(r.Checkout)
		if !ok || r.Checkout == "" {
			return false
		}
		gapDay := co.AddDate(0, 0, 1)
		today := sofiaDay(now)
		return !today.After(gapDay)
	}
	return false
}

type approveConflict struct {
	Kind              string `json:"kind"`
	With              string `json:"with,omitempty"`
	EarliestCheckin   string `json:"earliest_checkin"`
}

func conflictWithLine(other reservation) string {
	dr := formatDisplayDate(other.Checkin) + " - " + formatDisplayDate(other.Checkout)
	return other.Name + " (" + dr + ")"
}

func apiOverrideTail(forAPIToken bool) string {
	if forAPIToken {
		return " Overrides are only possible in the admin session."
	}
	return ""
}

func bufferConflictMessage(other reservation, earliestCheckin string, forAPIToken bool) string {
	msg := "These dates overlap an approved stay with " + conflictWithLine(other) +
		", including the one free day between stays. The earliest possible check-in after that stay is " + earliestCheckin +
		". You can still approve with an explicit override from the admin."
	return msg + apiOverrideTail(forAPIToken)
}

func closedConflictMessage(from, to string, forAPIToken bool) string {
	var msg string
	if from == to {
		msg = "These dates include a closed day (" + formatDisplayDate(from) +
			"). You can still approve with an explicit override from the admin."
	} else {
		msg = "These dates include closed days (" + formatDisplayDate(from) + " - " + formatDisplayDate(to) +
			"). You can still approve with an explicit override from the admin."
	}
	return msg + apiOverrideTail(forAPIToken)
}

func detectApproveConflict(doc *reservationsDoc, exceptID, checkin, checkout string, now time.Time, forAPIToken bool) (*approveConflict, string) {
	closed := flattenClosedDates(doc.ClosedRanges)
	if nights, from, to := closedNightsOverlap(checkin, checkout, closed); nights {
		ec, _ := addIsoDays(to, 1)
		if ec == "" {
			ec, _ = addIsoDays(from, 1)
		}
		with := ""
		if from == to {
			with = formatDisplayDate(from)
		} else {
			with = formatDisplayDate(from) + " - " + formatDisplayDate(to)
		}
		return &approveConflict{
			Kind:            "closed",
			With:            with,
			EarliestCheckin: ec,
		}, closedConflictMessage(from, to, forAPIToken)
	}
	for i := range doc.Reservations {
		r := &doc.Reservations[i]
		if r.ID == exceptID || r.Checkin == "" || r.Checkout == "" {
			continue
		}
		if !reservationBlocksCalendar(*r, now) {
			continue
		}
		bc, err := staysBufferConflict(checkin, checkout, r.Checkin, r.Checkout)
		if err != nil {
			continue
		}
		if bc {
			earliest, _ := addIsoDays(r.Checkout, 2)
			return &approveConflict{
				Kind:            "buffer",
				With:            conflictWithLine(*r),
				EarliestCheckin: earliest,
			}, bufferConflictMessage(*r, earliest, forAPIToken)
		}
	}
	return nil, ""
}

func enquiryDatesUnavailableMsg(lang string) string {
	return msg(lang,
		"Тези дати не са свободни. Между два престоя остава един свободен ден, а затворените дни не се отдават. Моля, изберете други дати.",
		"These dates are not available. One full day is kept free between stays, and closed days cannot be booked. Please choose different dates.")
}

func datesUnavailableForEnquiry(doc *reservationsDoc, checkin, checkout string, now time.Time) bool {
	if checkin == "" || checkout == "" {
		return false
	}
	if _, msg := detectApproveConflict(doc, "", checkin, checkout, now, false); msg != "" {
		return true
	}
	return false
}

func closedNightsOverlap(checkin, checkout string, closed []string) (ok bool, from, to string) {
	if checkin == "" || checkout == "" {
		return false, "", ""
	}
	in, ok1 := parseIsoDate(checkin)
	out, ok2 := parseIsoDate(checkout)
	if !ok1 || !ok2 {
		return false, "", ""
	}
	closedSet := make(map[string]struct{}, len(closed))
	for _, d := range closed {
		closedSet[d] = struct{}{}
	}
	first := ""
	last := ""
	for cur := in; cur.Before(out); cur = cur.AddDate(0, 0, 1) {
		iso := cur.Format("2006-01-02")
		if _, hit := closedSet[iso]; hit {
			if first == "" {
				first = iso
			}
			last = iso
		}
	}
	return first != "", first, last
}

func expandedStayMeetsWindow(checkin, checkout, from, to string) bool {
	ci, ok1 := parseIsoDate(checkin)
	co, ok2 := parseIsoDate(checkout)
	wf, ok3 := parseIsoDate(from)
	wt, ok4 := parseIsoDate(to)
	if !ok1 || !ok2 || !ok3 || !ok4 {
		return false
	}
	expStart := ci.AddDate(0, 0, -2)
	expEnd := co.AddDate(0, 0, 2) // exclusive end
	// inclusive window [from,to] intersects half-open [expStart, expEnd)
	return expStart.Before(wt.AddDate(0, 0, 1)) && wf.Before(expEnd)
}

func countBufferConflicts(doc *reservationsDoc, now time.Time) int {
	var blockers []reservation
	for _, r := range doc.Reservations {
		if r.Checkin == "" || r.Checkout == "" {
			continue
		}
		if reservationBlocksCalendar(r, now) {
			blockers = append(blockers, r)
		}
	}
	n := 0
	for i := 0; i < len(blockers); i++ {
		for j := i + 1; j < len(blockers); j++ {
			a, b := blockers[i], blockers[j]
			bc, err := staysBufferConflict(a.Checkin, a.Checkout, b.Checkin, b.Checkout)
			if err == nil && bc {
				n++
			}
		}
	}
	return n
}