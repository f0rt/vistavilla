package main

import (
	"fmt"
	"html/template"
	"strings"
	"time"

	"github.com/f0rt/vistavilla/server/adminhtml"
)

type timelineItem struct {
	Done, Future     bool
	TlClass          string
	DotHTML          template.HTML
	Title            string
	MetaDate         string
	Actor            string
	Note             string
}

func buildReservationTimeline(r reservation, now time.Time) []timelineItem {
	var items []timelineItem
	eff := effectiveState(r, now)
	ci, hasCI := parseISODay(r.Checkin)
	co, hasCO := parseISODay(r.Checkout)

	items = append(items, timelineItem{
		Done: true, TlClass: "tl6-approval", Title: "Received",
		MetaDate: adminTimeFormat(r.ReceivedAt), Actor: "Guest",
		Note: receivedNote(r),
	})

	for _, h := range r.History {
		if h.Action == "received" {
			continue
		}
		switch h.Action {
		case "deposit_paid":
			items = append(items, timelineItem{
				Done: true, TlClass: "tl6-paid", Title: "Deposit paid",
				MetaDate: adminTimeFormat(h.At), Actor: "Guest",
				Note: "Paid by the guest and recorded by Ryan's agent. The deposit counts as the guest's confirmation.",
			})
		case "cleaning_booked":
			note := strings.TrimSpace(h.Detail)
			if note == "" {
				note = cleaningBookedNote(r)
			}
			items = append(items, timelineItem{
				Done: true, TlClass: "tl6-cleanbooked", Title: "Cleaning booked",
				MetaDate: adminTimeFormat(h.At), Actor: "Ryan's agent", Note: note,
			})
		case "cleaning_done":
			items = append(items, timelineItem{
				Done: true, TlClass: "tl6-upcoming", Title: "Cleaning done",
				MetaDate: adminTimeFormat(h.At), Actor: "Ryan's agent", Note: strings.TrimSpace(h.Detail),
			})
		case "api_state_set":
			title := apiHistoryTitle(h.Detail, r.Status)
			if strings.EqualFold(title, "Approved") {
				items = append(items, timelineItem{
					Done: true, TlClass: "tl6-done", Title: "Approved",
					MetaDate: adminTimeFormat(h.At), Actor: "Ryan's agent",
					Note: approvedTimelineNote(r),
				})
				continue
			}
			items = append(items, timelineItem{
				Done: true, TlClass: timelineClassForTitle(title), Title: title,
				MetaDate: adminTimeFormat(h.At), Actor: timelineActorLabel(h.Actor),
				Note: strings.TrimSpace(h.Detail),
			})
		case "approved", "approve":
			items = append(items, timelineItem{
				Done: true, TlClass: "tl6-done", Title: "Approved",
				MetaDate: adminTimeFormat(h.At), Actor: "Ryan's agent",
				Note: approvedTimelineNote(r),
			})
		case "denied", "deny", "declined":
			items = append(items, timelineItem{
				Done: true, TlClass: "tl6-approval", Title: "Declined",
				MetaDate: adminTimeFormat(h.At), Actor: timelineActorLabel(h.Actor),
				Note: strings.TrimSpace(h.Detail),
			})
		case "migrate_v7_cleaning":
			items = append(items, timelineItem{
				Done: true, TlClass: "tl6-done", Title: "Done",
				MetaDate: adminTimeFormat(h.At), Actor: "System", Note: h.Detail,
			})
		}
	}

	if r.Decision != nil {
		switch r.Decision.Delivery {
		case "sent":
			at := r.Decision.At
			if !r.Decision.LastDeliveryAttemptAt.IsZero() {
				at = r.Decision.LastDeliveryAttemptAt
			}
			items = append(items, timelineItem{
				Done: true, Title: replySentTitle(r),
				MetaDate: adminTimeFormat(at), Actor: "System",
				Note: replySentNote(r),
			})
		case "not_sent":
			items = append(items, timelineItem{
				Done: true, Title: "Reply not sent",
				MetaDate: adminTimeFormat(r.Decision.At), Actor: "System",
				Note: r.Decision.DeliveryDetail,
			})
		}
	}

	if hasCI && hasCO && eff != "declined" && eff != "cancelled_guest" && eff != "cancelled_host" && eff != "no_show" && eff != "received" {
		appendArrivalTimeline(&items, r, now, ci, co, eff)
	}

	return applyTimelineDots(dedupeTimeline(items))
}

func approvedTimelineNote(r reservation) string {
	dl := depositDeadline(r)
	return fmt.Sprintf("Approved by Ryan's agent. Deposit requested; due by %s or 7 days before arrival, whichever is first.", adminTimeFormat(dl))
}

func applyTimelineDots(items []timelineItem) []timelineItem {
	for i := range items {
		items[i].DotHTML = timelineDotHTML(items[i])
	}
	return items
}

func timelineDotHTML(it timelineItem) template.HTML {
	switch it.Title {
	case "Received":
		return adminhtml.LucideIconClass("inbox", "si si--tl", 16)
	case "Approved":
		return adminhtml.LucideIconClass("check", "si si--tl", 16)
	case "Deposit paid":
		return adminhtml.LucideIconClass("badge-check", "si si--tl", 16)
	case "Cleaning booked", "Cleaning done":
		return adminhtml.LucideIconClass("calendar-check", "si si--tl", 16)
	case "Arrival":
		return adminhtml.LucideIconClass("palm", "si si--tl", 16)
	default:
		if strings.Contains(strings.ToLower(it.Title), "declin") {
			return adminhtml.LucideIconClass("circle-x", "si si--tl", 16)
		}
		return adminhtml.LucideIconClass("circle-check", "si si--tl", 16)
	}
}

func appendArrivalTimeline(items *[]timelineItem, r reservation, now, ci, co time.Time, eff string) {
	bookPlanned, _ := cleaningBookDeadline(r)
	if r.CleaningBookedAt.IsZero() && !bookPlanned.IsZero() && (eff == "upcoming" || eff == "approved") && r.DepositPaid {
		*items = append(*items, timelineItem{
			Future: true, TlClass: "tl6-cleanbooked", Title: "Cleaning booked",
			MetaDate: "Planned: by " + bookPlanned.In(sofiaLoc()).Format("02.01.2006"),
			Actor: "Ryan's agent", Note: cleaningBookedNote(r),
		})
	}
	arrivalDone := !sofiaDay(now).Before(ci)
	*items = append(*items, timelineItem{
		Done: arrivalDone, Future: !arrivalDone, TlClass: "tl6-upcoming", Title: "Arrival",
		MetaDate: plannedOrAt(arrivalDone, ci),
	})
	if !sofiaDay(now).Before(co) {
		*items = append(*items, timelineItem{
			Done: true, TlClass: "tl6-done", Title: "Done",
			MetaDate: adminTimeFormat(co), Actor: "System",
			Note: "Automatic on the departure date.",
		})
	} else if eff == "completed" || eff == "in_house" || eff == "upcoming" {
		*items = append(*items, timelineItem{
			Future: true, TlClass: "tl6-done", Title: "Done",
			MetaDate: "Planned: " + co.In(sofiaLoc()).Format("02.01.2006"),
			Actor: "System", Note: "Automatic on the departure date.",
		})
	}
}

func plannedOrAt(done bool, at time.Time) string {
	if done {
		return adminTimeFormat(at)
	}
	return "Planned: " + at.In(sofiaLoc()).Format("02.01.2006")
}

func cleaningBookedNote(r reservation) string {
	ci, ok := parseISODay(r.Checkin)
	if !ok {
		return "Book cleaning before arrival."
	}
	dayBefore := ci.AddDate(0, 0, -1)
	return fmt.Sprintf("Cleaning is arranged for the day before arrival (%s).", dayBefore.In(sofiaLoc()).Format("02.01.2006"))
}

func timelineClassForTitle(title string) string {
	switch strings.ToLower(title) {
	case "approved":
		return "tl6-done"
	case "deposit paid", "done", "upcoming", "cleaning booked", "cleaning done":
		return "tl6-paid"
	case "received", "declined", "awaiting approval":
		return "tl6-approval"
	default:
		return "tl6-paid"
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
		if _, _, label := stateUILabel(last); label != "" && label != last {
			return label
		}
		switch last {
		case "approved":
			return "Approved"
		case "declined":
			return "Declined"
		case "completed":
			return "Done"
		}
	}
	_, _, label := stateUILabel(stored)
	return label
}

func dedupeTimeline(items []timelineItem) []timelineItem {
	seen := map[string]bool{}
	var out []timelineItem
	for _, it := range items {
		key := it.Title + "|" + it.MetaDate + "|" + it.Actor
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, it)
	}
	return out
}