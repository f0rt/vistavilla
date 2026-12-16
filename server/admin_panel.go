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

	"github.com/f0rt/vistavilla/server/adminhtml"
)

const panelPageSize = 12

type panelFlag struct {
	Class, Icon, Label string
}

type waitItemRow struct {
	Label, Whom, WaitClass string
	Icon                   template.HTML
	IsPill                 bool
}

type resListRow struct {
	ID, GuestName, FakeTag, DateRange, CardDateRange, Nights, Total, Contact, ContactSub string
	GuestNameLong                                                                      bool
	ContactHTML                                                                        template.HTML
	StatusClass, StatusLabel                                             string
	StatusIcon                                                           template.HTML
	WaitItems, ExtraPills                                                []waitItemRow
	WarnARIA                                                             string
	UpdatedDate, UpdatedTime                                             string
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

func guestNameNeedsWrap(name string) bool {
	return len([]rune(strings.TrimSpace(name))) > 28
}

func contactDisplayHTML(contact, kind string) template.HTML {
	if kind == "phone" {
		return template.HTML(`<span class="contact__val contact__val--phone">` + template.HTMLEscapeString(contact) + `</span>`)
	}
	if !strings.Contains(contact, "@") {
		return template.HTML(template.HTMLEscapeString(contact))
	}
	at := strings.Index(contact, "@")
	local := template.HTMLEscapeString(contact[:at]) + "@"
	domain := template.HTMLEscapeString(contact[at+1:])
	return template.HTML(`<span class="contact__val contact__val--email">` + local + "<wbr>" + domain + `</span>`)
}

func guestDisplayName(r reservation) (name, fake string) {
	name = strings.TrimSpace(r.Name)
	if isSampleReservation(r) {
		fake = "(FAKE)"
	}
	return name, fake
}

func reservationWarnARIA(r reservation, now time.Time, store *reservationStore) string {
	var parts []string
	if normalizeStoredStatus(r.Status) == "received" && r.Checkin != "" {
		if store.hasOverlappingReceived(r.ID, r.Checkin, r.Checkout, now) {
			parts = append(parts, "Overlapping new: dates overlap another new enquiry")
		}
	}
	if r.ClientTotalMismatch {
		parts = append(parts, "Total differs: the guest saw a different total")
	}
	return strings.Join(parts, "; ")
}

func buildWaitRows(items []waitView) []waitItemRow {
	var out []waitItemRow
	for _, w := range items {
		if w.ShowAsPill {
			continue
		}
		icon := waitIconFor(w.Key)
		out = append(out, waitItemRow{Label: w.Label, Whom: w.Whom, WaitClass: w.WaitClass, Icon: icon})
	}
	return out
}

func buildExtraPills(items []waitView) []waitItemRow {
	var out []waitItemRow
	for _, w := range items {
		if !w.ShowAsPill {
			continue
		}
		out = append(out, waitItemRow{
			Label: w.Label, Whom: w.Whom, WaitClass: w.WaitClass, IsPill: true,
			Icon: adminhtml.LucideIconClass("alarm-clock", "si si--od", 14),
		})
	}
	return out
}

func waitIconFor(key string) template.HTML {
	switch key {
	case "approval":
		return adminhtml.LucideIconClass("inbox", "si si--wait", 14)
	case "deposit":
		return adminhtml.LucideIconClass("wallet", "si si--wait", 14)
	case "clean_book":
		return adminhtml.LucideIconClass("spray-can", "si si--wait", 14)
	case "clean_done":
		return adminhtml.LucideIconClass("calendar-check", "si si--wait", 14)
	default:
		return adminhtml.LucideIconClass("inbox", "si si--wait", 14)
	}
}

func listRowFromReservation(r reservation, now time.Time, store *reservationStore, todoCols bool) resListRow {
	gn, fake := guestDisplayName(r)
	dr := formatTableDateRange(r.Checkin, r.Checkout)
	sv := deriveStay(r, now)
	sub := "Email"
	if r.ContactKind == "phone" {
		sub = "Phone"
	}
	ud, ut := adminTimeFormatLines(reservationUpdatedAt(r))
	cardDR := formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout)
	return resListRow{
		ID: r.ID, GuestName: gn, GuestNameLong: guestNameNeedsWrap(gn), FakeTag: fake, DateRange: dr, CardDateRange: cardDR,
		Nights: fmt.Sprintf("%d", r.Nights), Total: euroDisplay(r.TotalEurText),
		Contact: r.Contact, ContactHTML: contactDisplayHTML(r.Contact, r.ContactKind), ContactSub: sub,
		StatusClass: sv.StatusClass, StatusLabel: sv.Label,
		StatusIcon:  adminhtml.LucideIcon(sv.Icon, 16),
		WaitItems:   buildWaitRows(sv.Waiting),
		ExtraPills:  buildExtraPills(sv.Waiting),
		WarnARIA:    reservationWarnARIA(r, now, store),
		UpdatedDate: ud, UpdatedTime: ut,
	}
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
	if stage == "" || stage == "todo" {
		stage = "todo"
	}
	var out []reservation
	for _, r := range a.store.all() {
		if !stateFilterMatches(r, now, stateF) {
			continue
		}
		if !stageMatchesV7(r, now, stage) {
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
	if stage == "todo" || stage == "overdue" {
		sortTodoOverdue(out, c.QueryParam("sort"), now)
	} else {
		sortReservations(out, c.QueryParam("sort"), now)
	}
	return out
}

func sortTodoOverdue(rs []reservation, sortBy string, now time.Time) {
	sort.Slice(rs, func(i, j int) bool {
		oi, di, hi := sortKeyTodoOverdue(rs[i], now)
		oj, dj, hj := sortKeyTodoOverdue(rs[j], now)
		if oi != oj {
			return oi && !oj
		}
		if oi && oj && hi && hj && !di.Equal(dj) {
			return di.Before(dj)
		}
		return reservationSortLess(rs[i], rs[j], sortBy)
	})
}

func reservationSortLess(a, b reservation, sortBy string) bool {
	switch strings.TrimSpace(strings.ToLower(sortBy)) {
	case "updated_asc", "updated (oldest)":
		return reservationUpdatedAt(a).Before(reservationUpdatedAt(b))
	case "arrival", "arrival date":
		return a.Checkin < b.Checkin
	case "name", "guest name":
		return strings.ToLower(a.Name) < strings.ToLower(b.Name)
	default:
		return reservationUpdatedAt(a).After(reservationUpdatedAt(b))
	}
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
		sv := deriveStay(r, now)
		if sv.InTodo {
			counts["todo"]++
		}
		if sv.InOverdue {
			counts["overdue"]++
		}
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

	stage := strings.TrimSpace(strings.ToLower(c.QueryParam("stage")))
	if stage == "" || stage == "todo" {
		stage = "todo"
	}
	todoCols := stage == "todo"
	resViewClass := "all-view"
	if todoCols {
		resViewClass = "todo-view"
	}
	var rows []resListRow
	for _, r := range pageRows {
		rows = append(rows, listRowFromReservation(r, now, a.store, todoCols))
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
		"Stage": stage, "Sort": c.QueryParam("sort"), "TodoCols": todoCols, "ResViewClass": resViewClass,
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
	sv := deriveStay(r, now)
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
		"StateClass": sv.StatusClass, "StateIcon": adminhtml.LucideIcon(sv.Icon, 16), "StateLabel": sv.Label,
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
	StateClass, StateLabel                              string
	StateIcon                                         template.HTML
}

type contactResRow struct {
	ID, DateRange, Nights, Total, ReceivedWhen string
	StateClass, StateLabel                       string
	StateIcon                                   template.HTML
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
		sv := deriveStay(a.latest, now)
		out = append(out, contactRow{
			Key: k, Name: gn, FakeTag: fake, Contact: a.contact, KindLabel: kind, ChannelIcon: icon,
			ResCount: a.count, LastStay: stayDateRange(a.latest),
			StateClass: sv.StatusClass, StateIcon: adminhtml.LucideIcon(sv.Icon, 16), StateLabel: sv.Label,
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
		sv := deriveStay(r, now)
		dr := stayDateRange(r)
		nights := fmt.Sprintf("%d", r.Nights)
		if r.Nights == 0 {
			nights = "—"
		}
		hist = append(hist, contactResRow{
			ID: r.ID, DateRange: dr, Nights: nights, Total: euroDisplay(r.TotalEurText),
			ReceivedWhen: adminTimeFormat(r.ReceivedAt),
			StateClass: sv.StatusClass, StateIcon: adminhtml.LucideIcon(sv.Icon, 16), StateLabel: sv.Label,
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
		"lucide": func(name string, size int) template.HTML {
			return adminhtml.LucideIcon(name, size)
		},
		"panelQS": func(page int, q, state, stage, sort string) string {
			v := fmt.Sprintf("?page=%d", page)
			if q != "" {
				v += "&q=" + url.QueryEscape(q)
			}
			if state != "" {
				v += "&state=" + url.QueryEscape(state)
			}
			if stage != "" && stage != "todo" {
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