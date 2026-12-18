package main

import (
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

type stayRange struct {
	Start string `json:"start"`
	End   string `json:"end"`
}

type availabilityResponse struct {
	From    string      `json:"from"`
	To      string      `json:"to"`
	Ranges  []stayRange `json:"ranges"`
	Closed  []string    `json:"closed"`
}

func sofiaTodayISO() string {
	return sofiaDay(time.Now().UTC()).Format("2006-01-02")
}

func handleAvailabilityAPI(store *reservationStore) echo.HandlerFunc {
	return func(c echo.Context) error {
		now := time.Now().UTC()
		from := strings.TrimSpace(c.QueryParam("from"))
		to := strings.TrimSpace(c.QueryParam("to"))
		if from == "" {
			from = sofiaTodayISO()
		}
		if to == "" {
			wf, ok := parseIsoDate(from)
			if !ok {
				return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid range"})
			}
			to = wf.AddDate(0, 18, 0).Format("2006-01-02")
		}
		wf, ok1 := parseIsoDate(from)
		wt, ok2 := parseIsoDate(to)
		if !ok1 || !ok2 {
			return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid range"})
		}
		if wt.Before(wf) {
			return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid range"})
		}
		span := int(wt.Sub(wf).Hours()/24) + 1
		const maxSpan = 120
		if span > maxSpan {
			wt = wf.AddDate(0, 0, maxSpan-1)
			span = maxSpan
		}
		from = wf.Format("2006-01-02")
		to = wt.Format("2006-01-02")

		store.mu.Lock()
		doc := store.doc
		store.mu.Unlock()

		var ranges []stayRange
		for _, r := range doc.Reservations {
			if r.Checkin == "" || r.Checkout == "" {
				continue
			}
			if !reservationBlocksCalendar(r, now) {
				continue
			}
			if !expandedStayMeetsWindow(r.Checkin, r.Checkout, from, to) {
				continue
			}
			ranges = append(ranges, stayRange{Start: r.Checkin, End: r.Checkout})
		}
		sort.Slice(ranges, func(i, j int) bool {
			if ranges[i].Start != ranges[j].Start {
				return ranges[i].Start < ranges[j].Start
			}
			return ranges[i].End < ranges[j].End
		})
		closed := closedDatesInWindow(doc.ClosedRanges, from, to)
		if ranges == nil {
			ranges = []stayRange{}
		}
		if closed == nil {
			closed = []string{}
		}
		c.Response().Header().Set("Cache-Control", "public, max-age=30")
		return c.JSON(http.StatusOK, availabilityResponse{
			From: from, To: to, Ranges: ranges, Closed: closed,
		})
	}
}