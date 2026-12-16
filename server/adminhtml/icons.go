package adminhtml

import (
	"fmt"
	"html/template"
)

// Lucide 1.92.0 paths (ISC). size 16 for status pills, 14 for small pills.
func LucideIcon(name string, size int) template.HTML {
	path := lucidePaths[name]
	if path == "" {
		return template.HTML("")
	}
	sw := 2
	if size <= 0 {
		size = 16
	}
	s := fmt.Sprintf(`<svg class="si" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="%d" height="%d" fill="none" stroke="currentColor" stroke-width="%d" stroke-linecap="round" stroke-linejoin="round">%s</svg>`, size, size, sw, path)
	return template.HTML(s)
}

func LucideIconClass(name, class string, size int) template.HTML {
	path := lucidePaths[name]
	if path == "" {
		return template.HTML("")
	}
	if size <= 0 {
		size = 16
	}
	s := fmt.Sprintf(`<svg class="%s" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="%d" height="%d" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">%s</svg>`, class, size, size, path)
	return template.HTML(s)
}

var lucidePaths = map[string]string{
	"alarm-clock": `<circle cx="12" cy="13" r="8" /><path d="M12 9v4l2 2" /><path d="M5 3 2 6" /><path d="m22 6-3-3" /><path d="M6.38 18.7 4 21" /><path d="M17.64 18.67 20 21" />`,
	"inbox":       `<polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11" />`,
	"house":       `<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" /><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />`,
	"circle-check": `<circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" />`,
	"wallet":      `<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />`,
	"badge-check": `<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76" /><path d="m16 9-5.5 5.5L8 12" />`,
	"spray-can":   `<path d="m12 19 8-3" /><path d="M14 6h-2" /><path d="M18 8.172V5a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v3.172" /><path d="m20 11-8 3" /><path d="M20 20a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-9a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3z" /><path d="M4 10h.01" /><path d="M4 2h.01" /><path d="M4 6h.01" /><path d="M8 4h.01" /><path d="M8 8h.01" />`,
	"calendar-check": `<path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /><path d="m9 16 2 2 4-4" />`,
	"calendar-days":  `<path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /><path d="M8 14h.01" /><path d="M12 14h.01" /><path d="M16 14h.01" /><path d="M8 18h.01" /><path d="M12 18h.01" /><path d="M16 18h.01" />`,
	"circle-x":    `<circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" />`,
	"ban":         `<circle cx="12" cy="12" r="10" /><path d="m4.9 4.9 14.2 14.2" />`,
	"user-x":      `<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="17" x2="22" y1="8" y2="13" /><line x1="22" x2="17" y1="8" y2="13" />`,
	"check":       `<path d="M20 6 9 17l-5-5" />`,
	"palm":        `<path d="M2 22h20" /><path d="M3.77 10.77 2 9l2-4.5 1.1.55c.55.28.9.84.9 1.45s.35 1.17.9 1.45L8 8.5l3-6 1.05.53a2 2 0 0 1 1.09 1.52l.72 5.4a2 2 0 0 0 1.09 1.52l4.4 2.2c.42.22.78.55 1.01.96l.6 1.03c.49.88-.06 1.98-1.06 2.1l-1.18.15c-.47.06-.95-.02-1.37-.24L4.29 11.15a2 2 0 0 1-.52-.38" />`,
}