package main

import (
	"context"
	"fmt"
	"time"
)

func (a *adminRuntime) nowTime() time.Time {
	if a.now != nil {
		return a.now()
	}
	return time.Now().UTC()
}

func (a *adminRuntime) processDueSends(now time.Time) {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	for i := range a.store.doc.Reservations {
		r := &a.store.doc.Reservations[i]
		if r.Pending == nil || now.Before(r.Pending.SendAfter) {
			continue
		}
		a.completePendingLocked(r, now)
	}
	_ = a.store.saveLocked()
}

func (a *adminRuntime) completePendingLocked(r *reservation, now time.Time) {
	p := r.Pending
	if p == nil {
		return
	}
	actor := p.ActorEmail
	action := p.Action
	reply := p.ReplyText
	channel := p.ReplyChannel

	if action == "approve" {
		if r.Checkin == "" || r.Checkout == "" {
			r.Pending = nil
			return
		}
		other, err := a.store.approvedOverlap(r.ID, r.Checkin, r.Checkout)
		if err != nil || other != nil {
			r.Pending = nil
			r.History = append(r.History, historyEntry{
				At: now, Action: "blocked_overlap", Actor: actor,
			})
			r.Version++
			return
		}
	}

	newStatus := "approved"
	if action == "deny" {
		newStatus = "denied"
	}
	r.Status = newStatus
	dec := decisionRecord{
		Action:       action,
		ActorEmail:   actor,
		At:           now,
		ReplyChannel: channel,
		ReplyText:    reply,
	}

	if channel == "phone" {
		dec.Delivery = "not_applicable"
		dec.DeliveryDetail = "reply by phone"
		r.History = append(r.History, historyEntry{At: now, Action: "phone_recorded", Actor: actor})
	} else {
		body := sanitizeReplyBody(reply)
		subj := guestMailSubject(r.Lang, r.Checkin, r.Checkout)
		if !replyLooksLikeAction(action, reply, *r) {
			dec.Delivery = "not_sent"
			dec.DeliveryDetail = "reply text does not match the chosen action"
			dec.Unresolved = true
			r.History = append(r.History, historyEntry{At: now, Action: "not_sent", Actor: actor, Detail: dec.DeliveryDetail})
		} else if err := a.mailer.Send(context.Background(), r.Contact, subj, body); err != nil {
			dec.Delivery = "not_sent"
			dec.DeliveryDetail = sanitizeDeliveryDetail(err, a.cfg.SMTPPass)
			dec.Unresolved = true
			r.History = append(r.History, historyEntry{At: now, Action: "not_sent", Actor: actor, Detail: dec.DeliveryDetail})
		} else {
			dec.Delivery = "sent"
			dec.DeliveryDetail = "smtp ok"
			r.History = append(r.History, historyEntry{At: now, Action: "sent", Actor: actor})
		}
	}
	r.Decision = &dec
	r.Pending = nil
	r.DraftReply = ""
	r.DraftAction = ""
	r.DraftStep = ""
	r.Version++
}

func pendingSecondsRemaining(now time.Time, p *pendingAction) int {
	if p == nil {
		return 0
	}
	d := p.SendAfter.Sub(now)
	if d <= 0 {
		return 0
	}
	return int(d.Seconds()) + 1
}

func resultLine(r reservation, lang string) string {
	if r.Pending != nil {
		n := pendingSecondsRemaining(time.Now().UTC(), r.Pending)
		if lang == "bg" {
			return fmt.Sprintf("Изпращане след %d с. Нищо не е изпратено.", n)
		}
		return fmt.Sprintf("Sending in %d s. Nothing has been sent.", n)
	}
	if r.Decision == nil {
		return ""
	}
	d := r.Decision
	loc, _ := time.LoadLocation("Europe/Sofia")
	if d.Delivery == "not_applicable" {
		if lang == "bg" {
			return "Отговор по телефон — имейл не е изпращан."
		}
		return "Reply by phone — nothing was emailed."
	}
	if d.Delivery == "sent" {
		t := d.At.In(loc).Format("15:04")
		if lang == "bg" {
			return fmt.Sprintf("Изпратено %s до %s", t, r.Contact)
		}
		return fmt.Sprintf("Sent %s to %s", t, r.Contact)
	}
	if d.Delivery == "not_sent" {
		if lang == "bg" {
			return "НЕ е изпратено: " + d.DeliveryDetail
		}
		return "NOT sent: " + d.DeliveryDetail
	}
	return ""
}

func overlapBlockedMessage(lang string, other reservation) string {
	_ = lang
	dr := formatDisplayDate(other.Checkin) + "–" + formatDisplayDate(other.Checkout)
	return fmt.Sprintf("These dates overlap an approved stay with %s (%s). Approve is blocked. Deny is still available.", other.Name, dr)
}