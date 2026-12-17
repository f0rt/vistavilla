package main

import (
	"errors"
	"strings"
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

type clashEntry struct {
	Kind string `json:"kind"`
	With string `json:"with"`
}

type approveConflict struct {
	Kind            string       `json:"kind"`
	With            string       `json:"with,omitempty"`
	Clashes         []clashEntry `json:"clashes,omitempty"`
	EarliestCheckin string       `json:"earliest_checkin"`
	AllowOverride   bool         `json:"allow_override,omitempty"`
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

func nightsBetween(checkin, checkout string) int {
	ci, ok1 := parseIsoDate(checkin)
	co, ok2 := parseIsoDate(checkout)
	if !ok1 || !ok2 || !co.After(ci) {
		return 0
	}
	return int(co.Sub(ci).Hours() / 24)
}

func stayClashKind(newIn, newOut, existCI, existCO string) (string, error) {
	ov, err := staysOverlap(newIn, newOut, existCI, existCO)
	if err != nil {
		return "", err
	}
	if ov {
		return "overlap", nil
	}
	bc, err := staysBufferConflict(newIn, newOut, existCI, existCO)
	if err != nil {
		return "", err
	}
	if bc {
		return "gap", nil
	}
	return "", nil
}

func isStayBookable(doc *reservationsDoc, exceptID, checkin, checkout string, now time.Time) bool {
	if checkin == "" || checkout == "" {
		return false
	}
	closed := flattenClosedDates(doc.ClosedRanges)
	if nights, _, _ := closedNightsOverlap(checkin, checkout, closed); nights {
		return false
	}
	for i := range doc.Reservations {
		r := &doc.Reservations[i]
		if r.ID == exceptID || r.Checkin == "" || r.Checkout == "" {
			continue
		}
		if !reservationBlocksCalendar(*r, now) {
			continue
		}
		kind, err := stayClashKind(checkin, checkout, r.Checkin, r.Checkout)
		if err != nil || kind != "" {
			return false
		}
	}
	return true
}

func earliestValidCheckin(doc *reservationsDoc, exceptID, templateCI, templateCO string, now time.Time) string {
	n := nightsBetween(templateCI, templateCO)
	if n <= 0 {
		return templateCI
	}
	startIso := templateCI
	if t, ok := parseIsoDate(templateCI); ok {
		today := sofiaDay(now)
		if today.After(t) {
			startIso = today.Format("2006-01-02")
		}
	}
	cur, ok := parseIsoDate(startIso)
	if !ok {
		return ""
	}
	limit := cur.AddDate(3, 0, 0)
	for ; !cur.After(limit); cur = cur.AddDate(0, 0, 1) {
		ci := cur.Format("2006-01-02")
		co, ok2 := addIsoDays(ci, n)
		if !ok2 {
			continue
		}
		if isStayBookable(doc, exceptID, ci, co, now) {
			return ci
		}
	}
	return ""
}

func approveConflictMessage(c *approveConflict, forAPIToken bool) string {
	if c == nil {
		return ""
	}
	earliestDisp := formatDisplayDate(c.EarliestCheckin)
	var b strings.Builder
	if c.Kind == "closed" {
		b.WriteString("These dates include closed day(s) (")
		b.WriteString(c.With)
		b.WriteString(").")
	} else if len(c.Clashes) > 0 {
		b.WriteString("These dates clash with approved stay(s): ")
		for i, cl := range c.Clashes {
			if i > 0 {
				b.WriteString("; ")
			}
			tag := cl.Kind
			if tag == "gap" {
				tag = "gap day"
			}
			b.WriteString(cl.With)
			b.WriteString(" (")
			b.WriteString(tag)
			b.WriteString(")")
		}
		b.WriteString(".")
	} else {
		b.WriteString("These dates clash with approved stay(s).")
	}
	if earliestDisp != "" {
		b.WriteString(" The earliest possible check-in for this stay length is ")
		b.WriteString(earliestDisp)
		b.WriteString(".")
	}
	if c.AllowOverride {
		b.WriteString(" You can still approve with an explicit override from the admin.")
	} else if c.Kind == "overlap" {
		b.WriteString(" Night overlap cannot be approved.")
	}
	return b.String() + apiOverrideTail(forAPIToken)
}

func detectApproveConflict(doc *reservationsDoc, exceptID, checkin, checkout string, now time.Time, forAPIToken bool) (*approveConflict, string) {
	closed := flattenClosedDates(doc.ClosedRanges)
	var clashes []clashEntry
	hasOverlap := false
	hasGap := false

	if nights, from, to := closedNightsOverlap(checkin, checkout, closed); nights {
		with := formatDisplayDate(from)
		if from != to {
			with = formatDisplayDate(from) + " - " + formatDisplayDate(to)
		}
		ec := earliestValidCheckin(doc, exceptID, checkin, checkout, now)
		c := &approveConflict{
			Kind:            "closed",
			With:            with,
			EarliestCheckin: ec,
			AllowOverride:   false,
		}
		return c, approveConflictMessage(c, forAPIToken)
	}
	for i := range doc.Reservations {
		r := &doc.Reservations[i]
		if r.ID == exceptID || r.Checkin == "" || r.Checkout == "" {
			continue
		}
		if !reservationBlocksCalendar(*r, now) {
			continue
		}
		kind, err := stayClashKind(checkin, checkout, r.Checkin, r.Checkout)
		if err != nil || kind == "" {
			continue
		}
		clashes = append(clashes, clashEntry{Kind: kind, With: conflictWithLine(*r)})
		if kind == "overlap" {
			hasOverlap = true
		} else {
			hasGap = true
		}
	}
	if len(clashes) == 0 {
		return nil, ""
	}
	kind := "gap"
	if hasOverlap {
		kind = "overlap"
	}
	ec := earliestValidCheckin(doc, exceptID, checkin, checkout, now)
	c := &approveConflict{
		Kind:            kind,
		Clashes:         clashes,
		EarliestCheckin: ec,
		AllowOverride:   hasGap && !hasOverlap,
	}
	return c, approveConflictMessage(c, forAPIToken)
}

func approveConflictAllowsOverride(c *approveConflict) bool {
	return c != nil && c.AllowOverride
}

func reservationHasBufferOverride(r reservation) bool {
	return r.ApprovedBufferOverride || !r.BufferOverrideAt.IsZero()
}

func bufferConflictMessage(other reservation, earliestCheckin string, forAPIToken bool) string {
	ec := earliestCheckin
	if t, ok := parseIsoDate(earliestCheckin); ok {
		ec = t.Format("2006-01-02")
	}
	c := &approveConflict{
		Kind:            "gap",
		Clashes:         []clashEntry{{Kind: "gap", With: conflictWithLine(other)}},
		EarliestCheckin: ec,
		AllowOverride:   true,
	}
	return approveConflictMessage(c, forAPIToken)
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