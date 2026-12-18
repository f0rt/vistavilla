package main

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
)

type closedRangesResponse struct {
	Ranges   []closedRange `json:"ranges"`
	Warnings []string      `json:"warnings,omitempty"`
	Created  *closedRange  `json:"created,omitempty"`
}

type closedRangePostBody struct {
	From    string `json:"from"`
	To      string `json:"to"`
	Reason  string `json:"reason"`
	Note    string `json:"note"`
	Preview bool   `json:"preview"`
}

func (a *adminRuntime) registerClosedRangeAPI(e *echo.Echo, gate, noindex echo.MiddlewareFunc, sessOrRead echo.MiddlewareFunc) {
	write := a.requireWriteSessionCSRFOrAPIToken()
	e.GET("/api/admin/closed-ranges", a.handleAPIListClosedRanges, gate, noindex, sessOrRead)
	e.POST("/api/admin/closed-ranges", a.handleAPIPostClosedRange, gate, noindex, write)
	e.PATCH("/api/admin/closed-ranges/:id", a.handleAPIPatchClosedRange, gate, noindex, write)
	e.DELETE("/api/admin/closed-ranges/:id", a.handleAPIDeleteClosedRange, gate, noindex, write)
	e.DELETE("/api/admin/closed-ranges/:id/days/:date", a.handleAPIDeleteClosedDay, gate, noindex, write)
	e.GET("/api/admin/buffer-conflict-count", a.handleAPIBufferConflictCount, gate, noindex, sessOrRead)
}

func (a *adminRuntime) requireWriteSessionCSRFOrAPIToken() echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if tok, ok := bearerCredential(c.Request().Header.Get("Authorization")); ok &&
				a.admin.ReadToken != "" && bearerTokenOK(tok, a.admin.ReadToken) {
				return c.JSON(http.StatusForbidden, map[string]string{"error": "forbidden"})
			}
			if sess, ok := getSession(c, a.admin); ok {
				c.Set("adminSession", sess)
				if !csrfOK(c, sess) {
					return c.JSON(http.StatusForbidden, map[string]string{"error": "forbidden"})
				}
				return next(c)
			}
			if a.admin.APIToken == "" {
				return c.JSON(http.StatusUnauthorized, map[string]string{"error": "authentication required"})
			}
			tok, ok := bearerCredential(c.Request().Header.Get("Authorization"))
			if !ok || !bearerTokenOK(tok, a.admin.APIToken) {
				return c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			}
			return next(c)
		}
	}
}

func (a *adminRuntime) closedRangeActor(c echo.Context) string {
	if sess, ok := c.Get("adminSession").(sessionPayload); ok {
		email := strings.TrimSpace(sess.Email)
		if email != "" {
			return email
		}
		return "admin session"
	}
	return "api token"
}

func (a *adminRuntime) handleAPIListClosedRanges(c echo.Context) error {
	a.store.mu.Lock()
	ranges := append([]closedRange(nil), a.store.doc.ClosedRanges...)
	a.store.mu.Unlock()
	if ranges == nil {
		ranges = []closedRange{}
	}
	return c.JSON(http.StatusOK, closedRangesResponse{Ranges: ranges})
}

func (a *adminRuntime) handleAPIPostClosedRange(c echo.Context) error {
	var body closedRangePostBody
	if err := json.NewDecoder(c.Request().Body).Decode(&body); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid json"})
	}
	from, to, err := parseClosedRangeBody(body.From, body.To)
	if err != nil {
		return c.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid range"})
	}
	reason, ok := normalizeClosedRangeReason(body.Reason)
	if !ok {
		return c.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid reason"})
	}
	note := strings.TrimSpace(body.Note)
	now := a.nowTime()
	if body.Preview {
		a.store.mu.Lock()
		dupDoc := a.store.doc
		a.store.mu.Unlock()
		if closedRangeExactDuplicate(dupDoc.ClosedRanges, from, to, reason) {
			return c.JSON(http.StatusConflict, map[string]string{"error": "These dates are already closed with the same reason."})
		}
		warns := closedRangeWarnings(&dupDoc, from, to, now)
		return c.JSON(http.StatusOK, closedRangesResponse{Warnings: warns})
	}
	var resp closedRangesResponse
	err = a.store.mutate(func(doc *reservationsDoc) error {
		created, warns, err := addClosedRange(doc, from, to, reason, note, a.closedRangeActor(c), now)
		if err != nil {
			return err
		}
		resp.Ranges = append([]closedRange(nil), doc.ClosedRanges...)
		resp.Warnings = warns
		c := created
		resp.Created = &c
		return nil
	})
	if err == errClosedRangeDuplicate {
		return c.JSON(http.StatusConflict, map[string]string{"error": "These dates are already closed with the same reason."})
	}
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "save failed"})
	}
	if resp.Ranges == nil {
		resp.Ranges = []closedRange{}
	}
	return c.JSON(http.StatusCreated, resp)
}

func (a *adminRuntime) handleAPIPatchClosedRange(c echo.Context) error {
	id := c.Param("id")
	var body closedRangePostBody
	if err := json.NewDecoder(c.Request().Body).Decode(&body); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid json"})
	}
	from, to, err := parseClosedRangeBody(body.From, body.To)
	if err != nil {
		return c.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid range"})
	}
	reason, ok := normalizeClosedRangeReason(body.Reason)
	if !ok {
		return c.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid reason"})
	}
	note := strings.TrimSpace(body.Note)
	now := a.nowTime()
	var resp closedRangesResponse
	err = a.store.mutate(func(doc *reservationsDoc) error {
		_, warns, found := updateClosedRange(doc, id, from, to, reason, note, now)
		if !found {
			return errInvalidState
		}
		resp.Ranges = append([]closedRange(nil), doc.ClosedRanges...)
		resp.Warnings = warns
		return nil
	})
	if err == errInvalidState {
		return serveNotFound(c)
	}
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "save failed"})
	}
	if resp.Ranges == nil {
		resp.Ranges = []closedRange{}
	}
	return c.JSON(http.StatusOK, resp)
}

func (a *adminRuntime) handleAPIDeleteClosedRange(c echo.Context) error {
	id := c.Param("id")
	var ranges []closedRange
	err := a.store.mutate(func(doc *reservationsDoc) error {
		if !deleteClosedRange(doc, id) {
			return errInvalidState
		}
		ranges = append([]closedRange(nil), doc.ClosedRanges...)
		return nil
	})
	if err == errInvalidState {
		return serveNotFound(c)
	}
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "save failed"})
	}
	if ranges == nil {
		ranges = []closedRange{}
	}
	return c.JSON(http.StatusOK, closedRangesResponse{Ranges: ranges})
}

func (a *adminRuntime) handleAPIDeleteClosedDay(c echo.Context) error {
	id := c.Param("id")
	date := c.Param("date")
	if _, ok := parseIsoDate(date); !ok {
		return c.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid date"})
	}
	var ranges []closedRange
	err := a.store.mutate(func(doc *reservationsDoc) error {
		if !deleteDayFromClosedRange(doc, id, date) {
			return errInvalidState
		}
		ranges = append([]closedRange(nil), doc.ClosedRanges...)
		return nil
	})
	if err == errInvalidState {
		return serveNotFound(c)
	}
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "save failed"})
	}
	if ranges == nil {
		ranges = []closedRange{}
	}
	return c.JSON(http.StatusOK, closedRangesResponse{Ranges: ranges})
}

func (a *adminRuntime) handleAPIBufferConflictCount(c echo.Context) error {
	now := a.nowTime()
	a.store.mu.Lock()
	n := countBufferConflicts(&a.store.doc, now)
	a.store.mu.Unlock()
	return c.JSON(http.StatusOK, map[string]int{"count": n})
}