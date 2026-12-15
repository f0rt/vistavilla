package main

import (
	"context"
	"fmt"
	"net/http"

	"github.com/labstack/echo/v4"
)

func (a *adminRuntime) handleRetrySend(c echo.Context) error {
	sess := adminSession(c)
	if !csrfOK(c, sess) {
		return c.String(http.StatusForbidden, "Forbidden")
	}
	id := c.Param("id")
	ver := parseVer(c.FormValue("version"))
	var overlapMsg string
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		if r.Version != ver || r.Decision == nil || r.Decision.Delivery != "not_sent" || !r.Decision.Unresolved {
			return errVersionConflict
		}
		if r.Decision.ReplyChannel != "email" {
			return errVersionConflict
		}
		if r.Decision.Action == "approve" {
			other, err := approvedOverlapDoc(doc, r.ID, r.Checkin, r.Checkout)
			if err != nil {
				return err
			}
			if other != nil {
				dr := formatDisplayDate(other.Checkin) + "–" + formatDisplayDate(other.Checkout)
				overlapMsg = fmt.Sprintf("These dates overlap an approved stay (%s). Approve is blocked.", dr)
				return errOverlapBlock
			}
		}
		reply := r.Decision.ReplyText
		if !replyLooksLikeAction(r.Decision.Action, reply, *r) {
			return errTemplateMismatch
		}
		subj := guestMailSubject(r.Lang, r.Checkin, r.Checkout)
		sendErr := a.mailer.Send(context.Background(), r.Contact, subj, sanitizeReplyBody(reply))
		now := a.nowTime()
		if sendErr != nil {
			r.Decision.DeliveryDetail = sanitizeDeliveryDetail(sendErr, a.cfg.SMTPPass)
			r.Decision.Unresolved = true
			r.History = append(r.History, historyEntry{At: now, Action: "not_sent", Actor: sess.Email, Detail: r.Decision.DeliveryDetail})
		} else {
			r.Decision.Delivery = "sent"
			r.Decision.DeliveryDetail = "smtp ok"
			r.Decision.Unresolved = false
			r.History = append(r.History, historyEntry{At: now, Action: "resent", Actor: sess.Email})
		}
		r.Version++
		return nil
	})
	if err == errOverlapBlock {
		r, _ := a.store.get(id)
		return a.renderAdminMessage(c, http.StatusConflict, "Approve blocked", overlapMsg, r)
	}
	if err == errVersionConflict {
		return c.String(http.StatusConflict, conflictMsg)
	}
	if err != nil {
		return serveNotFound(c)
	}
	return c.Redirect(http.StatusFound, "/admin/reservations/"+id)
}

func (a *adminRuntime) handleMarkPhoneReplied(c echo.Context) error {
	sess := adminSession(c)
	if !csrfOK(c, sess) {
		return c.String(http.StatusForbidden, "Forbidden")
	}
	id := c.Param("id")
	ver := parseVer(c.FormValue("version"))
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		if r.Version != ver || r.Decision == nil || !r.Decision.Unresolved {
			return errVersionConflict
		}
		now := a.nowTime()
		r.Decision.Delivery = "not_applicable"
		r.Decision.DeliveryDetail = "reply by phone"
		r.Decision.ReplyChannel = "phone"
		r.Decision.Unresolved = false
		r.History = append(r.History, historyEntry{At: now, Action: "marked_phone", Actor: sess.Email})
		r.Version++
		return nil
	})
	if err != nil {
		return c.String(http.StatusConflict, conflictMsg)
	}
	return c.Redirect(http.StatusFound, "/admin/reservations/"+id)
}

var errTemplateMismatch = echo.NewHTTPError(http.StatusUnprocessableEntity, "template mismatch")