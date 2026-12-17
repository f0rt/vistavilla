package main

import (
	"net/http"

	"github.com/labstack/echo/v4"
)

func approveConflictJSON(msg string, c *approveConflict) map[string]any {
	out := map[string]any{"error": msg}
	if c != nil {
		out["conflict"] = c
	}
	return out
}

func (a *adminRuntime) renderApproveConflict(c echo.Context, msg string, conflict *approveConflict, r reservation) error {
	if wantsJSON(c) {
		return c.JSON(http.StatusConflict, approveConflictJSON(msg, conflict))
	}
	return a.renderAdminMessage(c, http.StatusConflict, "Approve blocked", msg, r)
}

func wantsJSON(c echo.Context) bool {
	accept := c.Request().Header.Get("Accept")
	if accept == "application/json" || accept == "*/*" {
		// legacy HTML confirm stays HTML unless Accept is json-only
	}
	if c.Request().Header.Get("Accept") == "application/json" {
		return true
	}
	ct := c.Request().Header.Get("Content-Type")
	return ct == "application/json"
}