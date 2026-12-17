package main

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
)

var errClosedRangeDuplicate = errors.New("closed range duplicate")

type closedRange struct {
	ID        string    `json:"id"`
	From      string    `json:"from"`
	To        string    `json:"to"`
	Reason    string    `json:"reason,omitempty"`
	Note      string    `json:"note,omitempty"`
	ClosedBy  string    `json:"closed_by,omitempty"`
	ClosedAt  time.Time `json:"closed_at,omitempty"`
	UpdatedAt time.Time `json:"updated_at,omitempty"`
}

func flattenClosedDates(ranges []closedRange) []string {
	if len(ranges) == 0 {
		return []string{}
	}
	set := map[string]struct{}{}
	for _, cr := range ranges {
		for _, d := range expandInclusiveRange(cr.From, cr.To) {
			set[d] = struct{}{}
		}
	}
	out := make([]string, 0, len(set))
	for d := range set {
		out = append(out, d)
	}
	sort.Strings(out)
	return out
}

func expandInclusiveRange(from, to string) []string {
	f, ok1 := parseIsoDate(from)
	t, ok2 := parseIsoDate(to)
	if !ok1 || !ok2 || t.Before(f) {
		return nil
	}
	var days []string
	for cur := f; !cur.After(t); cur = cur.AddDate(0, 0, 1) {
		days = append(days, cur.Format("2006-01-02"))
	}
	return days
}

func normalizeClosedRanges(in []closedRange) []closedRange {
	if len(in) == 0 {
		return nil
	}
	out := make([]closedRange, 0, len(in))
	seenID := map[string]struct{}{}
	for _, cr := range in {
		from := strings.TrimSpace(cr.From)
		to := strings.TrimSpace(cr.To)
		if from == "" || to == "" {
			continue
		}
		f, ok1 := parseIsoDate(from)
		t, ok2 := parseIsoDate(to)
		if !ok1 || !ok2 || t.Before(f) {
			continue
		}
		id := strings.TrimSpace(cr.ID)
		if id == "" {
			id, _ = newClosedRangeID()
		}
		if _, dup := seenID[id]; dup {
			continue
		}
		seenID[id] = struct{}{}
		reason := strings.TrimSpace(strings.ToLower(cr.Reason))
		if reason == "" {
			reason = defaultClosedRangeReason
		}
		out = append(out, closedRange{
			ID:        id,
			From:      f.Format("2006-01-02"),
			To:        t.Format("2006-01-02"),
			Reason:    reason,
			Note:      strings.TrimSpace(cr.Note),
			ClosedBy:  cr.ClosedBy,
			ClosedAt:  cr.ClosedAt,
			UpdatedAt: cr.UpdatedAt,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].From != out[j].From {
			return out[i].From < out[j].From
		}
		return out[i].To < out[j].To
	})
	return out
}

func newClosedRangeID() (string, error) {
	h, err := randomHex(8)
	if err != nil {
		return "", err
	}
	return "cr_" + h, nil
}

func closedRangeWarnings(doc *reservationsDoc, from, to string, now time.Time) []string {
	days := expandInclusiveRange(from, to)
	if len(days) == 0 {
		return nil
	}
	daySet := map[string]struct{}{}
	for _, d := range days {
		daySet[d] = struct{}{}
	}
	var warns []string
	for _, r := range doc.Reservations {
		if r.Checkin == "" || r.Checkout == "" {
			continue
		}
		if !reservationBlocksCalendar(r, now) {
			continue
		}
		ci, _ := parseIsoDate(r.Checkin)
		co, _ := parseIsoDate(r.Checkout)
		expStart := ci.AddDate(0, 0, -2)
		expEnd := co.AddDate(0, 0, 2)
		for cur := expStart; cur.Before(expEnd); cur = cur.AddDate(0, 0, 1) {
			iso := cur.Format("2006-01-02")
			if _, hit := daySet[iso]; hit {
				line := fmt.Sprintf("Closed dates touch the stay or gap window %s–%s",
					formatDisplayDate(r.Checkin), formatDisplayDate(r.Checkout))
				warns = append(warns, line)
				break
			}
		}
	}
	return warns
}

func closedRangeExactDuplicate(ranges []closedRange, from, to, reason string) bool {
	reason = strings.TrimSpace(strings.ToLower(reason))
	if reason == "" {
		reason = defaultClosedRangeReason
	}
	for _, cr := range ranges {
		r := strings.TrimSpace(strings.ToLower(cr.Reason))
		if r == "" {
			r = defaultClosedRangeReason
		}
		if cr.From == from && cr.To == to && r == reason {
			return true
		}
	}
	return false
}

func addClosedRange(doc *reservationsDoc, from, to, reason, note, closedBy string, now time.Time) (closedRange, []string, error) {
	if closedRangeExactDuplicate(doc.ClosedRanges, from, to, reason) {
		return closedRange{}, nil, errClosedRangeDuplicate
	}
	id, err := newClosedRangeID()
	if err != nil {
		return closedRange{}, nil, err
	}
	cr := closedRange{
		ID: id, From: from, To: to, Reason: reason, Note: note,
		ClosedBy: closedBy, ClosedAt: now.UTC(),
	}
	doc.ClosedRanges = normalizeClosedRanges(append(doc.ClosedRanges, cr))
	warns := closedRangeWarnings(doc, from, to, now)
	for i := range doc.ClosedRanges {
		if doc.ClosedRanges[i].ID == id {
			return doc.ClosedRanges[i], warns, nil
		}
	}
	return cr, warns, nil
}

func deleteClosedRange(doc *reservationsDoc, id string) bool {
	changed := false
	out := make([]closedRange, 0, len(doc.ClosedRanges))
	for _, cr := range doc.ClosedRanges {
		if cr.ID == id {
			changed = true
			continue
		}
		out = append(out, cr)
	}
	if changed {
		doc.ClosedRanges = normalizeClosedRanges(out)
	}
	return changed
}

func deleteDayFromClosedRange(doc *reservationsDoc, id, date string) bool {
	idx := -1
	for i, cr := range doc.ClosedRanges {
		if cr.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return false
	}
	cr := doc.ClosedRanges[idx]
	days := expandInclusiveRange(cr.From, cr.To)
	if len(days) == 0 {
		return false
	}
	found := false
	for _, d := range days {
		if d == date {
			found = true
			break
		}
	}
	if !found {
		return false
	}
	out := append([]closedRange{}, doc.ClosedRanges[:idx]...)
	out = append(out, doc.ClosedRanges[idx+1:]...)
	if len(days) == 1 {
		doc.ClosedRanges = normalizeClosedRanges(out)
		return true
	}
	f, _ := parseIsoDate(cr.From)
	t, _ := parseIsoDate(cr.To)
	dt, _ := parseIsoDate(date)
	var pieces []closedRange
	if dt.After(f) {
		pieces = append(pieces, closedRange{
			ID: cr.ID, From: cr.From, To: dt.AddDate(0, 0, -1).Format("2006-01-02"),
			Reason: cr.Reason, Note: cr.Note, ClosedBy: cr.ClosedBy, ClosedAt: cr.ClosedAt, UpdatedAt: cr.UpdatedAt,
		})
	}
	if dt.Before(t) {
		newID, err := newClosedRangeID()
		if err != nil {
			return false
		}
		idUse := newID
		if dt.Equal(f) {
			idUse = cr.ID
		}
		pieces = append(pieces, closedRange{
			ID: idUse, From: dt.AddDate(0, 0, 1).Format("2006-01-02"), To: cr.To,
			Reason: cr.Reason, Note: cr.Note, ClosedBy: cr.ClosedBy, ClosedAt: cr.ClosedAt, UpdatedAt: cr.UpdatedAt,
		})
	}
	out = append(out, pieces...)
	doc.ClosedRanges = normalizeClosedRanges(out)
	return true
}

func closedDatesInWindow(ranges []closedRange, from, to string) []string {
	wf, ok1 := parseIsoDate(from)
	wt, ok2 := parseIsoDate(to)
	if !ok1 || !ok2 {
		return []string{}
	}
	set := map[string]struct{}{}
	for _, cr := range ranges {
		for _, d := range expandInclusiveRange(cr.From, cr.To) {
			dt, ok := parseIsoDate(d)
			if !ok {
				continue
			}
			if !dt.Before(wf) && !dt.After(wt) {
				set[d] = struct{}{}
			}
		}
	}
	out := make([]string, 0, len(set))
	for d := range set {
		out = append(out, d)
	}
	sort.Strings(out)
	return out
}

func parseClosedRangeBody(from, to string) (string, string, error) {
	from = strings.TrimSpace(from)
	to = strings.TrimSpace(to)
	if from == "" || to == "" {
		return "", "", fmt.Errorf("missing dates")
	}
	f, ok1 := parseIsoDate(from)
	t, ok2 := parseIsoDate(to)
	if !ok1 || !ok2 || t.Before(f) {
		return "", "", fmt.Errorf("invalid range")
	}
	return f.Format("2006-01-02"), t.Format("2006-01-02"), nil
}

func updateClosedRange(doc *reservationsDoc, id, from, to, reason, note string, now time.Time) (closedRange, []string, bool) {
	idx := -1
	for i, cr := range doc.ClosedRanges {
		if cr.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return closedRange{}, nil, false
	}
	old := doc.ClosedRanges[idx]
	updated := closedRange{
		ID:        id,
		From:      from,
		To:        to,
		Reason:    reason,
		Note:      note,
		ClosedBy:  old.ClosedBy,
		ClosedAt:  old.ClosedAt,
		UpdatedAt: now.UTC(),
	}
	doc.ClosedRanges[idx] = updated
	doc.ClosedRanges = normalizeClosedRanges(doc.ClosedRanges)
	warns := closedRangeWarnings(doc, from, to, now)
	for i := range doc.ClosedRanges {
		if doc.ClosedRanges[i].ID == id {
			return doc.ClosedRanges[i], warns, true
		}
	}
	return updated, warns, true
}