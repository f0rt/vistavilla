package main

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSanitizeMailHeaderStripsInjection(t *testing.T) {
	evil := "Guest\r\nBcc: attacker@evil.com"
	clean := sanitizeMailHeader(evil, maxHeaderValueLen)
	require.NotContains(t, clean, "\r")
	require.NotContains(t, clean, "\n")
	require.Equal(t, "GuestBcc: attacker@evil.com", clean)
}

func TestEnquirySubjectNoExtraHeaders(t *testing.T) {
	rec := enquiryRecord{
		Name:     "Evil\r\nBcc: x@y.com",
		Checkin:  "2027-01-10",
		Checkout: "2027-01-13",
		Lang:     "en",
	}
	subject := enquirySubject(rec)
	msg := buildPlainEmail("from@example.com", "to@example.com", subject, "", "body")
	h := parseEmailHeaders(msg)
	require.NotContains(t, h, "bcc")
	require.Equal(t, "to@example.com", h["to"])
	require.Equal(t, 4, len(h)) // To, From, Subject, Content-Type
}

func TestReplyToWhenEmailContact(t *testing.T) {
	msg := buildPlainEmail("from@example.com", "host@example.com", "sub", "guest@example.com", "hi")
	h := parseEmailHeaders(msg)
	require.Equal(t, "guest@example.com", h["reply-to"])
}

func TestReplyToOmittedForPhone(t *testing.T) {
	require.Empty(t, guestReplyTo("+359 88 123 456"))
	msg := buildPlainEmail("from@example.com", "host@example.com", "sub", "", "hi")
	h := parseEmailHeaders(msg)
	_, ok := h["reply-to"]
	require.False(t, ok)
}