package main

import (
	"fmt"
	"html/template"
	"strings"
	"time"
)

// Admin UI copy is English-only; guest reply templates follow r.Lang.

func statusBadge(status string) string {
	switch status {
	case "received", "new":
		return "Received"
	case "approved":
		return "Approved"
	case "declined", "denied":
		return "Declined"
	default:
		return status
	}
}

func deliveryNeedsAttention(r reservation) bool {
	if r.Decision == nil {
		return false
	}
	return r.Decision.Delivery == "not_sent" && r.Decision.Unresolved
}

func nightsLabel(n int) string {
	if n == 1 {
		return "1 night"
	}
	return fmt.Sprintf("%d nights", n)
}

func telHref(contact string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' || r == '+' {
			return r
		}
		return -1
	}, contact)
}

func guestsLabel(adults, children int) string {
	a := "adults"
	if adults == 1 {
		a = "adult"
	}
	c := fmt.Sprintf("%d children", children)
	if children == 1 {
		c = "1 child"
	} else if children == 0 {
		c = "no children"
	}
	return fmt.Sprintf("%d %s, %s", adults, a, c)
}

func overlapApprovedWarning(a *adminRuntime, r reservation) (line string, hasOverlap bool, allowOverride bool, conflict *approveConflict) {
	if normalizeStoredStatus(r.Status) != "received" || r.Checkin == "" || r.Checkout == "" {
		return "", false, false, nil
	}
	a.store.mu.Lock()
	c, msg := detectApproveConflict(&a.store.doc, r.ID, r.Checkin, r.Checkout, a.nowTime(), false)
	a.store.mu.Unlock()
	if c == nil {
		return "", false, false, nil
	}
	return msg, true, approveConflictAllowsOverride(c), c
}

func formatHistoryList(h []historyEntry) template.HTML {
	loc, _ := time.LoadLocation("Europe/Sofia")
	var b strings.Builder
	b.WriteString("<ul class=\"history-list\">")
	for _, e := range h {
		b.WriteString("<li>")
		b.WriteString(e.At.In(loc).Format("02.01.2006 15:04"))
		b.WriteString(" — ")
		b.WriteString(historySentence(e))
		b.WriteString("</li>")
	}
	b.WriteString("</ul>")
	return template.HTML(b.String())
}

func historySentence(e historyEntry) string {
	switch e.Action {
	case "received":
		return "Enquiry received"
	case "draft_saved":
		return "Draft saved"
	case "confirm":
		return "Confirm started"
	case "undo":
		return "Undone before send"
	case "sent":
		return "Reply sent by email"
	case "not_sent":
		return "Reply not sent by email"
	case "phone_recorded":
		return "Reply recorded by phone"
	case "blocked_overlap":
		return "Approve blocked (overlap)"
	case "resent":
		return "Reply sent on retry"
	case "marked_phone":
		return "Marked as replied by phone"
	default:
		return e.Action
	}
}

func formatMismatchLine(r reservation) string {
	if !r.ClientTotalMismatch {
		return ""
	}
	server := euroDisplay(r.TotalEurText)
	if r.ClientTotalEurText == "" {
		return "Guest screen differed from the quoted total."
	}
	guest := euroDisplay(r.ClientTotalEurText)
	if guest == server {
		return "Guest screen differed from the quoted total."
	}
	return fmt.Sprintf("Guest screen showed %s; quoted %s.", guest, server)
}

func formatStillNotSentLine(r reservation) bool {
	return r.Decision != nil && r.Decision.Unresolved && r.Decision.Delivery == "not_sent" && !r.Decision.LastDeliveryAttemptAt.IsZero()
}

func formatStillNotSentText(r reservation) string {
	if !formatStillNotSentLine(r) {
		return ""
	}
	loc, _ := time.LoadLocation("Europe/Sofia")
	return fmt.Sprintf("Still not sent (last attempt %s).", r.Decision.LastDeliveryAttemptAt.In(loc).Format("15:04"))
}

func showStillNotSentPanelLine(r reservation) string {
	return formatStillNotSentText(r)
}

func confirmPrimaryLabel(action, channel string) string {
	if channel == "phone" {
		if action == "deny" {
			return "Deny — record reply by phone"
		}
		return "Approve — record reply by phone"
	}
	if action == "deny" {
		return "Deny and send this reply"
	}
	return "Approve and send this reply"
}

func confirmPhoneInsteadLabel(action string) string {
	if action == "deny" {
		return "Record deny by phone instead"
	}
	return "Reply by phone instead"
}

func parseConfirmFromForm(confirm, draftAction string) (action, channel string) {
	switch confirm {
	case "primary":
		action = "approve"
		if draftAction == "deny" {
			action = "deny"
		}
		return action, "email"
	case "phone_instead":
		action = "approve"
		if draftAction == "deny" {
			action = "deny"
		}
		return action, "phone"
	default:
		return parseConfirmButton(confirm)
	}
}