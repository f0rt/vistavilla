package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

func (a *adminRuntime) registerStateAPI(e *echo.Echo, gate, noindex echo.MiddlewareFunc) {
	e.POST("/api/admin/reservations/:id/state", a.handleAPISetState, gate, noindex)
}

func (a *adminRuntime) checkAPIToken(c echo.Context) (bool, error) {
	want := []byte(a.admin.APIToken)
	h := c.Request().Header.Get("Authorization")
	if !strings.HasPrefix(h, "Bearer ") {
		_ = c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return false, nil
	}
	got := []byte(strings.TrimSpace(strings.TrimPrefix(h, "Bearer ")))
	if len(got) != len(want) || subtle.ConstantTimeCompare(got, want) != 1 {
		_ = c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return false, nil
	}
	return true, nil
}

type apiStateBody struct {
	State          string `json:"state"`
	Note           string `json:"note"`
	OverrideBuffer bool   `json:"override_buffer"`
}

func (a *adminRuntime) handleAPISetState(c echo.Context) error {
	if a.admin.APIToken == "" {
		return serveNotFound(c)
	}
	if ok, err := a.checkAPIToken(c); err != nil {
		return err
	} else if !ok {
		return nil
	}
	id := c.Param("id")
	if !enqIDRe.MatchString(id) {
		return serveNotFound(c)
	}
	var body apiStateBody
	if err := json.NewDecoder(c.Request().Body).Decode(&body); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid json"})
	}
	to := strings.TrimSpace(strings.ToLower(body.State))
	note := strings.TrimSpace(body.Note)
	now := a.nowTime()

	if isAPIEventState(to) {
		return a.handleAPIEvent(c, id, to, note, now)
	}

	to = normalizeStoredStatus(to)
	if !validLifecycleState(to) {
		if to == "cleaning_notified" || to == "cleaned" {
			return c.JSON(http.StatusBadRequest, map[string]string{"error": "unknown state"})
		}
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "unknown state"})
	}

	var effBefore string
	var overlapMsg string
	var overlapConflict *approveConflict
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		effBefore = effectiveState(*r, now)
		if !apiCanTransition(*r, now, to) {
			return errBadTransition
		}
		if to == "approved" {
			if r.Checkin == "" || r.Checkout == "" {
				return errMissingDates
			}
			conflict, msg := detectApproveConflict(doc, r.ID, r.Checkin, r.Checkout, now, true)
			if conflict != nil {
				if body.OverrideBuffer {
					// token/API path never honors override
				}
				overlapMsg = msg
				overlapConflict = conflict
				return errOverlapBlock
			}
		}
		fromStored := normalizeStoredStatus(r.Status)
		r.Status = to
		if to == "received" {
			r.Reopened = true
			r.Decision = nil
			r.Pending = nil
			clearAllDrafts(r)
			r.DepositPaid = false
			r.DepositPaidAt = time.Time{}
			r.CleaningBookedAt = time.Time{}
			r.CleaningDoneAt = time.Time{}
		} else {
			r.Reopened = false
		}
		detail := note
		if detail == "" {
			detail = fromStored + " → " + to
		}
		r.History = append(r.History, historyEntry{
			At: now, Action: "api_state_set", Actor: "api", Detail: detail,
		})
		r.Version++
		return nil
	})
	if errors.Is(err, errBadTransition) {
		r, _ := a.store.get(id)
		return c.JSON(http.StatusConflict, apiConflictJSON(effBefore, r, now))
	}
	if errors.Is(err, errMissingDates) {
		return c.JSON(http.StatusConflict, map[string]string{"error": "dates missing"})
	}
	if errors.Is(err, errOverlapBlock) {
		return c.JSON(http.StatusConflict, approveConflictJSON(overlapMsg, overlapConflict))
	}
	if err != nil {
		return serveNotFound(c)
	}
	r, ok := a.store.get(id)
	if !ok {
		return serveNotFound(c)
	}
	return c.JSON(http.StatusOK, r)
}

func (a *adminRuntime) handleAPIEvent(c echo.Context, id, event, note string, now time.Time) error {
	var effBefore string
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		effBefore = effectiveState(*r, now)
		if !apiCanTransition(*r, now, event) {
			return errBadTransition
		}
		detail := strings.TrimSpace(note)
		switch event {
		case "deposit_paid":
			r.DepositPaid = true
			r.DepositPaidAt = now
			if detail == "" {
				detail = "Deposit recorded."
			}
			r.History = append(r.History, historyEntry{At: now, Action: "deposit_paid", Actor: "api", Detail: detail})
		case "cleaning_booked":
			r.CleaningBookedAt = now
			if detail == "" {
				detail = "Cleaning booked."
			}
			r.History = append(r.History, historyEntry{At: now, Action: "cleaning_booked", Actor: "api", Detail: detail})
		case "cleaning_done":
			r.CleaningDoneAt = now
			if detail == "" {
				detail = "Cleaning marked done."
			}
			r.History = append(r.History, historyEntry{At: now, Action: "cleaning_done", Actor: "api", Detail: detail})
		}
		r.Version++
		return nil
	})
	if errors.Is(err, errBadTransition) {
		r, _ := a.store.get(id)
		return c.JSON(http.StatusConflict, apiConflictJSON(effBefore, r, now))
	}
	if err != nil {
		return serveNotFound(c)
	}
	r, ok := a.store.get(id)
	if !ok {
		return serveNotFound(c)
	}
	return c.JSON(http.StatusOK, r)
}

var errBadTransition = errors.New("bad transition")