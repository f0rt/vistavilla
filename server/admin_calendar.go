package main

import (
	"fmt"
	"sort"
	"strings"
	"time"
)

type adminCalendarDayDetail struct {
	Kind string `json:"kind"`

	ReservationID string `json:"reservation_id,omitempty"`
	GuestName     string `json:"guest_name,omitempty"`
	FakeTag       string `json:"fake_tag,omitempty"`
	DateRange     string `json:"date_range,omitempty"`
	Nights        int    `json:"nights,omitempty"`
	StatusLabel   string `json:"status_label,omitempty"`
	CleaningNote  string `json:"cleaning_note,omitempty"`
	CleaningDays  string `json:"cleaning_days,omitempty"`

	ClosedRangeID string `json:"closed_range_id,omitempty"`
	Reason        string `json:"reason,omitempty"`
	ReasonLabel   string `json:"reason_label,omitempty"`
	Note          string `json:"note,omitempty"`
	ClosedBy      string `json:"closed_by,omitempty"`
	ClosedAt      string `json:"closed_at,omitempty"`
	From          string `json:"from,omitempty"`
	To            string `json:"to,omitempty"`
	DayCount      int    `json:"day_count,omitempty"`
	ManualClose   bool   `json:"manual_close,omitempty"`

	FollowStayID   string `json:"follow_stay_id,omitempty"`
	FollowGuest    string `json:"follow_guest,omitempty"`
	CheckoutISO    string `json:"checkout_iso,omitempty"`
	NextCheckinISO string `json:"next_checkin_iso,omitempty"`
}

type adminCalendarDay struct {
	Date    string                 `json:"date"`
	Classes string                 `json:"classes"`
	Label   string                 `json:"label,omitempty"`
	Aria    string                 `json:"aria"`
	Detail  adminCalendarDayDetail `json:"detail"`
}

type adminCalendarStayRow struct {
	ID        string `json:"id"`
	GuestName string `json:"guest_name"`
	FakeTag   string `json:"fake_tag,omitempty"`
	DateRange string `json:"date_range"`
	Nights    int    `json:"nights"`
}

type adminCalendarClosedRow struct {
	ID          string `json:"id"`
	From        string `json:"from"`
	To          string `json:"to"`
	Reason      string `json:"reason"`
	ReasonLabel string `json:"reason_label"`
	Note        string `json:"note,omitempty"`
	ClosedBy    string `json:"closed_by,omitempty"`
	ClosedAt    string `json:"closed_at,omitempty"`
	DayCount    int    `json:"day_count"`
}

type adminCalendarPayload struct {
	Year         int                    `json:"year"`
	Month        int                    `json:"month"`
	MonthTitle   string                 `json:"month_title"`
	TodayISO     string                 `json:"today_iso"`
	PadCells     int                    `json:"pad_cells"`
	Days         []adminCalendarDay     `json:"days"`
	ClosedRanges []adminCalendarClosedRow `json:"closed_ranges"`
	Stays        []adminCalendarStayRow `json:"stays"`
}

func closedReasonLabel(reason string) string {
	switch reason {
	case "cleaning":
		return "Cleaning"
	case "maintenance":
		return "Maintenance"
	case "owner_use":
		return "Owner use"
	default:
		return "Other"
	}
}

func guestShortLabel(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return ""
	}
	parts := strings.Fields(name)
	if len(parts) == 0 {
		return name
	}
	last := parts[len(parts)-1]
	if len(last) > 12 {
		return last[:12]
	}
	return last
}

func stayNightDates(checkin, checkout string) map[string]struct{} {
	out := map[string]struct{}{}
	in, ok1 := parseIsoDate(checkin)
	outD, ok2 := parseIsoDate(checkout)
	if !ok1 || !ok2 {
		return out
	}
	for cur := in; cur.Before(outD); cur = cur.AddDate(0, 0, 1) {
		out[cur.Format("2006-01-02")] = struct{}{}
	}
	return out
}

func stayBufferGapDates(checkin, checkout string) map[string]struct{} {
	out := map[string]struct{}{}
	for _, d := range []int{-2, -1} {
		if iso, ok := addIsoDays(checkin, d); ok {
			out[iso] = struct{}{}
		}
	}
	if checkout != "" {
		out[checkout] = struct{}{}
		if iso, ok := addIsoDays(checkout, 1); ok {
			out[iso] = struct{}{}
		}
	}
	return out
}

type dayLayer struct {
	priority int
	classes  string
	label    string
	aria     string
	detail   adminCalendarDayDetail
}

func calendarStayStatusLabel(r reservation) string {
	switch normalizeStoredStatus(r.Status) {
	case "received":
		return "Awaiting approval"
	case "approved", "deposit_paid":
		return "Approved"
	case "upcoming":
		return "Upcoming"
	case "in_house":
		return "In house"
	case "completed":
		return "Completed"
	default:
		return "Approved"
	}
}

func formatCleaningDaysSummary(checkin, checkout string) string {
	d1, ok1 := addIsoDays(checkin, -2)
	d2, ok2 := addIsoDays(checkin, -1)
	if !ok1 || !ok2 || checkout == "" {
		return ""
	}
	after1 := checkout
	after2, ok3 := addIsoDays(checkout, 1)
	if !ok3 {
		return ""
	}
	short := func(iso string) string {
		t, ok := parseIsoDate(iso)
		if !ok {
			return iso
		}
		_, m, d := t.Date()
		return fmt.Sprintf("%02d.%02d", d, int(m))
	}
	yearTail := ""
	if t, ok := parseIsoDate(checkout); ok {
		yearTail = fmt.Sprintf(".%d", t.Year())
	}
	return fmt.Sprintf("%s–%s and %s–%s%s",
		short(d1), short(d2), short(after1), short(after2), yearTail)
}

func layerStay(r reservation, iso string, now time.Time) *dayLayer {
	gn, fake := guestDisplayName(r)
	short := guestShortLabel(gn)
	aria := fmt.Sprintf("%s, approved stay, %s", formatDisplayDate(iso), gn)
	if fake != "" {
		aria += " " + fake
	}
	return &dayLayer{
		priority: 100,
		classes:  "ad ad--stay ad--struck",
		label:    short,
		aria:     aria,
		detail: adminCalendarDayDetail{
			Kind:          "stay",
			ReservationID: r.ID,
			GuestName:     gn,
			FakeTag:       fake,
			DateRange:     formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout),
			Nights:        r.Nights,
			StatusLabel:   calendarStayStatusLabel(r),
			CleaningDays:  formatCleaningDaysSummary(r.Checkin, r.Checkout),
		},
	}
}

func layerAutoCleaning(r reservation, iso string, beforeStay bool) *dayLayer {
	gn, fake := guestDisplayName(r)
	titleGuest := gn
	if fake != "" {
		titleGuest += " " + fake
	}
	var note string
	if beforeStay {
		note = fmt.Sprintf("One full free day is kept before %s's stay (%s – %s).",
			titleGuest, formatDisplayDate(r.Checkin), formatDisplayDate(r.Checkout))
	} else {
		nextIn, _ := addIsoDays(r.Checkout, 2)
		note = fmt.Sprintf("%s checks out on %s. The rule keeps one full free day between stays.",
			titleGuest, formatDisplayDate(r.Checkout))
		if nextIn != "" {
			note += fmt.Sprintf(" The next stay can check in from %s.", formatDisplayDate(nextIn))
		}
	}
	return &dayLayer{
		priority: 50,
		classes:  "ad ad--cleaning ad--struck",
		label:    "Cleaning",
		aria:     formatDisplayDate(iso) + ", cleaning day",
		detail: adminCalendarDayDetail{
			Kind:           "cleaning",
			FollowStayID:   r.ID,
			FollowGuest:    gn,
			FakeTag:        fake,
			CheckoutISO:    r.Checkout,
			NextCheckinISO: "",
			CleaningNote:   note,
			ManualClose:    false,
		},
	}
}

func layerClosed(cr closedRange, iso string) *dayLayer {
	reason := cr.Reason
	if reason == "" {
		reason = defaultClosedRangeReason
	}
	dayCount := len(expandInclusiveRange(cr.From, cr.To))
	lbl := closedReasonLabel(reason)
	short := map[string]string{
		"owner_use":   "Owner",
		"maintenance": "Maint.",
		"other":       "Closed",
		"cleaning":    "Cleaning",
	}[reason]
	if short == "" {
		short = "Closed"
	}
	var classes string
	switch reason {
	case "cleaning":
		classes = "ad ad--cleaning ad--struck"
	case "owner_use":
		classes = "ad ad--closed ad--owner ad--struck"
	case "maintenance":
		classes = "ad ad--closed ad--maint ad--struck"
	default:
		classes = "ad ad--closed ad--other ad--struck"
	}
	closedAt := ""
	if !cr.ClosedAt.IsZero() {
		closedAt = adminTimeFormat(cr.ClosedAt)
	}
	return &dayLayer{
		priority: 70,
		classes:  classes,
		label:    short,
		aria:     fmt.Sprintf("%s, closed by owner, reason %s", formatDisplayDate(iso), lbl),
		detail: adminCalendarDayDetail{
			Kind:          "closed",
			ClosedRangeID: cr.ID,
			Reason:        reason,
			ReasonLabel:   lbl,
			Note:          cr.Note,
			ClosedBy:      cr.ClosedBy,
			ClosedAt:      closedAt,
			From:          cr.From,
			To:            cr.To,
			DayCount:      dayCount,
			ManualClose:   true,
		},
	}
}

func layerPending(r reservation, iso string) *dayLayer {
	gn, fake := guestDisplayName(r)
	aria := fmt.Sprintf("%s, pending request, not blocking", formatDisplayDate(iso))
	return &dayLayer{
		priority: 30,
		classes:  "ad ad--pending",
		label:    "Pending",
		aria:     aria,
		detail: adminCalendarDayDetail{
			Kind:          "pending",
			ReservationID: r.ID,
			GuestName:     gn,
			FakeTag:       fake,
			DateRange:     formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout),
			Nights:        r.Nights,
			StatusLabel:   "Awaiting approval",
		},
	}
}

func buildAdminCalendar(doc *reservationsDoc, year, month int, now time.Time) (adminCalendarPayload, error) {
	if month < 1 || month > 12 || year < 2000 || year > 2100 {
		return adminCalendarPayload{}, errBadDate
	}
	loc := sofiaLoc()
	first := time.Date(year, time.Month(month), 1, 0, 0, 0, 0, loc)
	last := first.AddDate(0, 1, -1)
	today := sofiaDay(now)

	var blockers []reservation
	var pending []reservation
	for _, r := range doc.Reservations {
		if r.Checkin == "" || r.Checkout == "" {
			continue
		}
		if normalizeStoredStatus(r.Status) == "received" {
			if nightOverlapsWindow(r.Checkin, r.Checkout, first.Format("2006-01-02"), last.Format("2006-01-02")) {
				pending = append(pending, r)
			}
			continue
		}
		if reservationBlocksCalendar(r, now) {
			blockers = append(blockers, r)
		}
	}

	stayNights := map[string]reservation{}
	gapNights := map[string]reservation{}
	for _, r := range blockers {
		for d := range stayNightDates(r.Checkin, r.Checkout) {
			stayNights[d] = r
		}
		for d := range stayBufferGapDates(r.Checkin, r.Checkout) {
			if _, isStay := stayNightDates(r.Checkin, r.Checkout)[d]; isStay {
				continue
			}
			gapNights[d] = r
		}
	}

	closedByDay := map[string]closedRange{}
	for _, cr := range doc.ClosedRanges {
		for _, d := range expandInclusiveRange(cr.From, cr.To) {
			closedByDay[d] = cr
		}
	}

	pendingByDay := map[string]reservation{}
	for _, r := range pending {
		for d := range stayNightDates(r.Checkin, r.Checkout) {
			pendingByDay[d] = r
		}
	}

	// Monday-first padding (ISO weekday: Mon=1 .. Sun=7)
	wd := int(first.Weekday())
	if wd == 0 {
		wd = 7
	}
	pad := wd - 1

	var days []adminCalendarDay
	for day := 1; day <= last.Day(); day++ {
		cur := time.Date(year, time.Month(month), day, 0, 0, 0, 0, loc)
		iso := cur.Format("2006-01-02")
		var best *dayLayer
		if r, ok := stayNights[iso]; ok {
			best = layerStay(r, iso, now)
		} else if cr, ok := closedByDay[iso]; ok {
			best = layerClosed(cr, iso)
		} else if r, ok := gapNights[iso]; ok {
			before := iso < r.Checkin
			best = layerAutoCleaning(r, iso, before)
		} else if r, ok := pendingByDay[iso]; ok {
			best = layerPending(r, iso)
		}
		classes := "ad ad--free"
		label := ""
		aria := fmt.Sprintf("%s, free", formatDisplayDate(iso))
		detail := adminCalendarDayDetail{Kind: "free", From: iso, To: iso}
		if best != nil {
			classes = best.classes
			label = best.label
			aria = best.aria
			detail = best.detail
		}
		if iso == today.Format("2006-01-02") {
			classes += " ad--today"
		}
		days = append(days, adminCalendarDay{
			Date: iso, Classes: classes, Label: label, Aria: aria, Detail: detail,
		})
	}

	var closedRows []adminCalendarClosedRow
	for _, cr := range doc.ClosedRanges {
		if !rangeOverlapsMonth(cr.From, cr.To, year, month) {
			continue
		}
		closedAt := ""
		if !cr.ClosedAt.IsZero() {
			closedAt = adminTimeFormat(cr.ClosedAt)
		}
		closedRows = append(closedRows, adminCalendarClosedRow{
			ID: cr.ID, From: cr.From, To: cr.To, Reason: cr.Reason,
			ReasonLabel: closedReasonLabel(cr.Reason), Note: cr.Note,
			ClosedBy: cr.ClosedBy, ClosedAt: closedAt,
			DayCount: len(expandInclusiveRange(cr.From, cr.To)),
		})
	}
	sort.Slice(closedRows, func(i, j int) bool { return closedRows[i].From < closedRows[j].From })

	mwf, mwt := first.Format("2006-01-02"), last.Format("2006-01-02")

	var stayRows []adminCalendarStayRow
	for _, r := range blockers {
		if !nightOverlapsWindow(r.Checkin, r.Checkout, mwf, mwt) {
			continue
		}
		gn, fake := guestDisplayName(r)
		stayRows = append(stayRows, adminCalendarStayRow{
			ID: r.ID, GuestName: gn, FakeTag: fake,
			DateRange: formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout),
			Nights:    r.Nights,
		})
	}
	sort.Slice(stayRows, func(i, j int) bool { return stayRows[i].DateRange < stayRows[j].DateRange })

	monthTitle := first.Format("January 2006")
	if closedRows == nil {
		closedRows = []adminCalendarClosedRow{}
	}
	if stayRows == nil {
		stayRows = []adminCalendarStayRow{}
	}
	return adminCalendarPayload{
		Year: year, Month: month, MonthTitle: monthTitle,
		TodayISO: today.Format("2006-01-02"), PadCells: pad,
		Days: days, ClosedRanges: closedRows, Stays: stayRows,
	}, nil
}

func nightOverlapsWindow(checkin, checkout, from, to string) bool {
	ci, ok1 := parseIsoDate(checkin)
	co, ok2 := parseIsoDate(checkout)
	wf, ok3 := parseIsoDate(from)
	wt, ok4 := parseIsoDate(to)
	if !ok1 || !ok2 || !ok3 || !ok4 {
		return false
	}
	return ci.Before(wt.AddDate(0, 0, 1)) && wf.Before(co)
}

func rangeOverlapsMonth(from, to string, year, month int) bool {
	loc := sofiaLoc()
	first := time.Date(year, time.Month(month), 1, 0, 0, 0, 0, loc)
	last := first.AddDate(0, 1, -1)
	wf, wt := first.Format("2006-01-02"), last.Format("2006-01-02")
	f, ok1 := parseIsoDate(from)
	t, ok2 := parseIsoDate(to)
	if !ok1 || !ok2 {
		return false
	}
	wfi, _ := parseIsoDate(wf)
	wti, _ := parseIsoDate(wt)
	return !t.Before(wfi) && !f.After(wti)
}