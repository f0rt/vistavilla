package main

import (
	"fmt"
	"html"
	"html/template"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

const publicSiteOrigin = "https://vistavilla.estate"

type statsDelta struct {
	Text       string
	HasEarlier bool
}

type statsNamedCount struct {
	Name  string
	Count int
	Delta statsDelta
}

type statsDayPoint struct {
	Date  string
	Label string
	Value int
}

type statsView struct {
	Days                int
	Empty               bool
	HasEarlier          bool
	Since               string
	SincePretty         string
	PeriodLabel         string
	ChartFirst          string
	ChartLast           string
	VisitMost           string
	ViewMost            string
	Visits              int
	Views               int
	Dates               int
	Enquiry             int
	Phone               int
	DevicePhone         int
	DeviceComputer      int
	VisitsDelta         statsDelta
	ViewsDelta          statsDelta
	DatesDelta          statsDelta
	EnquiryDelta        statsDelta
	PhoneDelta          statsDelta
	DevicePhoneDelta    statsDelta
	DeviceComputerDelta statsDelta
	RateText            string
	RateRaw             string
	Pages               []statsNamedCount
	Sources             []statsNamedCount
	VisitBars           []statsDayPoint
	ViewBars            []statsDayPoint
	VisitChart          template.HTML
	ViewChart           template.HTML
	NostatsOn           string
	NostatsOff          string
}

func (a *adminRuntime) handlePanelStatistics(c echo.Context) error {
	days := 30
	switch strings.TrimSpace(c.QueryParam("days")) {
	case "7":
		days = 7
	case "90":
		days = 90
	}
	var snap statsDoc
	if a.stats != nil {
		snap = a.stats.snapshot()
	} else {
		snap = statsDoc{Days: map[string]*statsDay{}}
	}
	view := buildStatsView(snap, nowSofia(), days)
	uname, uemail, uinit := a.panelUser(c)
	sess := adminSession(c)
	return a.render(c, "statistics.html", map[string]any{
		"CSRF": sess.CSRF, "UserName": uname, "UserEmail": uemail, "UserInitial": uinit,
		"Tab": "statistics", "S": view,
	})
}

func buildStatsView(doc statsDoc, now time.Time, periodDays int) statsView {
	if periodDays != 7 && periodDays != 90 {
		periodDays = 30
	}
	today := sofiaDay(now)
	curStart := today.AddDate(0, 0, -(periodDays - 1))
	prevEnd := curStart.AddDate(0, 0, -1)
	prevStart := prevEnd.AddDate(0, 0, -(periodDays - 1))

	since, sinceOK := parseISODay(doc.Since)
	hasEarlier := sinceOK && !since.After(prevStart)
	empty := doc.Since == "" && len(doc.Days) == 0

	cur := sumStatsRange(doc, curStart, today)
	prev := sumStatsRange(doc, prevStart, prevEnd)

	v := statsView{
		Days:           periodDays,
		Empty:          empty,
		HasEarlier:     hasEarlier,
		Since:          doc.Since,
		PeriodLabel:    fmt.Sprintf("%s – %s", prettyDay(curStart), prettyDay(today)),
		Visits:         cur.Visits,
		Views:          cur.Views,
		Dates:          cur.Dates,
		Enquiry:        cur.Enquiry,
		Phone:          cur.Phone,
		DevicePhone:    cur.DevicePhone,
		DeviceComputer: cur.DeviceComputer,
		NostatsOn:      publicSiteOrigin + "/?nostats=1",
		NostatsOff:     publicSiteOrigin + "/?nostats=0",
	}
	if sinceOK {
		v.SincePretty = prettyDay(since)
	}
	v.VisitsDelta = makeDelta(cur.Visits, prev.Visits, hasEarlier)
	v.ViewsDelta = makeDelta(cur.Views, prev.Views, hasEarlier)
	v.DatesDelta = makeDelta(cur.Dates, prev.Dates, hasEarlier)
	v.EnquiryDelta = makeDelta(cur.Enquiry, prev.Enquiry, hasEarlier)
	v.PhoneDelta = makeDelta(cur.Phone, prev.Phone, hasEarlier)
	v.DevicePhoneDelta = makeDelta(cur.DevicePhone, prev.DevicePhone, hasEarlier)
	v.DeviceComputerDelta = makeDelta(cur.DeviceComputer, prev.DeviceComputer, hasEarlier)

	if cur.Visits == 0 {
		v.RateText = "—"
		v.RateRaw = "no visits in this period"
	} else {
		rate := 100 * float64(cur.Enquiry) / float64(cur.Visits)
		if rate == float64(int(rate)) {
			v.RateText = fmt.Sprintf("%d", int(rate))
		} else {
			v.RateText = strconv.FormatFloat(rate, 'f', 1, 64)
		}
		v.RateRaw = fmt.Sprintf("%d of %d visits", cur.Enquiry, cur.Visits)
	}

	v.Pages = pageViewRows(cur.Pages, prev.Pages, hasEarlier)
	v.Sources = rankedCounts(cur.Sources, prev.Sources, hasEarlier)
	v.VisitBars = dailySeries(doc, curStart, today, func(d *statsDay) int {
		if d == nil {
			return 0
		}
		return d.Visits
	})
	v.ViewBars = dailySeries(doc, curStart, today, func(d *statsDay) int {
		if d == nil {
			return 0
		}
		return d.Views
	})
	v.VisitChart = barChartSVG(v.VisitBars, "Visits per day")
	v.ViewChart = barChartSVG(v.ViewBars, "Page views per day")
	if n := len(v.VisitBars); n > 0 {
		v.ChartFirst = v.VisitBars[0].Label
		v.ChartLast = v.VisitBars[n-1].Label
	}
	v.VisitMost = seriesMost(v.VisitBars)
	v.ViewMost = seriesMost(v.ViewBars)
	return v
}

func sumStatsRange(doc statsDoc, from, to time.Time) statsDay {
	out := statsDay{Pages: map[string]int{}, Sources: map[string]int{}}
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		key := d.Format("2006-01-02")
		day := doc.Days[key]
		if day == nil {
			continue
		}
		out.Visits += day.Visits
		out.Views += day.Views
		out.Dates += day.Dates
		out.Phone += day.Phone
		out.Enquiry += day.Enquiry
		out.DevicePhone += day.DevicePhone
		out.DeviceComputer += day.DeviceComputer
		for k, n := range day.Pages {
			out.Pages[k] += n
		}
		for k, n := range day.Sources {
			out.Sources[k] += n
		}
	}
	return out
}

func makeDelta(curr, prev int, hasEarlier bool) statsDelta {
	if !hasEarlier {
		return statsDelta{HasEarlier: false}
	}
	d := curr - prev
	sign := ""
	if d > 0 {
		sign = "+"
	}
	if prev == 0 {
		return statsDelta{Text: fmt.Sprintf("%s%d", sign, d), HasEarlier: true}
	}
	pct := int(float64(d) / float64(prev) * 100)
	return statsDelta{Text: fmt.Sprintf("%s%d (%s%d%%)", sign, d, sign, pct), HasEarlier: true}
}

func pageViewRows(curr, prev map[string]int, hasEarlier bool) []statsNamedCount {
	pages := publicHTMLPages()
	out := make([]statsNamedCount, 0, len(pages))
	for _, p := range pages {
		lang := "Bulgarian"
		if p.Lang == "en" {
			lang = "English"
		}
		name := p.Name
		if name == "" {
			name = p.Path
		}
		n := curr[p.Path]
		out = append(out, statsNamedCount{
			Name:  fmt.Sprintf("%s (%s)", name, lang),
			Count: n,
			Delta: makeDelta(n, prev[p.Path], hasEarlier),
		})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Name < out[j].Name
	})
	return out
}

func rankedCounts(curr, prev map[string]int, hasEarlier bool) []statsNamedCount {
	var out []statsNamedCount
	for name, n := range curr {
		if n == 0 {
			continue
		}
		out = append(out, statsNamedCount{
			Name:  name,
			Count: n,
			Delta: makeDelta(n, prev[name], hasEarlier),
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Name < out[j].Name
	})
	return out
}

func dailySeries(doc statsDoc, from, to time.Time, pick func(*statsDay) int) []statsDayPoint {
	var out []statsDayPoint
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		key := d.Format("2006-01-02")
		out = append(out, statsDayPoint{
			Date:  key,
			Label: d.Format("2 Jan"),
			Value: pick(doc.Days[key]),
		})
	}
	return out
}

func barChartSVG(points []statsDayPoint, title string) template.HTML {
	if len(points) == 0 {
		return ""
	}
	max := 1
	for _, p := range points {
		if p.Value > max {
			max = p.Value
		}
	}
	const w, h, padTop, padBot = 640.0, 120.0, 8.0, 4.0
	innerH := h - padTop - padBot
	gap := 2.0
	barW := (w - gap*float64(len(points)+1)) / float64(len(points))
	if barW < 1 {
		barW = 1
	}
	var b strings.Builder
	b.WriteString(`<svg class="stat-chart" viewBox="0 0 640 120" role="img" focusable="false">`)
	b.WriteString(`<title>`)
	b.WriteString(html.EscapeString(title))
	b.WriteString(`</title>`)
	for i, p := range points {
		bh := 0.0
		if p.Value > 0 {
			bh = innerH * float64(p.Value) / float64(max)
		}
		x := gap + float64(i)*(barW+gap)
		y := padTop + innerH - bh
		if bh < 1 && p.Value == 0 {
			bh = 1
			y = padTop + innerH - 1
		}
		b.WriteString(`<rect x="`)
		fmt.Fprintf(&b, "%.2f", x)
		b.WriteString(`" y="`)
		fmt.Fprintf(&b, "%.2f", y)
		b.WriteString(`" width="`)
		fmt.Fprintf(&b, "%.2f", barW)
		b.WriteString(`" height="`)
		fmt.Fprintf(&b, "%.2f", bh)
		b.WriteString(`" rx="1"><title>`)
		b.WriteString(html.EscapeString(fmt.Sprintf("%s: %d", p.Label, p.Value)))
		b.WriteString(`</title></rect>`)
	}
	b.WriteString(`</svg>`)
	return template.HTML(b.String())
}

func prettyDay(t time.Time) string {
	return t.Format("2 Jan 2006")
}

func seriesMost(points []statsDayPoint) string {
	max := 0
	label := ""
	for _, p := range points {
		if p.Value > max {
			max = p.Value
			label = p.Label
		}
	}
	if max == 0 {
		return ""
	}
	return fmt.Sprintf("Most: %d on %s", max, label)
}
