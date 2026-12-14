package main

import (
	"bytes"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxHeaderValueLen = 320
	maxSubjectLen     = 900
)

// sanitizeMailHeader removes CR/LF and other control characters and caps length.
func sanitizeMailHeader(s string, maxRunes int) string {
	var b strings.Builder
	for _, r := range s {
		if r == '\r' || r == '\n' || unicode.IsControl(r) {
			continue
		}
		b.WriteRune(r)
	}
	out := strings.TrimSpace(b.String())
	if maxRunes <= 0 {
		return out
	}
	if utf8.RuneCountInString(out) <= maxRunes {
		return out
	}
	n := 0
	for i := range out {
		if n == maxRunes {
			return strings.TrimSpace(out[:i])
		}
		n++
	}
	return out
}

func enquirySubject(rec enquiryRecord) string {
	name := sanitizeMailHeader(rec.Name, maxHeaderValueLen)
	checkin := sanitizeMailHeader(rec.Checkin, 32)
	checkout := sanitizeMailHeader(rec.Checkout, 32)
	var subject string
	if rec.Lang == "en" {
		subject = fmt.Sprintf("Vista Villa — enquiry from %s, %s–%s", name, checkin, checkout)
	} else {
		subject = fmt.Sprintf("Vista Villa — запитване от %s, %s–%s", name, checkin, checkout)
	}
	return sanitizeMailHeader(subject, maxSubjectLen)
}

func guestReplyTo(contact string) string {
	contact = strings.TrimSpace(contact)
	if !isValidEmail(contact) {
		return ""
	}
	return sanitizeMailHeader(contact, maxHeaderValueLen)
}

func buildPlainEmail(from, to, subject, replyTo, body string) []byte {
	from = sanitizeMailHeader(from, maxHeaderValueLen)
	to = sanitizeMailHeader(to, maxHeaderValueLen)
	subject = sanitizeMailHeader(subject, maxSubjectLen)

	var buf bytes.Buffer
	fmt.Fprintf(&buf, "To: %s\r\nFrom: %s\r\nSubject: %s\r\n", to, from, subject)
	if replyTo != "" {
		fmt.Fprintf(&buf, "Reply-To: %s\r\n", sanitizeMailHeader(replyTo, maxHeaderValueLen))
	}
	fmt.Fprintf(&buf, "Content-Type: text/plain; charset=UTF-8\r\n\r\n%s", body)
	return buf.Bytes()
}

// parseEmailHeaders returns lowercase header names for each logical header line.
func parseEmailHeaders(msg []byte) map[string]string {
	headers := make(map[string]string)
	for _, line := range bytes.Split(msg, []byte("\r\n")) {
		if len(line) == 0 {
			break
		}
		colon := bytes.IndexByte(line, ':')
		if colon < 1 {
			continue
		}
		name := strings.ToLower(strings.TrimSpace(string(line[:colon])))
		val := strings.TrimSpace(string(line[colon+1:]))
		headers[name] = val
	}
	return headers
}