package main

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/http"
	"net/smtp"
	"net/url"
	"strings"
	"time"
)

const (
	defaultSMTPDialTimeout  = 10 * time.Second
	defaultSMTPTotalTimeout = 20 * time.Second
)

func (cfg serverConfig) smtpDialTimeout() time.Duration {
	if cfg.SMTPDialTimeout > 0 {
		return cfg.SMTPDialTimeout
	}
	return defaultSMTPDialTimeout
}

func (cfg serverConfig) smtpTotalTimeout() time.Duration {
	if cfg.SMTPTotalTimeout > 0 {
		return cfg.SMTPTotalTimeout
	}
	return defaultSMTPTotalTimeout
}

func sendSMTP(cfg serverConfig, recipients []string, subject, body, replyTo string) error {
	if len(recipients) == 0 {
		return fmt.Errorf("no recipients")
	}
	toHeader := strings.Join(recipients, ", ")
	msg := buildPlainEmail(cfg.EnquiryFrom, toHeader, subject, replyTo, body)
	ctx, cancel := context.WithTimeout(context.Background(), cfg.smtpTotalTimeout())
	defer cancel()
	return sendSMTPMessage(ctx, cfg, recipients, msg)
}

func sendSMTPMessage(ctx context.Context, cfg serverConfig, recipients []string, msg []byte) error {
	addr := net.JoinHostPort(cfg.SMTPHost, cfg.SMTPPort)
	dialer := &net.Dialer{Timeout: cfg.smtpDialTimeout()}

	var conn net.Conn
	errCh := make(chan error, 1)
	go func() {
		c, err := dialer.DialContext(ctx, "tcp", addr)
		if err != nil {
			errCh <- err
			return
		}
		conn = c
		errCh <- nil
	}()

	select {
	case <-ctx.Done():
		return fmt.Errorf("smtp dial timed out: %w", ctx.Err())
	case err := <-errCh:
		if err != nil {
			return fmt.Errorf("smtp dial: %w", err)
		}
	}
	defer conn.Close()

	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}

	host, _, _ := net.SplitHostPort(addr)
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return fmt.Errorf("smtp client: %w", err)
	}
	defer client.Close()

	if ok, _ := client.Extension("STARTTLS"); ok {
		tlsCfg := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
		if err := client.StartTLS(tlsCfg); err != nil {
			return fmt.Errorf("smtp STARTTLS failed: %w", err)
		}
	}

	if cfg.SMTPUser != "" || cfg.SMTPPass != "" {
		auth := smtp.PlainAuth("", cfg.SMTPUser, cfg.SMTPPass, host)
		if err := client.Auth(auth); err != nil {
			return fmt.Errorf("smtp auth: %w", err)
		}
	}

	from := sanitizeMailHeader(cfg.EnquiryFrom, maxHeaderValueLen)
	if err := client.Mail(from); err != nil {
		return fmt.Errorf("smtp MAIL FROM: %w", err)
	}
	for _, to := range recipients {
		rcpt := sanitizeMailHeader(to, maxHeaderValueLen)
		if err := client.Rcpt(rcpt); err != nil {
			return fmt.Errorf("smtp RCPT TO %s: %w", rcpt, err)
		}
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("smtp DATA: %w", err)
	}
	if _, err := w.Write(msg); err != nil {
		_ = w.Close()
		return fmt.Errorf("smtp write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp close data: %w", err)
	}
	return client.Quit()
}

func sendTelegram(token, chatID, text string) error {
	endpoint := fmt.Sprintf("https://api.telegram.org/bot%s/sendMessage", token)
	form := url.Values{}
	form.Set("chat_id", chatID)
	form.Set("text", text)
	resp, err := http.PostForm(endpoint, form)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("telegram status %d", resp.StatusCode)
	}
	return nil
}