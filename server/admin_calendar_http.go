package main

import (
	"net/http"
	"strconv"
	"time"

	"github.com/labstack/echo/v4"
)

func (a *adminRuntime) registerCalendarRoutes(e *echo.Echo, gate, noindex echo.MiddlewareFunc, sess echo.MiddlewareFunc, sessOrRead echo.MiddlewareFunc) {
	e.GET("/admin/calendar", a.handlePanelCalendar, gate, noindex, sess)
	e.GET("/api/admin/calendar", a.handleAPIAdminCalendar, gate, noindex, sessOrRead)
}

func (a *adminRuntime) handlePanelCalendar(c echo.Context) error {
	now := a.nowTime()
	year, month := calendarQueryMonth(c, now)
	uname, uemail, uinit := a.panelUser(c)
	sess := adminSession(c)
	return a.render(c, "calendar.html", map[string]any{
		"CSRF": sess.CSRF, "UserName": uname, "UserEmail": uemail, "UserInitial": uinit,
		"Tab": "calendar", "Year": year, "Month": month,
	})
}

func calendarQueryMonth(c echo.Context, now time.Time) (year, month int) {
	year, _ = strconv.Atoi(c.QueryParam("year"))
	month, _ = strconv.Atoi(c.QueryParam("month"))
	if year < 2000 || month < 1 || month > 12 {
		t := sofiaDay(now)
		return t.Year(), int(t.Month())
	}
	return year, month
}

func (a *adminRuntime) handleAPIAdminCalendar(c echo.Context) error {
	now := a.nowTime()
	year, month := calendarQueryMonth(c, now)

	a.store.mu.Lock()
	doc := a.store.doc
	a.store.mu.Unlock()

	payload, err := buildAdminCalendar(&doc, year, month, now)
	if err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid month"})
	}
	return c.JSON(http.StatusOK, payload)
}