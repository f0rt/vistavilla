package main

import (
	"strings"
	"time"
)

const (
	approvalReplyHours           = 2
	depositHoursAfterApproval      = 48
	depositDaysBeforeArrival       = 7
	cleaningBookDaysBeforeArrival  = 3
	cleaningDoneHourDayBefore      = 20
)

type waitView struct {
	Key, Label, Whom, WaitClass string
	Overdue                     bool
	Lateness                    string
	ShowAsPill                  bool
}

type stayView struct {
	FilterKey       string
	Label           string
	StatusClass     string
	Icon            string
	StatusOverdue   bool
	SortDeadline    time.Time
	HasSortDeadline bool
	InTodo          bool
	InOverdue       bool
	Waiting         []waitView
}

func deriveStay(r reservation, now time.Time) stayView {
	eff := effectiveState(r, now)
	sv := stayView{FilterKey: derivedFilterKey(eff, r, now)}
	sv.fillStatusPill(r, now, eff)
	sv.fillWaiting(r, now, eff)
	sv.fillTodoOverdue(r, now, eff)
	return sv
}

func derivedFilterKey(eff string, r reservation, now time.Time) string {
	switch eff {
	case "received":
		return "awaiting_approval"
	case "in_house":
		return "in_house"
	case "completed":
		return "done"
	case "declined":
		return "declined"
	case "cancelled_guest":
		return "cancelled_guest"
	case "cancelled_host":
		return "cancelled_host"
	case "no_show":
		return "no_show"
	case "approved":
		if !r.DepositPaid {
			return "awaiting_deposit"
		}
		return "deposit_paid"
	case "upcoming":
		if !r.DepositPaid {
			return "awaiting_deposit"
		}
		if r.CleaningDoneAt.IsZero() == false {
			return "upcoming"
		}
		if r.CleaningBookedAt.IsZero() {
			return "cleaning_not_booked"
		}
		return "cleaning_booked"
	default:
		return eff
	}
}

func (sv *stayView) setPill(label, class, icon, filter string, dl time.Time, hasDL bool, now time.Time, canOverdue bool) {
	sv.FilterKey = filter
	sv.Label = label
	sv.StatusClass = class
	sv.Icon = icon
	if hasDL {
		sv.SortDeadline = dl
		sv.HasSortDeadline = true
		if canOverdue && statusOverdue(now, dl) {
			sv.StatusOverdue = true
			sv.StatusClass = "s7-overdue"
			sv.Icon = "alarm-clock"
			sv.Label = label + " · " + formatLateness(now.Sub(dl))
		}
	}
}

func (sv *stayView) fillStatusPill(r reservation, now time.Time, eff string) {
	switch {
	case eff == "declined":
		sv.setPill("Declined", "s7-closed", "circle-x", "declined", time.Time{}, false, now, false)
	case eff == "cancelled_guest":
		sv.setPill("Cancelled by guest", "s7-closed", "ban", "cancelled_guest", time.Time{}, false, now, false)
	case eff == "cancelled_host":
		sv.setPill("Cancelled by host", "s7-closed", "ban", "cancelled_host", time.Time{}, false, now, false)
	case eff == "no_show":
		sv.setPill("No-show", "s7-closed", "user-x", "no_show", time.Time{}, false, now, false)
	case eff == "received":
		sv.setPill("Awaiting approval", "s7-approval", "inbox", "awaiting_approval", approvalDeadline(r), true, now, true)
	case eff == "in_house":
		sv.setPill("In the house", "s7-inhouse", "house", "in_house", time.Time{}, false, now, false)
	case eff == "completed":
		sv.setPill("Done", "s7-done", "circle-check", "done", time.Time{}, false, now, false)
	case (eff == "approved" || eff == "upcoming") && !r.DepositPaid:
		sv.setPill("Awaiting deposit", "s7-deposit", "wallet", "awaiting_deposit", depositDeadline(r), true, now, true)
	case eff == "approved" && r.DepositPaid:
		sv.setPill("Deposit paid", "s7-paid", "badge-check", "deposit_paid", time.Time{}, false, now, false)
	case eff == "upcoming" && r.DepositPaid && r.CleaningBookedAt.IsZero() && r.CleaningDoneAt.IsZero():
		if dl, ok := cleaningBookDeadline(r); ok {
			sv.setPill("Cleaning not booked", "s7-cleanopen", "spray-can", "cleaning_not_booked", dl, true, now, true)
		} else {
			sv.setPill("Cleaning not booked", "s7-cleanopen", "spray-can", "cleaning_not_booked", time.Time{}, false, now, false)
		}
	case eff == "upcoming" && r.DepositPaid && !r.CleaningBookedAt.IsZero() && r.CleaningDoneAt.IsZero():
		if dl, ok := cleaningDoneDeadline(r); ok {
			sv.setPill("Cleaning booked", "s7-cleanbooked", "calendar-check", "cleaning_booked", dl, true, now, true)
		} else {
			sv.setPill("Cleaning booked", "s7-cleanbooked", "calendar-check", "cleaning_booked", time.Time{}, false, now, false)
		}
	case eff == "upcoming" && r.DepositPaid && !r.CleaningDoneAt.IsZero():
		sv.setPill("Upcoming", "s7-upcoming", "calendar-days", "upcoming", time.Time{}, false, now, false)
	default:
		_, _, lbl := stateUILabel(eff)
		sv.setPill(lbl, "s7-closed", "circle-x", eff, time.Time{}, false, now, false)
	}
}

func (sv *stayView) fillWaiting(r reservation, now time.Time, eff string) {
	if eff == "received" {
		sv.Waiting = append(sv.Waiting, quietWait("approval", "Approval decision", "Ryan's agent", "w6-approval"))
	}
	if (eff == "approved" || eff == "upcoming") && !r.DepositPaid {
		sv.Waiting = append(sv.Waiting, quietWait("deposit", "Deposit payment", "Guest", "w6-deposit"))
	}
	if eff == "upcoming" && r.CleaningBookedAt.IsZero() && r.CleaningDoneAt.IsZero() {
		w := quietWait("clean_book", "Cleaning to be booked", "Ryan's agent", "w6-cleanopen")
		dl, ok := cleaningBookDeadline(r)
		if ok && !r.DepositPaid && statusOverdue(now, dl) {
			w.ShowAsPill = true
			w.Overdue = true
			w.Lateness = formatLateness(now.Sub(dl))
			w.Label = "Cleaning to be booked · " + w.Lateness
		}
		sv.Waiting = append(sv.Waiting, w)
	}
	if eff == "upcoming" && r.DepositPaid && !r.CleaningBookedAt.IsZero() && r.CleaningDoneAt.IsZero() {
		w := quietWait("clean_done", "Cleaning to be done", "Cleaners", "w6-cleanbooked")
		sv.Waiting = append(sv.Waiting, w)
	}
	sv.addReplyWaiting(r, now)
}

func (sv *stayView) addReplyWaiting(r reservation, now time.Time) {
	if r.Decision == nil || r.Decision.Delivery != "not_sent" {
		return
	}
	dl := r.Decision.At.Add(time.Duration(approvalReplyHours) * time.Hour)
	od := statusOverdue(now, dl)
	w := waitView{Key: "reply", Label: "Reply not sent", Whom: "Ryan's agent", WaitClass: "w6-reply"}
	if od {
		w.Lateness = formatLateness(now.Sub(dl))
		w.ShowAsPill = true
		w.Overdue = true
		w.Label = "Reply not sent · " + w.Lateness
	}
	sv.Waiting = append(sv.Waiting, w)
}

func (sv *stayView) fillTodoOverdue(r reservation, now time.Time, eff string) {
	replyTodo := r.Decision != nil && r.Decision.Delivery == "not_sent"
	switch sv.FilterKey {
	case "awaiting_approval", "awaiting_deposit", "cleaning_not_booked":
		sv.InTodo = true
	case "cleaning_booked":
		if sv.StatusOverdue {
			sv.InTodo = true
		}
	}
	if replyTodo {
		sv.InTodo = true
	}
	if sv.StatusOverdue {
		sv.InOverdue = true
	}
	for _, w := range sv.Waiting {
		if w.ShowAsPill && w.Overdue {
			sv.InOverdue = true
		}
	}
}

func quietWait(key, label, whom, class string) waitView {
	return waitView{Key: key, Label: label, Whom: whom, WaitClass: class}
}

func replyNotSentActive(r reservation) bool {
	return r.Decision != nil && r.Decision.Delivery == "not_sent"
}

func statusOverdue(now, deadline time.Time) bool {
	return !now.Before(deadline)
}

func formatLateness(d time.Duration) string {
	if d < 48*time.Hour {
		h := int(d.Hours())
		if h < 1 {
			h = 1
		}
		return fmtDurHours(h)
	}
	days := int(d.Hours() / 24)
	if days < 2 {
		days = 2
	}
	return fmtDurDays(days)
}

func fmtDurHours(h int) string {
	return strconvItoa(h) + "h"
}

func fmtDurDays(d int) string {
	return strconvItoa(d) + "d"
}

func strconvItoa(n int) string {
	return fmtInt(n)
}

func fmtInt(n int) string {
	if n == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	neg := n < 0
	if neg {
		n = -n
	}
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		b[i] = '-'
	}
	return string(b[i:])
}

func approvalDeadline(r reservation) time.Time {
	start := r.ReceivedAt
	if r.Reopened {
		for i := len(r.History) - 1; i >= 0; i-- {
			h := r.History[i]
			if h.Action == "api_state_set" && strings.Contains(h.Detail, "received") {
				start = h.At
				break
			}
		}
	}
	return start.Add(time.Duration(approvalReplyHours) * time.Hour)
}

func approvedAt(r reservation) time.Time {
	var at time.Time
	for _, h := range r.History {
		switch h.Action {
		case "approved", "approve":
			if h.At.After(at) {
				at = h.At
			}
		case "api_state_set":
			if strings.Contains(h.Detail, "→ approved") || strings.HasSuffix(strings.TrimSpace(h.Detail), "approved") {
				if h.At.After(at) {
					at = h.At
				}
			}
		}
	}
	if at.IsZero() {
		return r.ReceivedAt
	}
	return at
}

func depositDeadline(r reservation) time.Time {
	at48 := approvedAt(r).Add(time.Duration(depositHoursAfterApproval) * time.Hour)
	ci, ok := parseISODay(r.Checkin)
	if !ok {
		return at48
	}
	arrival := ci.AddDate(0, 0, -depositDaysBeforeArrival)
	if arrival.Before(at48) {
		return arrival
	}
	return at48
}

func cleaningBookDeadline(r reservation) (time.Time, bool) {
	ci, ok := parseISODay(r.Checkin)
	if !ok {
		return time.Time{}, false
	}
	return ci.AddDate(0, 0, -cleaningBookDaysBeforeArrival), true
}

func cleaningDoneDeadline(r reservation) (time.Time, bool) {
	ci, ok := parseISODay(r.Checkin)
	if !ok {
		return time.Time{}, false
	}
	loc := sofiaLoc()
	y, m, d := ci.AddDate(0, 0, -1).Date()
	return time.Date(y, m, d, cleaningDoneHourDayBefore, 0, 0, 0, loc), true
}

func formatTableDateRange(checkin, checkout string) string {
	if checkin == "" && checkout == "" {
		return ""
	}
	ci, ok1 := parseIsoDate(checkin)
	co, ok2 := parseIsoDate(checkout)
	if !ok1 || !ok2 {
		return formatDisplayDate(checkin) + " – " + formatDisplayDate(checkout)
	}
	if ci.Month() == co.Month() && ci.Year() == co.Year() {
		return ci.Format("02") + "–" + co.Format("02.01.2006")
	}
	return ci.Format("02.01") + " – " + co.Format("02.01.2006")
}

func sortKeyTodoOverdue(r reservation, now time.Time) (overdue bool, deadline time.Time, hasDL bool) {
	sv := deriveStay(r, now)
	overdue = sv.InOverdue
	var worst time.Time
	found := false
	consider := func(dl time.Time, isOD bool) {
		if !isOD {
			return
		}
		if !found || dl.Before(worst) {
			worst = dl
			found = true
		}
	}
	if sv.HasSortDeadline && sv.StatusOverdue {
		consider(sv.SortDeadline, true)
	}
	if r.Decision != nil && r.Decision.Delivery == "not_sent" {
		dl := r.Decision.At.Add(time.Duration(approvalReplyHours) * time.Hour)
		consider(dl, statusOverdue(now, dl))
	}
	for _, w := range sv.Waiting {
		if !w.ShowAsPill || !w.Overdue {
			continue
		}
		switch w.Key {
		case "reply":
			if r.Decision != nil {
				dl := r.Decision.At.Add(time.Duration(approvalReplyHours) * time.Hour)
				consider(dl, true)
			}
		case "clean_book":
			if dl, ok := cleaningBookDeadline(r); ok {
				consider(dl, true)
			}
		}
	}
	return overdue, worst, found
}

func stageMatchesV7(r reservation, now time.Time, stage string) bool {
	stage = strings.TrimSpace(strings.ToLower(stage))
	if stage == "" || stage == "todo" {
		return deriveStay(r, now).InTodo
	}
	if stage == "overdue" {
		return deriveStay(r, now).InOverdue
	}
	eff := effectiveState(r, now)
	return stageMatches(eff, stage)
}

func stateFilterMatches(r reservation, now time.Time, stateF string) bool {
	stateF = strings.TrimSpace(strings.ToLower(stateF))
	if stateF == "" || stateF == "all" {
		return true
	}
	return deriveStay(r, now).FilterKey == stateF
}