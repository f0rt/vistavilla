package main

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
)

const notFoundHTML = `<!DOCTYPE html>
<html lang="bg">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Страницата не е намерена — Vista Villa</title>
  <meta name="robots" content="noindex">
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; line-height: 1.5; color: #171e26; }
    a { color: #171e26; }
  </style>
</head>
<body>
  <h1>404 — Страницата не е намерена</h1>
  <p><a href="/">Обратно към Vista Villa</a></p>
</body>
</html>`

func serveNotFound(c echo.Context) error {
	if strings.HasPrefix(c.Request().URL.Path, "/api/") {
		return echo.NotFoundHandler(c)
	}
	return c.HTML(http.StatusNotFound, notFoundHTML)
}