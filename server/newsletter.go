package main

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

type newsletterInput struct {
	Email string `json:"email" form:"email"`
	Lang  string `json:"lang" form:"lang"`
}

func handleNewsletter(cfg serverConfig) echo.HandlerFunc {
	return func(c echo.Context) error {
		var in newsletterInput
		if err := c.Bind(&in); err != nil {
			return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid body"})
		}
		lang := strings.ToLower(strings.TrimSpace(in.Lang))
		if lang != "en" {
			lang = "bg"
		}
		email := strings.TrimSpace(in.Email)
		if !isValidEmail(email) {
			return c.JSON(http.StatusUnprocessableEntity, map[string]any{
				"errors": map[string]string{
					"email": msg(lang,
						"Моля, въведете валиден имейл адрес.",
						"Please enter a valid email address."),
				},
			})
		}
		rec := map[string]any{
			"received_at": time.Now().UTC(),
			"type":        "newsletter",
			"email":       email,
			"lang":        lang,
			"ip":          c.RealIP(),
		}
		line, _ := json.Marshal(rec)
		if err := appendRawLog(cfg.NewsletterLogPath, line); err != nil {
			return c.JSON(http.StatusServiceUnavailable, map[string]string{"error": "log failed"})
		}
		return c.JSON(http.StatusOK, map[string]bool{"ok": true})
	}
}

func appendRawLog(path string, line []byte) error {
	if dir := filepathDir(path); dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.Write(append(line, '\n'))
	return err
}