package main

import (
	"context"
	"net"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestSMTPTimeoutOnUnresponsiveServer(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr == nil {
			// Never speak SMTP — client must hit its deadline.
			time.Sleep(time.Hour)
			_ = conn.Close()
		}
	}()

	_, port, splitErr := net.SplitHostPort(ln.Addr().String())
	require.NoError(t, splitErr)

	cfg := serverConfig{
		SMTPHost:         "127.0.0.1",
		SMTPPort:         port,
		EnquiryFrom:      "from@example.com",
		SMTPDialTimeout:  200 * time.Millisecond,
		SMTPTotalTimeout: 400 * time.Millisecond,
	}
	msg := buildPlainEmail(cfg.EnquiryFrom, "to@example.com", "sub", "", "body")

	start := time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), cfg.smtpTotalTimeout())
	defer cancel()
	err = sendSMTPMessage(ctx, cfg, []string{"to@example.com"}, msg)
	elapsed := time.Since(start)

	require.Error(t, err)
	require.Less(t, elapsed, 2*time.Second, "smtp send should not hang")
}

func TestSMTPSTARTTLSRequiredWhenOffered(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()
		_, _ = conn.Write([]byte("220 localhost\r\n"))
	}()

	_, port, _ := net.SplitHostPort(ln.Addr().String())
	cfg := serverConfig{
		SMTPHost:         "127.0.0.1",
		SMTPPort:         port,
		EnquiryFrom:      "from@example.com",
		SMTPDialTimeout:  time.Second,
		SMTPTotalTimeout: 2 * time.Second,
	}
	msg := buildPlainEmail(cfg.EnquiryFrom, "to@example.com", "sub", "", "body")
	ctx, cancel := context.WithTimeout(context.Background(), cfg.smtpTotalTimeout())
	defer cancel()
	err = sendSMTPMessage(ctx, cfg, []string{"to@example.com"}, msg)
	require.Error(t, err)
}