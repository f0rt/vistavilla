package main

import (
	"embed"
	"io/fs"
	"net/http"

	"github.com/labstack/echo/v4"
)

//go:embed adminhtml/*
var adminHTML embed.FS

func adminHTMLFS() fs.FS {
	sub, err := fs.Sub(adminHTML, "adminhtml")
	if err != nil {
		panic(err)
	}
	return sub
}

func handleAdminCSS(c echo.Context) error {
	data, err := adminHTML.ReadFile("adminhtml/admin.css")
	if err != nil {
		return serveNotFound(c)
	}
	c.Response().Header().Set("Cache-Control", "no-store")
	return c.Blob(http.StatusOK, "text/css", data)
}

func handlePanelCSS(c echo.Context) error {
	data, err := adminHTML.ReadFile("adminhtml/panel.css")
	if err != nil {
		return serveNotFound(c)
	}
	c.Response().Header().Set("Cache-Control", "no-store")
	return c.Blob(http.StatusOK, "text/css", data)
}

func handleCalendarJS(c echo.Context) error {
	data, err := adminHTML.ReadFile("adminhtml/calendar.js")
	if err != nil {
		return serveNotFound(c)
	}
	c.Response().Header().Set("Cache-Control", "no-store")
	return c.Blob(http.StatusOK, "application/javascript; charset=utf-8", data)
}