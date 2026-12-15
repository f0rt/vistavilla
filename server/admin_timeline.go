package main

import (
	"fmt"
	"strings"
	"time"
)

type timelineItem struct {
	Done, Future   bool
	Dot            string
	Title          string
	MetaDate       string
	Actor          string
	Note           string
}

func buildReservationTimeline(r reservation, now time.Time) []timelineItem {
	var items []timelineItem
	eff := effectiveState(r, now)
	stored := normalizeStoredStatus(r.Status)
	ci, hasCI := parseISODay(r.Checkin)
	co, hasCO := parseISODay(r.Checkout)

	items = append(items, timelineItem{
		Done: true, Dot: "✉", Title: "Received",
		MetaDate: adminTimeFormat(r.ReceivedAt), Actor: "Guest",
		Note: receivedNote(r),
	})

	for _, h := range r.History {
		if h.Action == "received" || h.Action == "api_state_set" {
			continue
		}
		actor := timelineActorLabel(h.Actor)
		items = append(items, timelineItem{
			Done: true, Dot: timelineDotForAction(h.Action), Title: timelineTitleForAction(h),
			MetaDate: adminTimeFormat(h.At), Actor: actor, Note: strings.TrimSpace(h.Detail),
		})
	}

	if r.Decision != nil {
		switch r.Decision.Delivery {
		case "sent":
			at := r.Decision.At
			if !r.Decision.LastDeliveryAttemptAt.IsZero() {
				at = r.Decision.LastDeliveryAttemptAt
			}
			items = append(items, timelineItem{
				Done: true, Dot: "➤", Title: replySentTitle(r),
				MetaDate: adminTimeFormat(at), Actor: "System",
				Note: replySentNote(r),
			})
		case "not_sent":
			items = append(items, timelineItem{
				Done: true, Dot: "➤", Title: "Reply not sent",
				MetaDate: adminTimeFormat(r.Decision.At), Actor: "System",
				Note: r.Decision.DeliveryDetail,
			})
		}
	}

	if r.GuestConfirmed {
		at := reservationUpdatedAt(r)
		items = append(items, timelineItem{
			Done: true, Dot: "✓", Title: "Confirmed by guest",
			MetaDate: adminTimeFormat(at), Actor: "Guest",
			Note: "Guest replied to confirm the stay.",
		})
	}

	for _, h := range r.History {
		if h.Action != "api_state_set" {
			continue
		}
		actor := timelineActorLabel(h.Actor)
		title := apiHistoryTitle(h.Detail, stored)
		items = append(items, timelineItem{
			Done: true, Dot: timelineDotForState(title), Title: title,
			MetaDate: adminTimeFormat(h.At), Actor: actor, Note: strings.TrimSpace(h.Detail),
		})
	}

	if hasCI && hasCO && (stored == "approved" || stored == "cleaning_notified" || stored == "cleaned" ||
		eff == "approved" || eff == "upcoming" || eff == "in_house" || eff == "completed" || eff == "cleaned") {
		appendDateMilestones(&items, r, now, ci, co, eff, stored)
	}

	return dedupeTimeline(items)
}

func appendDateMilestones(items *[]timelineItem, r reservation, now, ci, co time.Time, eff, stored string) {
	upcomingFrom := ci.AddDate(0, 0, -14)
	milestones := []struct {
		state string
		title string
		dot   string
		at    time.Time
		note  string
		actor string
	}{
		{"upcoming", "Upcoming", "◷", upcomingFrom, "Automatic, by date.",
			"System"},
		{"in_house", "Checked in · In the house", "⌂", ci, "Automatic on the arrival date.", "System"},
		{"completed", "Checked out · Completed", "■", co, "Automatic on the departure date.", "System"},
	}
	for _, m := range milestones {
		done := !sofiaDay(now).Before(sofiaDay(m.at))
		if m.state == "upcoming" && eff == "approved" && sofiaDay(now).Before(upcomingFrom) {
			done = false
		}
		meta := plannedMeta(m.state, m.at)
		if done {
			meta = adminTimeFormat(m.at)
		}
		*items = append(*items, timelineItem{
			Done: done, Future: !done, Dot: m.dot, Title: m.title,
			MetaDate: meta, Actor: m.actor, Note: m.note,
		})
	}
	if stored == "cleaning_notified" || eff == "cleaning_notified" {
		*items = append(*items, timelineItem{
			Done: true, Dot: "◇", Title: "Cleaning company notified",
			MetaDate: cleaningNotifiedMeta(r), Actor: "Ryan's agent",
			Note: "Recorded by Ryan's agent after the cleaning company is told. No cleaner integration.",
		})
	} else if eff != "declined" && eff != "cancelled_guest" && eff != "cancelled_host" && eff != "no_show" && eff != "received" {
		*items = append(*items, timelineItem{
			Future: true, Dot: "◇", Title: "Cleaning company notified",
			MetaDate: "Planned: after " + formatDisplayDate(r.Checkout) + " · Ryan's agent",
			Actor: "Ryan's agent",
			Note: "Recorded by Ryan's agent after the cleaning company is told. No cleaner integration.",
		})
	}
	cleanAt := co.AddDate(0, 0, 2)
	if stored == "cleaned" || eff == "cleaned" {
		*items = append(*items, timelineItem{
			Done: true, Dot: "✦", Title: "Cleaned",
			MetaDate: cleanedMeta(r, cleanAt), Actor: timelineActorForCleaned(r),
			Note: "Recorded by Ryan's agent when the villa is cleaned and ready for the next guest.",
		})
	} else if stored == "cleaning_notified" || eff == "completed" || eff == "cleaned" || stored == "approved" {
		done := !sofiaDay(now).Before(cleanAt)
		if stored == "cleaning_notified" {
			done = false
		}
		meta := "Planned: " + adminTimeFormat(cleanAt)
		if done && stored != "cleaning_notified" {
			meta = adminTimeFormat(cleanAt)
		}
		*items = append(*items, timelineItem{
			Done: done, Future: !done, Dot: "✦", Title: "Cleaned",
			MetaDate: meta, Actor: "System",
			Note: "Automatic two days after departure if not already recorded.",
		})
	}
}

func plannedMeta(state string, at time.Time) string {
	switch state {
	case "upcoming":
		return "Planned: from " + at.Format("02.01.2006") + " (14 days before arrival)"
	case "in_house":
		return "Planned: " + at.Format("02.01.2006")
	case "completed":
		return "Planned: " + at.Format("02.01.2006")
	default:
		return "Planned"
	}
}

func receivedNote(r reservation) string {
	guests := fmt.Sprintf("%d adults", r.Adults)
	if r.Children > 0 {
		guests += fmt.Sprintf(", %d children", r.Children)
	} else {
		guests += ", no children"
	}
	lang := "English"
	if r.Lang == "bg" {
		lang = "Bulgarian"
	}
	return fmt.Sprintf("Enquiry from the website (%s), %s.", lang, guests)
}

func replySentTitle(r reservation) string {
	if r.ContactKind == "phone" {
		return "Reply recorded (phone)"
	}
	return "Reply sent by email"
}

func replySentNote(r reservation) string {
	if r.ContactKind == "phone" {
		return "Phone enquiry marked as replied."
	}
	return "Approval reply delivered to " + r.Contact + "."
}

func apiHistoryTitle(detail, stored string) string {
	parts := strings.Fields(strings.ReplaceAll(detail, "→", " "))
	if len(parts) > 0 {
		last := strings.TrimSpace(parts[len(parts)-1])
		if _, _, label := stateUILabel(last); label != "" {
			return label
		}
	}
	_, _, label := stateUILabel(stored)
	return label
}

func timelineDotForState(title string) string {
	_, icon, _ := stateUILabel(strings.ToLower(strings.Split(title, " ")[0]))
	if icon != "" {
		return icon
	}
	return "●"
}

func timelineDotForAction(action string) string {
	switch action {
	case "approved", "approve":
		return "✓"
	case "denied", "deny", "declined":
		return "✕"
	default:
		return "●"
	}
}

func timelineTitleForAction(h historyEntry) string {
	switch h.Action {
	case "approved", "approve":
		return "Approved"
	case "denied", "deny":
		return "Declined"
	default:
		return h.Action
	}
}

func cleaningNotifiedMeta(r reservation) string {
	for i := len(r.History) - 1; i >= 0; i-- {
		h := r.History[i]
		if h.Action == "api_state_set" && strings.Contains(h.Detail, "cleaning_notified") {
			return adminTimeFormat(h.At) + " · Ryan's agent"
		}
	}
	return adminTimeFormat(reservationUpdatedAt(r)) + " · Ryan's agent"
}

func cleanedMeta(r reservation, autoAt time.Time) string {
	if normalizeStoredStatus(r.Status) == "cleaned" {
		for i := len(r.History) - 1; i >= 0; i-- {
			h := r.History[i]
			if h.Action == "api_state_set" && strings.Contains(h.Detail, "cleaned") {
				return adminTimeFormat(h.At) + " · Ryan's agent"
			}
		}
	}
	return adminTimeFormat(autoAt) + " · System"
}

func timelineActorForCleaned(r reservation) string {
	if normalizeStoredStatus(r.Status) == "cleaned" {
		return "Ryan's agent"
	}
	return "System"
}

func dedupeTimeline(items []timelineItem) []timelineItem {
	seen := map[string]bool{}
	var out []timelineItem
	for _, it := range items {
		key := it.Title + "|" + it.MetaDate
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, it)
	}
	return out
}