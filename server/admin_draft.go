package main

import "strings"

// normalizeDraftText folds browser CRLF/CR to LF and trims outer whitespace.
func normalizeDraftText(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	return strings.TrimSpace(s)
}

func draftActionNorm(action string) string {
	if action == "deny" {
		return "deny"
	}
	return "approve"
}

// migrateLegacyDrafts maps deprecated single draft_reply to per-action drafts.
func migrateLegacyDrafts(r *reservation) {
	if r.DraftReply == "" {
		return
	}
	if r.DraftApprove == "" && r.DraftDeny == "" {
		if r.DraftAction == "deny" {
			r.DraftDeny = r.DraftReply
		} else {
			r.DraftApprove = r.DraftReply
		}
	}
	r.DraftReply = ""
}

func seedDraftTemplates(r *reservation) error {
	migrateLegacyDrafts(r)
	approveT, err := renderReplyTemplate(r.Lang, "approve", *r)
	if err != nil {
		return err
	}
	denyT, err := renderReplyTemplate(r.Lang, "deny", *r)
	if err != nil {
		return err
	}
	if normalizeDraftText(r.DraftApprove) == "" {
		r.DraftApprove = normalizeDraftText(approveT)
	}
	if normalizeDraftText(r.DraftDeny) == "" {
		r.DraftDeny = normalizeDraftText(denyT)
	}
	return nil
}

func draftTextForAction(r reservation, action string) string {
	migrateLegacyDrafts(&r)
	action = draftActionNorm(action)
	if action == "deny" {
		return r.DraftDeny
	}
	return r.DraftApprove
}

func setDraftTextForAction(r *reservation, action, text string) {
	action = draftActionNorm(action)
	text = normalizeDraftText(text)
	if action == "deny" {
		r.DraftDeny = text
	} else {
		r.DraftApprove = text
	}
}

func clearAllDrafts(r *reservation) {
	r.DraftApprove = ""
	r.DraftDeny = ""
	r.DraftReply = ""
	r.DraftAction = ""
	r.DraftStep = ""
}

var (
	approveMarkerPhrases = []string{
		"your stay at vista villa is confirmed",
		"престоят ви във vista villa е потвърден",
	}
	denyMarkerPhrases = []string{
		"we cannot confirm",
		"не можем да потвърдим",
	}
)

func replyHasWrongTemplateMarkers(action, reply string) bool {
	action = draftActionNorm(action)
	low := strings.ToLower(normalizeDraftText(reply))
	if action == "deny" {
		for _, p := range approveMarkerPhrases {
			if strings.Contains(low, p) {
				return true
			}
		}
		return false
	}
	for _, p := range denyMarkerPhrases {
		if strings.Contains(low, p) {
			return true
		}
	}
	return false
}

func templateMismatchMessage(action string) string {
	action = draftActionNorm(action)
	if action == "deny" {
		return "This deny reply still contains approval wording. Reset to the deny template or edit it before sending."
	}
	return "This approve reply still contains denial wording. Reset to the approve template or edit it before sending."
}

func draftActionOr(action, fallback string) string {
	if action == "deny" || action == "approve" {
		return action
	}
	return draftActionNorm(fallback)
}

func resetDraftToTemplate(r *reservation, action string) error {
	tmpl, err := renderReplyTemplate(r.Lang, draftActionNorm(action), *r)
	if err != nil {
		return err
	}
	setDraftTextForAction(r, action, tmpl)
	return nil
}
