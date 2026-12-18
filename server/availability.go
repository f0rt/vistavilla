package main

import (
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

type availabilityResponse struct {
	From            string   `json:"from"`
	To              string   `json:"to"`
	BlockedCheckin  []string `json:"blocked_checkin"`
	BlockedNight    []string `json:"blocked_night"`
}

func sofiaTodayISO() string {
	return sofiaDay(time.Now().UTC()).Format("2006-01-02")
}

func isoDatesHalfOpen(start, endExclusive string, set map[string]struct{}) {
	_ = isoDatesHalfOpenFn(start, endExclusive, func(iso string) {
		set[iso] = struct{}{}
	})
}

func isoDatesHalfOpenFn(start, endExclusive string, add func(string)) bool {
	cur, ok1 := parseIsoDate(start)
	end, ok2 := parseIsoDate(endExclusive)
	if !ok1 || !ok2 {
		return false
	}
	for cur.Before(end) {
		add(cur.Format("2006-01-02"))
		cur = cur.AddDate(0, 0, 1)
	}
	return true
}

func mapKeysSorted(set map[string]struct{}) []string {
	if len(set) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func buildPublicAvailability(doc *reservationsDoc, from, to string, now time.Time) (blockedCheckin, blockedNight []string) {
	checkSet := make(map[string]struct{})
	nightSet := make(map[string]struct{})

	for _, d := range closedDatesInWindow(doc.ClosedRanges, from, to) {
		checkSet[d] = struct{}{}
		nightSet[d] = struct{}{}
	}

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
		isoDatesHalfOpen(r.Checkin, r.Checkout, nightSet)
		ci, ok1 := parseIsoDate(r.Checkin)
		co, ok2 := parseIsoDate(r.Checkout)
		if ok1 && ok2 {
			expStart := ci.AddDate(0, 0, -2).Format("2006-01-02")
			expEnd := co.AddDate(0, 0, 2).Format("2006-01-02")
			isoDatesHalfOpen(expStart, expEnd, checkSet)
		}
	}

	return mapKeysSorted(checkSet), mapKeysSorted(nightSet)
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

		blockedCheckin, blockedNight := buildPublicAvailability(&doc, from, to, now)
		c.Response().Header().Set("Cache-Control", "public, max-age=30")
		return c.JSON(http.StatusOK, availabilityResponse{
			From:           from,
			To:             to,
			BlockedCheckin: blockedCheckin,
			BlockedNight:   blockedNight,
		})
	}
}