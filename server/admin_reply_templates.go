package main

import (
	"bytes"
	"fmt"
	"strings"
	"text/template"
	"time"
)

const (
	enApproveTmpl = `Hello {{.Name}},

Your stay at Vista Villa is confirmed.
Dates: {{.Checkin}} – {{.Checkout}} ({{.Nights}} nights).
Quoted total: €{{.Total}}.
`
	enDenyTmpl = `Hello {{.Name}},

We cannot confirm {{.Checkin}} – {{.Checkout}} ({{.Nights}} nights).
Quoted total: €{{.Total}}.
`
	bgApproveTmpl = `Здравейте, {{.Name}},

Престоят ви във Vista Villa е потвърден.
Дати: {{.Checkin}} – {{.Checkout}} ({{.Nights}} нощувки).
Оферирана сума: €{{.Total}}.
`
	bgDenyTmpl = `Здравейте, {{.Name}},

Не можем да потвърдим {{.Checkin}} – {{.Checkout}} ({{.Nights}} нощувки).
Оферирана сума: €{{.Total}}.
`
)

type replyTmplData struct {
	Name     string
	Checkin  string
	Checkout string
	Nights   int
	Total    string
}

var replyTemplates = map[string]map[string]string{
	"en": {"approve": enApproveTmpl, "deny": enDenyTmpl},
	"bg": {"approve": bgApproveTmpl, "deny": bgDenyTmpl},
}

func renderReplyTemplate(lang, action string, r reservation) (string, error) {
	if lang != "en" {
		lang = "bg"
	}
	if action != "deny" {
		action = "approve"
	}
	raw, ok := replyTemplates[lang][action]
	if !ok {
		return "", fmt.Errorf("missing template %s/%s", lang, action)
	}
	tmpl, err := template.New("reply").Parse(raw)
	if err != nil {
		return "", err
	}
	data := replyTmplData{
		Name:     r.Name,
		Checkin:  formatDisplayDate(r.Checkin),
		Checkout: formatDisplayDate(r.Checkout),
		Nights:   r.Nights,
		Total:    r.TotalEurText,
	}
	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, data); err != nil {
		return "", err
	}
	return buf.String(), nil
}

func formatDisplayDate(iso string) string {
	if iso == "" {
		return ""
	}
	t, ok := parseIsoDate(iso)
	if !ok {
		return iso
	}
	return t.Format("02.01.2006")
}

func formatListDate(iso string) string {
	if iso == "" {
		return ""
	}
	t, ok := parseIsoDate(iso)
	if !ok {
		return iso
	}
	loc, _ := time.LoadLocation("Europe/Sofia")
	t = t.In(loc)
	weekdays := map[time.Weekday]string{
		time.Monday: "Mon", time.Tuesday: "Tue", time.Wednesday: "Wed",
		time.Thursday: "Thu", time.Friday: "Fri", time.Saturday: "Sat", time.Sunday: "Sun",
	}
	return weekdays[t.Weekday()] + " " + t.Format("02.01.2006")
}

func formatAge(d time.Duration) string {
	if d < time.Minute {
		return "just now"
	}
	if d < 24*time.Hour {
		h := int(d.Hours())
		if h < 1 {
			h = 1
		}
		return fmt.Sprintf("%d h", h)
	}
	days := int(d.Hours() / 24)
	if days < 1 {
		days = 1
	}
	return fmt.Sprintf("%d d", days)
}

func euroDisplay(token string) string {
	token = strings.TrimSpace(token)
	if token == "" {
		return "€0"
	}
	if strings.Contains(token, ",") {
		return "€" + token
	}
	intPart, frac := token, ""
	if i := strings.Index(token, "."); i >= 0 {
		intPart, frac = token[:i], token[i:]
	}
	intPart = strings.TrimLeft(intPart, "0")
	if intPart == "" {
		intPart = "0"
	}
	var b strings.Builder
	n := len(intPart)
	for i, ch := range intPart {
		if i > 0 && (n-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(ch)
	}
	if frac == ".00" {
		return "€" + b.String()
	}
	if frac != "" {
		return "€" + b.String() + frac
	}
	return "€" + b.String()
}