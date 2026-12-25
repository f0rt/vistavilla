package main

import (
	"encoding/json"
	"fmt"
	"html/template"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
)

var enqIDRe = regexp.MustCompile(`^enq_[0-9a-f]{16}$`)

type adminRuntime struct {
	cfg       serverConfig
	admin     adminConfig
	store     *reservationStore
	backup    *backupManager
	mailer    mailSender
	trusted   []*net.IPNet
	now       func() time.Time
	templates *template.Template
	stats     *statsStore
}

func newAdminRuntime(cfg serverConfig, admin adminConfig, store *reservationStore, backup *backupManager, mailer mailSender, trusted []*net.IPNet) *adminRuntime {
	art := &adminRuntime{
		cfg: cfg, admin: admin, store: store, backup: backup, mailer: mailer,
		trusted: trusted,
	}
	tmpl := template.Must(template.New("").Funcs(art.panelTemplateFuncs()).ParseFS(adminHTMLFS(), "*.html"))
	art.templates = tmpl
	return art
}

func registerAdminRoutes(e *echo.Echo, a *adminRuntime, oauthLimiter echo.MiddlewareFunc) {
	if !a.admin.Enabled {
		return
	}
	gate := hostGateMiddleware(a.admin)
	noindex := noindexMiddleware()
	sess := requireSession(a.admin, a.trusted)
	sessOrRead := requireSessionOrReadToken(a.admin)

	e.GET("/admin/static/admin.css", handleAdminCSS, gate, noindex)
	e.GET("/admin/static/panel.css", handlePanelCSS, gate, noindex)
	e.GET("/admin/static/calendar.js", handleCalendarJS, gate, noindex)
	e.GET("/auth/login", a.handleAuthLogin, gate, noindex)
	e.GET("/auth/denied", a.handleAuthDenied, gate, noindex)
	e.GET("/auth/google", a.handleAuthGoogle, gate, noindex, oauthLimiter)
	e.GET("/auth/callback", a.handleAuthCallback, gate, noindex, oauthLimiter)
	e.POST("/auth/logout", a.handleAuthLogout, gate, noindex, sess)
	if a.admin.TestLogin {
		e.POST("/auth/test-login", a.handleTestLogin, gate, noindex)
	}

	legacy := actionsEnabledMiddleware(a)
	e.GET("/admin", a.handlePanelReservations, gate, noindex, sess)
	e.GET("/admin/contacts", a.handlePanelContacts, gate, noindex, sess)
	e.GET("/admin/contacts/:key", a.handlePanelContact, gate, noindex, sess)
	e.GET("/admin/reservations/:id", a.handlePanelReservation, gate, noindex, sess)

	a.registerCalendarRoutes(e, gate, noindex, sess, sessOrRead)
	e.GET("/admin/statistics", a.handlePanelStatistics, gate, noindex, sess)

	e.GET("/admin/legacy", a.handleAdminList, gate, noindex, sess, legacy)
	e.GET("/admin/legacy/reservations/:id", a.handleAdminDetail, gate, noindex, sess, legacy)
	e.POST("/admin/reservations/:id/preview", a.handlePreview, gate, noindex, sess, legacy)
	e.POST("/admin/reservations/:id/confirm", a.handleConfirm, gate, noindex, sess, legacy)
	e.POST("/admin/reservations/:id/undo", a.handleUndo, gate, noindex, sess, legacy)
	e.POST("/admin/reservations/:id/retry-send", a.handleRetrySend, gate, noindex, sess, legacy)
	e.POST("/admin/reservations/:id/mark-phone-replied", a.handleMarkPhoneReplied, gate, noindex, sess, legacy)
	e.POST("/admin/reservations/:id/reset-draft", a.handleResetDraft, gate, noindex, sess, legacy)

	e.GET("/api/admin/reservations", a.handleAPIList, gate, noindex, sessOrRead)
	e.GET("/api/admin/reservations/:id", a.handleAPIGet, gate, noindex, sessOrRead)
	e.GET("/api/admin/backup", a.handleAPIBackup, gate, noindex, sess)
	a.registerStateAPI(e, gate, noindex)
	a.registerClosedRangeAPI(e, gate, noindex, sessOrRead)

	e.GET("/robots.txt", a.handleAdminRobots, gate, adminHostOnlyMiddleware(a.admin))
	e.HEAD("/robots.txt", a.handleAdminRobots, gate, adminHostOnlyMiddleware(a.admin))
}

func (a *adminRuntime) handleAdminRobots(c echo.Context) error {
	if a.admin.hostMatches(c.Request().Host) {
		body := "User-agent: *\nDisallow: /\n"
		if c.Request().Method == http.MethodHead {
			c.Response().Header().Set("Content-Type", "text/plain; charset=utf-8")
			c.Response().Header().Set("Content-Length", strconv.Itoa(len(body)))
			return c.NoContent(http.StatusOK)
		}
		return c.String(http.StatusOK, body)
	}
	return staticFile(a.cfg.StaticDir, c)
}

func (a *adminRuntime) handleAuthLogin(c echo.Context) error {
	data := map[string]any{
		"GoogleConfigured": a.admin.GoogleClientID != "" && a.admin.GoogleSecret != "",
		"TestLogin":        a.admin.TestLogin,
	}
	return a.render(c, "signin.html", data)
}

func (a *adminRuntime) handleAuthDenied(c echo.Context) error {
	return a.render(c, "denied.html", nil)
}

func (a *adminRuntime) handleAuthGoogle(c echo.Context) error {
	if a.admin.GoogleClientID == "" {
		return c.Redirect(http.StatusFound, "/auth/login")
	}
	st, err := randomHex(16)
	if err != nil {
		return err
	}
	oauthStateCookie(c, st, a.trusted)
	redirect := a.admin.PublicURL + "/auth/callback"
	url := a.admin.GoogleAuthURL + "?client_id=" + urlQuery(a.admin.GoogleClientID) +
		"&redirect_uri=" + urlQuery(redirect) +
		"&response_type=code&scope=" + urlQuery("openid email profile") +
		"&state=" + st + "&prompt=select_account"
	return c.Redirect(http.StatusFound, url)
}

func urlQuery(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(s, " ", "%20"), "+", "%2B")
}

func (a *adminRuntime) handleAuthCallback(c echo.Context) error {
	state := c.QueryParam("state")
	if !constantTimeEq(readOAuthState(c), state) || state == "" {
		return c.Redirect(http.StatusFound, "/auth/login")
	}
	code := c.QueryParam("code")
	tok, err := exchangeGoogleCode(a.admin, code)
	if err != nil {
		return c.Redirect(http.StatusFound, "/auth/login")
	}
	user, err := fetchGoogleUser(a.admin, tok)
	if err != nil || !user.VerifiedEmail || user.Email == "" {
		return c.Redirect(http.StatusFound, "/auth/denied")
	}
	if !a.admin.emailAllowed(user.Email) {
		return c.Redirect(http.StatusFound, "/auth/denied")
	}
	sessionTok, _, err := makeSessionForEmail(a.admin, user.Email, user.Name)
	if err != nil {
		return err
	}
	setSessionCookie(c, sessionTok, a.trusted)
	return c.Redirect(http.StatusFound, "/admin")
}

func (a *adminRuntime) handleTestLogin(c echo.Context) error {
	if !a.admin.TestLogin {
		return serveNotFound(c)
	}
	email := strings.TrimSpace(c.FormValue("email"))
	if !a.admin.emailAllowed(email) {
		return c.Redirect(http.StatusFound, "/auth/denied")
	}
	sessionTok, _, err := makeSessionForEmail(a.admin, email, "")
	if err != nil {
		return err
	}
	setSessionCookie(c, sessionTok, a.trusted)
	return c.Redirect(http.StatusFound, "/admin")
}

func (a *adminRuntime) adminDetailURL(id string) string {
	if a.admin.ActionsEnabled {
		return "/admin/legacy/reservations/" + id
	}
	return "/admin/reservations/" + id
}

func (a *adminRuntime) handleAuthLogout(c echo.Context) error {
	sess, ok := getSession(c, a.admin)
	if !ok || !csrfOK(c, sess) {
		return c.String(http.StatusForbidden, "Forbidden")
	}
	clearSessionCookie(c, a.trusted)
	return c.Redirect(http.StatusFound, "/auth/login")
}

func (a *adminRuntime) handleAdminList(c echo.Context) error {
	status := normalizeStoredStatus(c.QueryParam("status"))
	if status == "" {
		status = "received"
	}
	if status != "received" && status != "approved" && status != "declined" {
		return c.Redirect(http.StatusFound, "/admin/legacy?status=received")
	}
	rs := a.store.listByStatus(status)
	type item struct {
		ID, Name, DateRange, Total, Age, NightsLabel, OverlapLine string
		BadgeOverlap, BadgeOverlapNew, BadgeMissingDates          bool
		BadgePhone, BadgeMismatch, BadgeNotSent                   bool
	}
	var items []item
	now := a.nowTime()
	for _, r := range rs {
		dr := formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout)
		ol, blocked, _, _ := overlapApprovedWarning(a, r)
		it := item{
			ID: r.ID, Name: r.Name, DateRange: dr, NightsLabel: nightsLabel(r.Nights),
			Total: euroDisplay(r.TotalEurText), Age: formatAge(now.Sub(r.ReceivedAt)),
			BadgePhone: r.ContactKind == "phone", BadgeMismatch: r.ClientTotalMismatch,
			BadgeNotSent: deliveryNeedsAttention(r),
		}
		if blocked {
			it.BadgeOverlap = true
			it.OverlapLine = ol
		}
		if status == "received" && r.Checkin != "" && a.store.hasOverlappingNew(r.ID, r.Checkin, r.Checkout) {
			it.BadgeOverlapNew = true
		}
		if r.Checkin == "" || r.Checkout == "" {
			it.BadgeMissingDates = true
		}
		items = append(items, it)
	}
	sess := adminSession(c)
	return a.render(c, "list.html", map[string]any{
		"BackupLine": a.backup.statusLine(), "CSRF": sess.CSRF,
		"StatusFilter": status, "Items": items,
		"CountNew": a.store.countByStatus("received"), "CountApproved": a.store.countByStatus("approved"),
		"CountDenied": a.store.countByStatus("declined"),
	})
}

func (a *adminRuntime) loadReservation(id string) (reservation, error) {
	if !enqIDRe.MatchString(id) {
		return reservation{}, errInvalidState
	}
	r, ok := a.store.get(id)
	if !ok {
		return reservation{}, errInvalidState
	}
	return r, nil
}

func (a *adminRuntime) handleAdminDetail(c echo.Context) error {
	id := c.Param("id")
	if c.QueryParam("back") == "1" {
		_ = a.store.mutate(func(doc *reservationsDoc) error {
			i, err := a.store.findIndex(doc, id)
			if err != nil {
				return err
			}
			doc.Reservations[i].DraftStep = ""
			return nil
		})
		return c.Redirect(http.StatusFound, a.adminDetailURL(id))
	}
	r, err := a.loadReservation(id)
	if err != nil {
		return serveNotFound(c)
	}
	a.processDueSends(a.nowTime())
	r, _ = a.store.get(id)
	return a.renderDetail(c, r)
}

func (a *adminRuntime) renderDetail(c echo.Context, r reservation) error {
	sess := adminSession(c)
	_ = seedDraftTemplates(&r)
	showConfirm := r.DraftStep == "confirm" && normalizeStoredStatus(r.Status) == "received" && r.Pending == nil
	draftEdit := r.DraftApprove
	promo := r.Promo
	if promo == "" {
		promo = "No code"
	}
	overlapNew := ""
	if normalizeStoredStatus(r.Status) == "received" && r.Checkin != "" {
		if a.store.hasOverlappingNew(r.ID, r.Checkin, r.Checkout) {
			overlapNew = "Another new enquiry asks for overlapping dates."
		}
	}
	overlapWarn, overlapBlocked, overlapAllowOverride, approveConflict := overlapApprovedWarning(a, r)
	overlapEarliest := ""
	if approveConflict != nil && approveConflict.EarliestCheckin != "" {
		overlapEarliest = formatDisplayDate(approveConflict.EarliestCheckin)
	}
	draftAction := r.DraftAction
	if draftAction == "" {
		draftAction = "approve"
	}
	pendingSec := 0
	pendingLine := ""
	if r.Pending != nil {
		pendingSec = pendingSecondsRemaining(a.nowTime(), r.Pending)
		pendingLine = fmt.Sprintf("Sending in %d s. Nothing has been sent.", pendingSec)
	}
	showNotSent := deliveryNeedsAttention(r)
	detail := ""
	if r.Decision != nil && r.Decision.DeliveryDetail != "" {
		detail = r.Decision.DeliveryDetail
	}
	sentLine := ""
	if r.Decision != nil && r.Decision.Delivery == "sent" {
		loc, _ := time.LoadLocation("Europe/Sofia")
		sentLine = fmt.Sprintf("Sent %s to %s", r.Decision.At.In(loc).Format("15:04"), r.Contact)
	}
	if r.Decision != nil && r.Decision.Delivery == "not_applicable" {
		sentLine = "Reply recorded by phone — nothing was emailed."
	}
	isPhone := r.ContactKind == "phone"
	confirmCh := "email"
	confirmChLabel := "Email"
	if isPhone {
		confirmCh = "phone"
		confirmChLabel = "Phone"
	}
	confirmDraft := draftTextForAction(r, draftAction)
	data := map[string]any{
		"BackupLine": a.backup.statusLine(), "CSRF": sess.CSRF, "R": r,
		"ShowConfirm": showConfirm, "DraftReply": confirmDraft, "DraftAction": draftAction,
		"DraftEdit": draftEdit, "HistoryHTML": formatHistoryList(r.History),
		"DateRange": formatDisplayDate(r.Checkin) + " – " + formatDisplayDate(r.Checkout),
		"Total":     euroDisplay(r.TotalEurText), "PromoLabel": promo,
		"OverlapNewLine": overlapNew, "OverlapWarning": overlapWarn, "OverlapBlocked": overlapBlocked,
		"OverlapAllowOverride": overlapAllowOverride, "ApproveConflict": approveConflict,
		"OverlapEarliestDisplay": overlapEarliest,
		"Pending":                r.Pending, "PendingLine": pendingLine, "PendingSeconds": pendingSec,
		"StatusBadge": statusBadge(r.Status), "GuestsLabel": guestsLabel(r.Adults, r.Children),
		"NightsLabel": nightsLabel(r.Nights), "TelHref": telHref(r.Contact),
		"ReplyNotSent": showNotSent, "ShowNotSentPanel": showNotSent,
		"DeliveryDetail": detail, "StillNotSentLine": showStillNotSentPanelLine(r),
		"MismatchLine": formatMismatchLine(r), "IsPhoneGuest": isPhone,
		"ConfirmPrimary": confirmPrimaryLabel(draftAction, confirmCh),
		"PhoneInstead":   confirmPhoneInsteadLabel(draftAction), "ConfirmChannel": confirmChLabel,
		"ShowSentResult": r.Decision != nil && !showNotSent && r.Pending == nil && !showConfirm,
		"SentResultLine": sentLine,
	}
	return a.render(c, "detail.html", data)
}

func (a *adminRuntime) renderAdminMessage(c echo.Context, code int, title, message string, r reservation) error {
	return a.renderAdminMessageExtra(c, code, title, message, r, "", "")
}

func (a *adminRuntime) renderAdminMessageExtra(c echo.Context, code int, title, message string, r reservation, detail, resetDraftAction string) error {
	sess := adminSession(c)
	id := ""
	name := ""
	ver := 0
	if r.ID != "" {
		id = r.ID
		name = r.Name
		ver = r.Version
	}
	resetForm := resetDraftAction != ""
	data := map[string]any{
		"BackupLine": a.backup.statusLine(), "CSRF": sess.CSRF, "Title": title, "Message": message,
		"ReservationID": id, "GuestName": name, "Detail": detail,
		"ShowResetDraft": resetForm, "ResetDraftAction": resetDraftAction, "Version": ver,
	}
	c.Response().WriteHeader(code)
	return a.render(c, "message.html", data)
}

func (a *adminRuntime) handlePreview(c echo.Context) error {
	sess := adminSession(c)
	if !csrfOK(c, sess) {
		return c.String(http.StatusForbidden, "Forbidden")
	}
	id := c.Param("id")
	if !enqIDRe.MatchString(id) {
		return serveNotFound(c)
	}
	ver := parseVer(c.FormValue("version"))
	replyPosted := c.FormValue("reply_text")
	action := draftActionNorm(c.FormValue("draft_action"))
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		if r.Version != ver || normalizeStoredStatus(r.Status) != "received" || r.Pending != nil {
			return errVersionConflict
		}
		if err := seedDraftTemplates(r); err != nil {
			return err
		}
		if action == "approve" {
			if normalizeDraftText(replyPosted) != "" {
				setDraftTextForAction(r, "approve", replyPosted)
			}
		}
		r.DraftAction = action
		r.DraftStep = "confirm"
		r.Version++
		r.History = append(r.History, historyEntry{At: a.nowTime(), Action: "draft_saved", Actor: sess.Email})
		return nil
	})
	if err == errVersionConflict {
		return c.String(http.StatusConflict, conflictMsg)
	}
	if err != nil {
		return serveNotFound(c)
	}
	return c.Redirect(http.StatusFound, a.adminDetailURL(id))
}

func (a *adminRuntime) handleConfirm(c echo.Context) error {
	sess := adminSession(c)
	if !csrfOK(c, sess) {
		return c.String(http.StatusForbidden, "Forbidden")
	}
	id := c.Param("id")
	confirm := c.FormValue("confirm")
	draftAction := draftActionNorm(c.FormValue("draft_action"))
	ver := parseVer(c.FormValue("version"))

	r0, ok := a.store.get(id)
	if !ok {
		return serveNotFound(c)
	}
	_ = seedDraftTemplates(&r0)
	action := draftActionOr(r0.DraftAction, draftAction)
	if r0.DraftStep == "confirm" && r0.DraftAction != "" {
		action = draftActionNorm(r0.DraftAction)
	}
	if draftAction != "" && r0.DraftAction != "" && draftAction != draftActionNorm(r0.DraftAction) {
		return a.renderAdminMessage(c, http.StatusConflict, "Draft mismatch", "The chosen action no longer matches this draft. Go back and try again.", r0)
	}
	channel := "email"
	if r0.ContactKind == "phone" {
		channel = "phone"
	} else if confirm == "phone_instead" {
		channel = "phone"
	}
	reply := draftTextForAction(r0, action)
	if replyHasWrongTemplateMarkers(action, reply) {
		return a.renderAdminMessageExtra(c, http.StatusUnprocessableEntity, "Wrong reply template",
			templateMismatchMessage(action), r0, "", action)
	}

	if channel == "email" && strings.TrimSpace(reply) == "" {
		return a.renderAdminMessage(c, http.StatusUnprocessableEntity, "Reply required", "Write the reply before sending.", r0)
	}
	body := sanitizeReplyBody(reply)
	if channel == "email" && body == "" && strings.TrimSpace(reply) != "" {
		return c.String(http.StatusUnprocessableEntity, "Write the reply before sending.")
	}
	if utf8Count(reply) > 8000 {
		return c.String(http.StatusUnprocessableEntity, "Write the reply before sending.")
	}

	a.processDueSends(a.nowTime())

	var overlapErr string
	var overlapConflict *approveConflict
	overrideBuffer := c.FormValue("override_buffer") == "true" || c.FormValue("override_buffer") == "1"
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		if r.Version != ver || normalizeStoredStatus(r.Status) != "received" || r.Pending != nil {
			return errVersionConflict
		}
		now := a.nowTime()
		if action == "approve" {
			if r.Checkin == "" || r.Checkout == "" {
				return errMissingDates
			}
			conflict, msg := detectApproveConflict(doc, r.ID, r.Checkin, r.Checkout, now, false)
			if conflict != nil {
				if !approveConflictAllowsOverride(conflict) || !overrideBuffer {
					overlapErr = msg
					overlapConflict = conflict
					return errOverlapBlock
				}
				r.ApprovedBufferOverride = true
				r.BufferOverrideAt = now.UTC()
				r.BufferOverrideBy = sess.Email
				r.History = append(r.History, historyEntry{
					At: now, Action: "approved_with_buffer_override", Actor: sess.Email,
				})
			}
		}
		tok, err := randomHex(16)
		if err != nil {
			return err
		}
		reply = normalizeDraftText(reply)
		r.Pending = &pendingAction{
			Action: action, ReplyText: reply, ActorEmail: sess.Email,
			ConfirmedAt: now, SendAfter: now.Add(a.admin.UndoHold), Token: tok,
			ReplyChannel: channel,
		}
		r.Version++
		r.History = append(r.History, historyEntry{At: now, Action: "confirm", Actor: sess.Email})
		return nil
	})
	if err == errVersionConflict {
		return c.String(http.StatusConflict, conflictMsg)
	}
	if err == errMissingDates {
		r, _ := a.store.get(id)
		return a.renderAdminMessage(c, http.StatusUnprocessableEntity, "Dates missing",
			"Dates are missing, so this stay cannot be approved. You can still deny.", r)
	}
	if err == errOverlapBlock {
		r, _ := a.store.get(id)
		return a.renderApproveConflict(c, overlapErr, overlapConflict, r)
	}
	if err != nil {
		return serveNotFound(c)
	}
	a.processDueSends(a.nowTime())
	return c.Redirect(http.StatusFound, a.adminDetailURL(id))
}

func parseConfirmButton(v string) (action, channel string) {
	switch v {
	case "email_deny":
		return "deny", "email"
	case "phone_approve":
		return "approve", "phone"
	case "phone_deny":
		return "deny", "phone"
	default:
		return "approve", "email"
	}
}

func (a *adminRuntime) handleUndo(c echo.Context) error {
	sess := adminSession(c)
	if !csrfOK(c, sess) {
		return c.String(http.StatusForbidden, "Forbidden")
	}
	id := c.Param("id")
	ver := parseVer(c.FormValue("version"))
	tok := c.FormValue("pending_token")
	a.processDueSends(a.nowTime())
	if r, ok := a.store.get(id); ok && r.Pending == nil && r.Decision != nil {
		msg := "Too late to undo — the reply was already processed."
		if r.Decision.Delivery == "sent" {
			msg = "Too late to undo — the reply was already sent."
		} else if r.Decision.Delivery == "not_sent" {
			msg = "Too late to undo — sending already finished but the email was not sent."
		} else if r.Decision.Delivery == "not_applicable" {
			msg = "Too late to undo — the reply was already recorded by phone."
		}
		return a.renderAdminMessage(c, http.StatusConflict, "Undo no longer available", msg, r)
	}
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		if r.Version != ver || r.Pending == nil || r.Pending.Token != tok {
			return errVersionConflict
		}
		r.Pending = nil
		r.Version++
		r.History = append(r.History, historyEntry{At: a.nowTime(), Action: "undo", Actor: sess.Email})
		return nil
	})
	if err != nil {
		return c.String(http.StatusConflict, conflictMsg)
	}
	a.processDueSends(a.nowTime())
	return c.Redirect(http.StatusFound, a.adminDetailURL(id))
}

func (a *adminRuntime) handleResetDraft(c echo.Context) error {
	sess := adminSession(c)
	if !csrfOK(c, sess) {
		return c.String(http.StatusForbidden, "Forbidden")
	}
	id := c.Param("id")
	action := draftActionNorm(c.FormValue("action"))
	if action == "" {
		action = draftActionNorm(c.QueryParam("action"))
	}
	ver := parseVer(c.FormValue("version"))
	err := a.store.mutate(func(doc *reservationsDoc) error {
		i, err := docFind(doc, id)
		if err != nil {
			return err
		}
		r := &doc.Reservations[i]
		if r.Version != ver || normalizeStoredStatus(r.Status) != "received" {
			return errVersionConflict
		}
		if err := resetDraftToTemplate(r, action); err != nil {
			return err
		}
		r.DraftAction = action
		r.Version++
		return nil
	})
	if err == errVersionConflict {
		return c.String(http.StatusConflict, conflictMsg)
	}
	if err != nil {
		return serveNotFound(c)
	}
	return c.Redirect(http.StatusFound, a.adminDetailURL(id))
}

type adminAPIListRow struct {
	ID           string `json:"id"`
	Status       string `json:"status"`
	Name         string `json:"name"`
	Checkin      string `json:"checkin"`
	Checkout     string `json:"checkout"`
	Nights       int    `json:"nights"`
	TotalEurText string `json:"total_eur_text"`
	ReceivedAt   string `json:"received_at"`
	Age          string `json:"age"`
}

func (a *adminRuntime) handleAPIList(c echo.Context) error {
	raw := c.QueryParam("status")
	q := strings.TrimSpace(strings.ToLower(raw))
	var rs []reservation
	if q == "all" {
		rs = a.store.listAll()
	} else {
		status := normalizeStoredStatus(raw)
		if status == "" {
			status = "received"
		}
		rs = a.store.listByStatus(status)
	}
	now := a.nowTime()
	enc := json.NewEncoder(c.Response())
	enc.SetEscapeHTML(true)
	out := make([]adminAPIListRow, 0)
	for _, r := range rs {
		out = append(out, adminAPIListRow{
			ID: r.ID, Status: r.Status, Name: r.Name, Checkin: r.Checkin, Checkout: r.Checkout,
			Nights: r.Nights, TotalEurText: r.TotalEurText,
			ReceivedAt: r.ReceivedAt.Format(time.RFC3339), Age: formatAge(now.Sub(r.ReceivedAt)),
		})
	}
	return enc.Encode(out)
}

func (a *adminRuntime) handleAPIGet(c echo.Context) error {
	id := c.Param("id")
	if !adminReadOnlyRequest(c) {
		a.processDueSends(a.nowTime())
	}
	r, ok := a.store.get(id)
	if !ok {
		return serveNotFound(c)
	}
	migrateLegacyDrafts(&r)
	enc := json.NewEncoder(c.Response())
	enc.SetEscapeHTML(true)
	return enc.Encode(r)
}

func (a *adminRuntime) handleAPIBackup(c echo.Context) error {
	line := a.backup.statusLine()
	return c.JSON(http.StatusOK, map[string]any{"ok": true, "at": time.Now().UTC(), "line": line})
}

func (a *adminRuntime) render(c echo.Context, name string, data any) error {
	c.Response().Header().Set("Content-Type", "text/html; charset=utf-8")
	return a.templates.ExecuteTemplate(c.Response(), name, data)
}

const conflictMsg = "This enquiry was already updated. Nothing was sent. Reload and read it again."

func missingDatesMsg(lang string) string {
	if lang == "bg" {
		return "Няма дати и престоят не може да бъде одобрен."
	}
	return "Dates are missing, so this cannot be approved."
}

func docFind(doc *reservationsDoc, id string) (int, error) {
	for i, r := range doc.Reservations {
		if r.ID == id {
			return i, nil
		}
	}
	return -1, errInvalidState
}

func approvedOverlapDoc(doc *reservationsDoc, exceptID, checkin, checkout string, now time.Time) (*reservation, error) {
	return overlapBlockingDoc(doc, exceptID, checkin, checkout, now)
}

func parseVer(s string) int {
	var v int
	json.Unmarshal([]byte(s), &v)
	if v == 0 {
		for _, c := range s {
			if c >= '0' && c <= '9' {
				v = v*10 + int(c-'0')
			}
		}
	}
	return v
}

func utf8Count(s string) int {
	return len([]rune(s))
}
