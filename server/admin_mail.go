package main

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync"
	"unicode/utf8"
)

type mailSender interface {
	Send(ctx context.Context, to, subject, body string) error
}

type smtpGuestMailer struct {
	cfg serverConfig
}

func (m *smtpGuestMailer) Send(ctx context.Context, to, subject, body string) error {
	if failTo := strings.TrimSpace(os.Getenv("ADMIN_MAIL_FAIL_TO")); failTo != "" && strings.EqualFold(strings.TrimSpace(to), failTo) {
		return fmt.Errorf("smtp simulated failure for %s", failTo)
	}
	if os.Getenv("ADMIN_MAIL_NOOP") == "1" {
		return nil
	}
	if m.cfg.SMTPHost == "" || m.cfg.EnquiryFrom == "" {
		return fmt.Errorf("smtp not configured")
	}
	replyTo := ""
	if len(m.cfg.EnquiryRecipients) > 0 {
		replyTo = m.cfg.EnquiryRecipients[0]
	}
	msg := buildPlainEmail(m.cfg.EnquiryFrom, to, sanitizeMailHeader(subject, maxSubjectLen), replyTo, body)
	return sendSMTPMessage(ctx, m.cfg, []string{to}, msg)
}

type fakeMail struct {
	To, Subject, Body string
}

type fakeMailer struct {
	mu   sync.Mutex
	msgs []fakeMail
	err  error
}

func (f *fakeMailer) Send(ctx context.Context, to, subject, body string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.msgs = append(f.msgs, fakeMail{To: to, Subject: subject, Body: body})
	if f.err != nil {
		return f.err
	}
	return nil
}

func (f *fakeMailer) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.msgs)
}

func (f *fakeMailer) last() fakeMail {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.msgs) == 0 {
		return fakeMail{}
	}
	return f.msgs[len(f.msgs)-1]
}

func guestMailSubject(lang, checkin, checkout string) string {
	ci := formatDisplayDate(checkin)
	co := formatDisplayDate(checkout)
	if lang == "en" {
		return sanitizeMailHeader(fmt.Sprintf("Vista Villa — your stay %s–%s", ci, co), maxSubjectLen)
	}
	return sanitizeMailHeader(fmt.Sprintf("Vista Villa — престоят ви %s–%s", ci, co), maxSubjectLen)
}

func sanitizeReplyBody(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r == '\n' || r == '\t' || r >= 32 {
			b.WriteRune(r)
		}
	}
	out := b.String()
	if utf8.RuneCountInString(out) > 8000 {
		return ""
	}
	return out
}

func sanitizeDeliveryDetail(err error, smtpPass string) string {
	if err == nil {
		return "smtp ok"
	}
	msg := "smtp: " + err.Error()
	if smtpPass != "" {
		msg = strings.ReplaceAll(msg, smtpPass, "")
	}
	if len(msg) > 200 {
		msg = msg[:200]
	}
	return msg
}