package main

import (
	"fmt"
	"strings"
	"time"
)

const sofiaTZ = "Europe/Sofia"

var allLifecycleStates = []string{
	"received", "approved", "upcoming", "in_house", "completed", "cleaning_notified", "cleaned",
	"declined", "cancelled_guest", "cancelled_host", "no_show",
}

func sofiaLoc() *time.Location {
	loc, err := time.LoadLocation(sofiaTZ)
	if err != nil {
		return time.UTC
	}
	return loc
}

func sofiaDay(t time.Time) time.Time {
	loc := sofiaLoc()
	y, m, d := t.In(loc).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, loc)
}

func parseISODay(iso string) (time.Time, bool) {
	t, ok := parseIsoDate(iso)
	if !ok || iso == "" {
		return time.Time{}, false
	}
	loc := sofiaLoc()
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, loc), true
}

func normalizeStoredStatus(s string) string {
	s = strings.TrimSpace(strings.ToLower(s))
	switch s {
	case "new":
		return "received"
	case "denied":
		return "declined"
	case "cancelled":
		return "cancelled_host"
	default:
		return s
	}
}

func validLifecycleState(s string) bool {
	s = normalizeStoredStatus(s)
	for _, x := range allLifecycleStates {
		if x == s {
			return true
		}
	}
	return false
}

// effectiveState derives the lifecycle state shown in the UI and used for API checks.
// Stored status only changes on explicit writes (API, legacy actions, migration).
func effectiveState(r reservation, now time.Time) string {
	stored := normalizeStoredStatus(r.Status)
	switch stored {
	case "received", "declined", "cancelled_guest", "cancelled_host", "no_show", "cleaned":
		return stored
	}
	ci, okIn := parseISODay(r.Checkin)
	co, okOut := parseISODay(r.Checkout)
	if !okIn || !okOut {
		return stored
	}
	today := sofiaDay(now)
	if stored == "cleaning_notified" {
		if !today.Before(co.AddDate(0, 0, 2)) {
			return "cleaned"
		}
		return "cleaning_notified"
	}
	if stored == "completed" {
		if !today.Before(co.AddDate(0, 0, 2)) {
			return "cleaned"
		}
		return "completed"
	}
	if stored != "approved" && stored != "upcoming" && stored != "in_house" {
		return stored
	}
	if today.Before(ci.AddDate(0, 0, -14)) {
		return "approved"
	}
	if today.Before(ci) {
		return "upcoming"
	}
	if today.Before(co) {
		return "in_house"
	}
	if !today.Before(co.AddDate(0, 0, 2)) {
		return "cleaned"
	}
	return "completed"
}

func statusOccupiesDates(stored string, effective string) bool {
	stored = normalizeStoredStatus(stored)
	if stored == "approved" || stored == "upcoming" || stored == "in_house" {
		return true
	}
	switch effective {
	case "approved", "upcoming", "in_house":
		return true
	default:
		return false
	}
}

func apiAllowedTargets(effective string) []string {
	r := reservation{Status: effective}
	return apiAllowedTargetsFor(r, time.Now().UTC())
}

func apiAllowedTargetsFor(r reservation, now time.Time) []string {
	effective := effectiveState(r, now)
	switch normalizeStoredStatus(effective) {
	case "received":
		return []string{"approved", "declined"}
	case "approved":
		return []string{"cancelled_guest", "cancelled_host"}
	case "upcoming":
		out := []string{"cancelled_guest", "cancelled_host"}
		if ci, ok := parseISODay(r.Checkin); ok && !sofiaDay(now).Before(ci) {
			out = append(out, "no_show")
		}
		return out
	case "in_house":
		return []string{"no_show"}
	case "completed":
		return []string{"cleaning_notified"}
	case "cleaning_notified":
		return []string{"cleaned"}
	case "declined", "cancelled_guest", "cancelled_host", "no_show":
		return []string{"received"}
	default:
		return nil
	}
}

func apiCanTransition(r reservation, now time.Time, to string) bool {
	to = normalizeStoredStatus(to)
	for _, a := range apiAllowedTargetsFor(r, now) {
		if a == to {
			return true
		}
	}
	return false
}

func stageBucket(effective string) string {
	eff := normalizeStoredStatus(effective)
	switch eff {
	case "received", "approved", "upcoming", "in_house":
		return "active"
	case "completed", "cleaning_notified":
		return "turnover"
	case "cleaned":
		return "past"
	case "declined", "cancelled_guest", "cancelled_host", "no_show":
		return "closed"
	default:
		return ""
	}
}

func stageMatches(effective, stage string) bool {
	stage = strings.TrimSpace(strings.ToLower(stage))
	if stage == "" || stage == "all" {
		return true
	}
	eff := normalizeStoredStatus(effective)
	switch stage {
	case "active":
		return eff == "received" || eff == "approved" || eff == "upcoming" || eff == "in_house"
	case "upcoming":
		return eff == "upcoming"
	case "inhouse", "in_house":
		return eff == "in_house"
	case "turnover":
		return eff == "completed" || eff == "cleaning_notified"
	case "past":
		return eff == "cleaned"
	case "closed":
		return eff == "declined" || eff == "cancelled_guest" || eff == "cancelled_host" || eff == "no_show"
	default:
		return eff == stage
	}
}

func stateUILabel(storedOrEffective string) (cssClass, icon, label string) {
	s := normalizeStoredStatus(storedOrEffective)
	switch s {
	case "received":
		return "st--received", "●", "Received"
	case "approved":
		return "st--approved", "✓", "Approved"
	case "upcoming":
		return "st--upcoming", "◷", "Upcoming"
	case "in_house":
		return "st--inhouse", "⌂", "In the house"
	case "completed":
		return "st--completed", "■", "Completed"
	case "cleaning_notified":
		return "st--cleaning", "◇", "Cleaning company notified"
	case "cleaned":
		return "st--cleaned", "✦", "Cleaned"
	case "declined":
		return "st--declined", "✕", "Declined"
	case "cancelled_guest":
		return "st--cguest", "⊘", "Cancelled by guest"
	case "cancelled_host":
		return "st--chost", "⊖", "Cancelled by host"
	case "no_show":
		return "st--noshow", "∅", "No-show"
	default:
		return "st--received", "●", s
	}
}

func timelineActorLabel(actor string) string {
	switch strings.ToLower(strings.TrimSpace(actor)) {
	case "api":
		return "Ryan's agent"
	case "system":
		return "System"
	case "":
		return "Guest"
	default:
		if strings.Contains(actor, "@") {
			return "Ryan's agent"
		}
		return actor
	}
}

func reservationUpdatedAt(r reservation) time.Time {
	latest := r.ReceivedAt
	for _, h := range r.History {
		if h.At.After(latest) {
			latest = h.At
		}
	}
	if r.Decision != nil && r.Decision.At.After(latest) {
		latest = r.Decision.At
	}
	if r.Decision != nil && !r.Decision.LastDeliveryAttemptAt.IsZero() && r.Decision.LastDeliveryAttemptAt.After(latest) {
		latest = r.Decision.LastDeliveryAttemptAt
	}
	return latest
}

func adminTimeFormat(t time.Time) string {
	return t.In(sofiaLoc()).Format("02.01.2006 15:04")
}

func adminTimeFormatLines(t time.Time) (date, clock string) {
	tt := t.In(sofiaLoc())
	return tt.Format("02.01.2006"), tt.Format("15:04")
}

func replyNotSentFlag(r reservation) bool {
	return r.Decision != nil && r.Decision.Delivery == "not_sent"
}

func replySentFlag(r reservation) bool {
	return r.Decision != nil && r.Decision.Delivery == "sent"
}

func overlapBlockingDoc(doc *reservationsDoc, exceptID, checkin, checkout string, now time.Time) (*reservation, error) {
	for i := range doc.Reservations {
		r := &doc.Reservations[i]
		if r.ID == exceptID {
			continue
		}
		eff := effectiveState(*r, now)
		if !statusOccupiesDates(normalizeStoredStatus(r.Status), eff) {
			continue
		}
		if r.Checkin == "" || r.Checkout == "" {
			continue
		}
		ov, err := staysOverlap(checkin, checkout, r.Checkin, r.Checkout)
		if err != nil {
			return nil, err
		}
		if ov {
			cp := *r
			return &cp, nil
		}
	}
	return nil, nil
}

func apiConflictJSON(effective string, r reservation, now time.Time) map[string]any {
	return map[string]any{
		"error":           "transition not allowed",
		"effective_state": effective,
		"allowed":         apiAllowedTargetsFor(r, now),
	}
}

func fmtOverlapErr(other reservation) string {
	dr := formatDisplayDate(other.Checkin) + "–" + formatDisplayDate(other.Checkout)
	return fmt.Sprintf("These dates overlap a stay with %s (%s).", other.Name, dr)
}