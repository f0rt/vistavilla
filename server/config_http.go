package main

import (
	"net/http"

	"github.com/labstack/echo/v4"
)

func handleConfigAPI(rules bookingRulesConfig) echo.HandlerFunc {
	return func(c echo.Context) error {
		return c.JSON(http.StatusOK, rules.public())
	}
}