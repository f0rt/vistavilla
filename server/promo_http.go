package main

import (
	"net/http"
	"time"

	"github.com/labstack/echo/v4"
)

func handlePromoAPI(cfg bookingPromoConfig) echo.HandlerFunc {
	return func(c echo.Context) error {
		return c.JSON(http.StatusOK, cfg.publicAt(time.Now()))
	}
}