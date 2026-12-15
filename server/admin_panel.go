package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"html/template"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

const panelPageSize = 12

type panelFlag struct {
	Class, Icon, Label string
}

type resListRow struct {
	ID, GuestName, FakeTag, DateRange, Nights, Total, Contact, ContactSub string
	StateClass, StateIcon, StateLabel                                     string
	Flags                                                                 []panelFlag
	UpdatedDate, UpdatedTime                                              string
}

func (a *adminRuntime) panelUser(c echo.Context) (name, email, initial string) {
	sess, ok := getSession(c, a.admin)
	if !ok {
		return "Admin", "admin@example.test", "A"
	}
	email = sess.Email
	name = strings.Split(email, "@")[0]
	if i := strings.IndexAny(name, ".+"); i > 0 {
		name = strings.Title(name[:i])
	}
	initial = strings.ToUpper(string([]rune(name)[0]))
	if isSampleEmail(email) {
		name += " (FAKE)"
	}
	return name, email, initial
}

func isSampleEmail(s string) bool {
	s = strings.ToLower(strings.TrimSpace(s))
	return strings.HasSuffix(s, "@example.test") || strings.HasSuffix(s, "@example.com")
}

func isSampleReservation(r reservation) bool {
	return isSampleEmail(r.Contact) || strings.Contains(r.Name, "FAKE")
}

func guestDisplayName(r reservation) (name, fake string) {
	name = strings.TrimSpace(r.Name)
	if isSampleReservation(r) {
		fake = "(FAKE)"
	}
	return name, fake
}

func reservationFlags(r reservation, now time.Time, store *reservationStore) []panelFlag {
	var fs []panelFlag
	if r.Reopened && normalizeStoredStatus(r.Status) == "received" {
		fs = append(fs, panelFlag{Class: "fl--reopened", Icon: "↺", Label: "Reopened"})
	}
	if r.ContactKind == "phone" {
		fs = append(fs, panelFlag{Icon: "☎", Label: "Phone guest"})
	}
	if r.GuestConfirmed {
		fs = append(fs, panelFlag{Icon: "✓", Label: "Confirmed by guest"})
	}
	if r.ClientTotalMismatch {
		fs = append(fs, panelFlag{Icon: "≠", Label: "Total differs"})
	}
	if replyNotSentFlag(r) {
		fs = append(fs, panelFlag{Icon: "!", Label: "Reply not sent"})
	} else if replySentFlag(r) {
		fs = append(fs, panelFlag{Icon: "➤", Label: "Reply sent"})
	}
	if normalizeStoredStatus(r.Status) == "received" && r.Checkin != "" {
		if store.hasOverlappingReceived(r.ID, r.Checkin, r.Checkout, now) {
			fs = append(fs, panelFlag{Icon: "⚠", Label: "Overlapping new"})
		}
	}
	return fs
}

func (s *reservationStore) hasOverlappingReceived(exceptID, checkin, checkout string, now time.Time) bool {
	for _, r := range s.doc.Reservations {
		if r.ID == exceptID || normalizeStoredStatus(r.Status) != "received" {
			continue
		}
		if r.Checkin == "" || r.Checkout == "" {
			continue
		}
		ov, err := staysOverlap(checkin, checkout, r.Checkin, r.Checkout)
		if err == nil && ov {
			return true
		}
	}
	return false
}

func (a *adminRuntime) allReservationsFiltered(c echo.Context) []reservation {
	now := a.nowTime()
	q := strings.TrimSpace(strings.ToLower(c.QueryParam("q")))
	stateF := strings.TrimSpace(c.QueryParam("state"))
	stage := strings.TrimSpace(strings.ToLower(c.QueryParam("stage")))
	var out []reservation
	for _, r := range a.store.all() {
		eff := effectiveState(r, now)
		if stateF != "" && stateF != "all" && normalizeStoredStatus(stateF) != eff {
			continue
		}
		if !stageMatches(eff, stage) {
			continue
		}
		if q != "" {
			hay := strings.ToLower(r.Name + " " + r.Contact)
			if !strings.Contains(hay, q) {
				continue
			}
		}
		out = append(out, r)
	}
	sortReservations(out, c.QueryParam("sort"), now)
	return out
}

func sortReservations(rs []reservation, sortBy string, now time.Time) {
	switch strings.TrimSpace(strings.ToLower(sortBy)) {
	case "updated_asc", "updated (oldest)":
		sort.Slice(rs, func(i, j int) bool {
			return reservationUpdatedAt(rs[i]).Before(reservationUpdatedAt(rs[j]))
		})
	case "arrival", "arrival date":
		sort.Slice(rs, func(i, j int) bool {
			return rs[i].Checkin < rs[j].Checkin
		})
	case "name", "guest name":
		sort.Slice(rs, func(i, j int) bool {
			return strings.ToLower(rs[i].Name) < strings.ToLower(rs[j].Name)
		})
	default:
		sort.Slice(rs, func(i, j int) bool {
			return reservationUpdatedAt(rs[i]).After(reservationUpdatedAt(rs[j]))
		})
	}
}

func stageCounts(rs []reservation, now time.Time) map[string]int {
	counts := map[string]int{"all": len(rs)}
	for _, r := range rs {
		eff := effectiveState(r, now)
		if stageMatches(eff, "active") {
			counts["active"]++
		}
		if stageMatches(eff, "upcoming") {
			counts["upcoming"]++
		}
		if stageMatches(eff, "inhouse") {
			counts["inhouse"]++
		}
		if stageMatches(eff, "turnover") {
			counts["turnover"]++
		}
		if stageMatches(eff, "past") {
			counts["past"]++
		}
		if stageMatches(eff, "closed") {
			counts["closed"]++
		}
	}
	return counts
}

func parsePanelPage(c echo.Context) int {
	p := parseVer(c.QueryParam("page"))
	if p < 1 {
		return 1
	}
	return p
}

func (a *adminRuntime) handlePanelReservations(c echo.Context) error {
	all := a.allReservationsFiltered(c)
	now := a.nowTime()
	page := parsePanelPage(c)
	total := len(all)
	start := (page - 1) * panelPageSize
	if start > total {
		start = 0
		page = 1
	}
	end := start + panelPageSize
	if end > total {
		end = total
	}
	pageRows := all[start:end]

	var rows []resListRow
	for _, r := range pageRows {
		gn, fake := guestDisplayName(r)
		dr := formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout)
		eff := effectiveState(r, now)
		cls, icon, label := stateUILabel(eff)
		ud, ut := adminTimeFormatLines(reservationUpdatedAt(r))
		sub := "Email"
		if r.ContactKind == "phone" {
			sub = "Phone"
		}
		rows = append(rows, resListRow{
			ID: r.ID, GuestName: gn, FakeTag: fake, DateRange: dr,
			Nights: fmt.Sprintf("%d", r.Nights), Total: euroDisplay(r.TotalEurText),
			Contact: r.Contact, ContactSub: sub,
			StateClass: cls, StateIcon: icon, StateLabel: label,
			Flags: reservationFlags(r, now, a.store),
			UpdatedDate: ud, UpdatedTime: ut,
		})
	}

	uname, uemail, uinit := a.panelUser(c)
	sc := stageCounts(a.store.all(), now)
	contactsN := len(buildContacts(a.store.all(), now))

	sess := adminSession(c)
	return a.render(c, "reservations.html", map[string]any{
		"CSRF": sess.CSRF, "UserName": uname, "UserEmail": uemail, "UserInitial": uinit,
		"Rows": rows, "Total": total, "Page": page, "PageSize": panelPageSize,
		"Start": start + 1, "End": end,
		"Pages": panelPages(page, total, panelPageSize),
		"Query": c.QueryParam("q"), "StateFilter": c.QueryParam("state"),
		"Stage": c.QueryParam("stage"), "Sort": c.QueryParam("sort"),
		"StageCounts": sc, "ResCount": len(a.store.all()), "ContactCount": contactsN,
		"Tab": "reservations",
	})
}

func panelPages(page, total, size int) []int {
	n := (total + size - 1) / size
	if n < 1 {
		n = 1
	}
	var pages []int
	for i := 1; i <= n; i++ {
		pages = append(pages, i)
	}
	return pages
}

func (a *adminRuntime) handlePanelReservation(c echo.Context) error {
	id := c.Param("id")
	r, err := a.loadReservation(id)
	if err != nil {
		return serveNotFound(c)
	}
	now := a.nowTime()
	eff := effectiveState(r, now)
	cls, icon, label := stateUILabel(eff)
	gn, fake := guestDisplayName(r)
	uname, uemail, uinit := a.panelUser(c)

	contactURL := ""
	if r.ContactKind == "email" {
		contactURL = "/admin/contacts/" + contactKey(r.Contact, "email")
	}

	sess := adminSession(c)
	return a.render(c, "reservation.html", map[string]any{
		"CSRF": sess.CSRF, "UserName": uname, "UserEmail": uemail, "UserInitial": uinit,
		"R": r, "GuestName": gn, "FakeTag": fake,
		"StateClass": cls, "StateIcon": icon, "StateLabel": label,
		"Flags": reservationFlags(r, now, a.store),
		"DateRange": formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout),
		"Total": euroDisplay(r.TotalEurText), "Guests": guestsLine(r),
		"Lang": langLabel(r.Lang), "Created": adminTimeFormat(r.ReceivedAt),
		"Updated": adminTimeFormat(reservationUpdatedAt(r)),
		"ContactURL": contactURL, "Timeline": buildReservationTimeline(r, now),
		"ResCount": len(a.store.all()), "ContactCount": len(buildContacts(a.store.all(), now)),
		"Tab": "reservations",
	})
}

func guestsLine(r reservation) string {
	if r.Children > 0 {
		return fmt.Sprintf("%d adults, %d children", r.Adults, r.Children)
	}
	return fmt.Sprintf("%d adults, no children", r.Adults)
}

func langLabel(l string) string {
	if l == "bg" {
		return "Bulgarian"
	}
	return "English"
}

type contactRow struct {
	Key, Name, FakeTag, Contact, KindLabel, ChannelIcon string
	ResCount                                            int
	LastStay                                            string
	StateClass, StateIcon, StateLabel                   string
}

type contactResRow struct {
	ID, DateRange, Nights, Total, ReceivedWhen string
	StateClass, StateIcon, StateLabel          string
}

func contactKey(contact, kind string) string {
	raw := strings.ToLower(strings.TrimSpace(kind)) + ":" + strings.TrimSpace(contact)
	h := sha256.Sum256([]byte(raw))
	return base64.RawURLEncoding.EncodeToString(h[:12])
}

func channelMeta(kind string) (label, icon string) {
	if kind == "phone" {
		return "Phone", "☎"
	}
	return "Email", "✉"
}

func enquiryDate(t time.Time) string {
	loc, _ := time.LoadLocation("Europe/Sofia")
	return t.In(loc).Format("02.01.2006")
}

func stayDateRange(r reservation) string {
	if r.Checkin == "" || r.Checkout == "" {
		return enquiryDate(r.ReceivedAt)
	}
	return formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout)
}

func buildContacts(rs []reservation, now time.Time) []contactRow {
	type agg struct {
		name, contact, kind string
		count               int
		latest              reservation
		first, last         time.Time
	}
	m := map[string]*agg{}
	for _, r := range rs {
		k := contactKey(r.Contact, r.ContactKind)
		a := m[k]
		if a == nil {
			a = &agg{name: r.Name, contact: r.Contact, kind: r.ContactKind, first: r.ReceivedAt, last: r.ReceivedAt}
			m[k] = a
		}
		a.count++
		if r.ReceivedAt.Before(a.first) {
			a.first = r.ReceivedAt
		}
		if r.ReceivedAt.After(a.last) {
			a.last = r.ReceivedAt
		}
		if laterStay(r, a.latest) {
			a.latest = r
			a.name = r.Name
		}
	}
	var out []contactRow
	for k, a := range m {
		gn, fake := guestDisplayName(a.latest)
		kind, icon := channelMeta(a.kind)
		eff := effectiveState(a.latest, now)
		cls, stIcon, label := stateUILabel(eff)
		out = append(out, contactRow{
			Key: k, Name: gn, FakeTag: fake, Contact: a.contact, KindLabel: kind, ChannelIcon: icon,
			ResCount: a.count, LastStay: stayDateRange(a.latest),
			StateClass: cls, StateIcon: stIcon, StateLabel: label,
		})
	}
	return out
}

func laterStay(a, b reservation) bool {
	if b.Checkin == "" {
		return true
	}
	if a.Checkin == "" {
		return false
	}
	return a.Checkin > b.Checkin
}

func filterSortContacts(all []contactRow, q, channel, sortBy string) []contactRow {
	q = strings.TrimSpace(strings.ToLower(q))
	channel = strings.TrimSpace(strings.ToLower(channel))
	var out []contactRow
	for _, c := range all {
		if channel != "" && !strings.EqualFold(c.KindLabel, channel) {
			continue
		}
		if q != "" {
			hay := strings.ToLower(c.Name + " " + c.Contact)
			if !strings.Contains(hay, q) {
				continue
			}
		}
		out = append(out, c)
	}
	switch sortBy {
	case "name":
		sort.Slice(out, func(i, j int) bool {
			return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
		})
	case "reservations":
		sort.Slice(out, func(i, j int) bool {
			if out[i].ResCount == out[j].ResCount {
				return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
			}
			return out[i].ResCount > out[j].ResCount
		})
	default:
		sort.Slice(out, func(i, j int) bool {
			return out[i].LastStay > out[j].LastStay
		})
	}
	return out
}

func (a *adminRuntime) handlePanelContacts(c echo.Context) error {
	now := a.nowTime()
	all := filterSortContacts(buildContacts(a.store.all(), now), c.QueryParam("q"), c.QueryParam("channel"), c.QueryParam("sort"))
	page := parsePanelPage(c)
	total := len(all)
	start := (page - 1) * panelPageSize
	if start > total {
		start = 0
		page = 1
	}
	end := start + panelPageSize
	if end > total {
		end = total
	}
	rows := all[start:end]

	uname, uemail, uinit := a.panelUser(c)
	sess := adminSession(c)
	contactN := len(buildContacts(a.store.all(), now))
	return a.render(c, "contacts.html", map[string]any{
		"CSRF": sess.CSRF, "UserName": uname, "UserEmail": uemail, "UserInitial": uinit,
		"Rows": rows, "Total": total, "Page": page, "PageSize": panelPageSize,
		"Start": start + 1, "End": end, "Pages": panelPages(page, total, panelPageSize),
		"Query": c.QueryParam("q"), "Channel": c.QueryParam("channel"), "Sort": c.QueryParam("sort"),
		"ResCount": len(a.store.all()), "ContactCount": contactN,
		"Tab": "contacts",
	})
}

func (a *adminRuntime) handlePanelContact(c echo.Context) error {
	key := c.Param("key")
	var matches []reservation
	now := a.nowTime()
	for _, r := range a.store.all() {
		if contactKey(r.Contact, r.ContactKind) == key {
			matches = append(matches, r)
		}
	}
	if len(matches) == 0 {
		return serveNotFound(c)
	}
	sort.Slice(matches, func(i, j int) bool { return matches[i].Checkin > matches[j].Checkin })
	primary := matches[0]
	gn, fake := guestDisplayName(primary)
	uname, uemail, uinit := a.panelUser(c)

	first, last := primary.ReceivedAt, primary.ReceivedAt
	for _, r := range matches {
		if r.ReceivedAt.Before(first) {
			first = r.ReceivedAt
		}
		if r.ReceivedAt.After(last) {
			last = r.ReceivedAt
		}
	}

	var hist []contactResRow
	for _, r := range matches {
		eff := effectiveState(r, now)
		cls, icon, label := stateUILabel(eff)
		dr := stayDateRange(r)
		nights := fmt.Sprintf("%d", r.Nights)
		if r.Nights == 0 {
			nights = "—"
		}
		hist = append(hist, contactResRow{
			ID: r.ID, DateRange: dr, Nights: nights, Total: euroDisplay(r.TotalEurText),
			ReceivedWhen: adminTimeFormat(r.ReceivedAt),
			StateClass: cls, StateIcon: icon, StateLabel: label,
		})
	}

	kind, chIcon := channelMeta(primary.ContactKind)

	sess := adminSession(c)
	return a.render(c, "contact.html", map[string]any{
		"CSRF": sess.CSRF, "UserName": uname, "UserEmail": uemail, "UserInitial": uinit,
		"Name": gn, "FakeTag": fake, "Contact": primary.Contact, "Kind": kind, "ChannelIcon": chIcon,
		"Language": langLabel(primary.Lang), "GuestResCount": len(matches),
		"FirstEnquiry": enquiryDate(first), "LastEnquiry": enquiryDate(last),
		"Reservations": hist, "ResCount": len(a.store.all()), "ContactCount": len(buildContacts(a.store.all(), now)),
		"Tab": "contacts",
	})
}

func (a *adminRuntime) panelTemplateFuncs() template.FuncMap {
	base := template.FuncMap{
		"eq": func(a, b any) bool { return fmt.Sprint(a) == fmt.Sprint(b) },
		"ne": func(a, b string) bool { return a != b },
		"gt": func(a, b int) bool { return a > b },
		"lt": func(a, b int) bool { return a < b },
		"plus":  func(a, b int) int { return a + b },
		"minus": func(a, b int) int { return a - b },
		"index": func(m map[string]int, k string) int { return m[k] },
		"panelQS": func(page int, q, state, stage, sort string) string {
			v := fmt.Sprintf("?page=%d", page)
			if q != "" {
				v += "&q=" + url.QueryEscape(q)
			}
			if state != "" {
				v += "&state=" + url.QueryEscape(state)
			}
			if stage != "" {
				v += "&stage=" + url.QueryEscape(stage)
			}
			if sort != "" {
				v += "&sort=" + url.QueryEscape(sort)
			}
			return v
		},
		"contactsQS": func(page int, q, channel, sort string) string {
			v := fmt.Sprintf("?page=%d", page)
			if q != "" {
				v += "&q=" + url.QueryEscape(q)
			}
			if channel != "" {
				v += "&channel=" + url.QueryEscape(channel)
			}
			if sort != "" {
				v += "&sort=" + url.QueryEscape(sort)
			}
			return v
		},
	}
	return base
}

func actionsEnabledMiddleware(a *adminRuntime) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if !a.admin.ActionsEnabled {
				return serveNotFound(c)
			}
			return next(c)
		}
	}
}