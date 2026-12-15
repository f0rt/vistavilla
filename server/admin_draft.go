package main

import "strings"

// normalizeDraftText folds browser CRLF/CR to LF and trims outer whitespace.
func normalizeDraftText(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	return strings.TrimSpace(s)
}

// resolveDraftReply picks the template for action when the posted body is empty
// or still the untouched default for the other action.
func resolveDraftReply(r reservation, action, posted string) string {
	if action != "deny" {
		action = "approve"
	}
	posted = normalizeDraftText(posted)
	approveT, _ := renderReplyTemplate(r.Lang, "approve", r)
	denyT, _ := renderReplyTemplate(r.Lang, "deny", r)
	approveT = normalizeDraftText(approveT)
	denyT = normalizeDraftText(denyT)
	if action == "deny" {
		if posted == "" || posted == approveT {
			return denyT
		}
		return posted
	}
	if posted == "" || posted == denyT {
		return approveT
	}
	return posted
}

func draftActionOr(action, fallback string) string {
	if action == "deny" {
		return "deny"
	}
	if action == "approve" {
		return "approve"
	}
	if fallback == "deny" {
		return "deny"
	}
	return "approve"
}