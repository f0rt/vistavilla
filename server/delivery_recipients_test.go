package main

import (
	"bufio"
	"context"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestSMTPRcptForEachRecipient(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	rcpts := make(chan string, 4)
	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()
		_, _ = conn.Write([]byte("220 localhost\r\n"))
		rw := bufio.NewReadWriter(bufio.NewReader(conn), bufio.NewWriter(conn))
		inData := false
		for {
			line, readErr := rw.ReadString('\n')
			if readErr != nil {
				return
			}
			if inData {
				if strings.TrimSpace(line) == "." {
					inData = false
					_, _ = rw.WriteString("250 OK\r\n")
					_ = rw.Flush()
				}
				continue
			}
			upper := strings.ToUpper(strings.TrimSpace(line))
			switch {
			case strings.HasPrefix(upper, "EHLO"), strings.HasPrefix(upper, "HELO"):
				_, _ = rw.WriteString("250 localhost\r\n")
			case strings.HasPrefix(upper, "MAIL FROM"):
				_, _ = rw.WriteString("250 OK\r\n")
			case strings.HasPrefix(upper, "RCPT TO"):
				if start := strings.Index(upper, "<"); start >= 0 {
					if end := strings.Index(upper[start:], ">"); end >= 0 {
						rcpts <- strings.ToLower(upper[start+1 : start+end])
					}
				}
				_, _ = rw.WriteString("250 OK\r\n")
			case strings.HasPrefix(upper, "DATA"):
				inData = true
				_, _ = rw.WriteString("354 End data with <CR><LF>.<CR><LF>\r\n")
			case strings.HasPrefix(upper, "QUIT"):
				_, _ = rw.WriteString("221 Bye\r\n")
				_ = rw.Flush()
				return
			default:
				_, _ = rw.WriteString("502 Command not implemented\r\n")
			}
			_ = rw.Flush()
		}
	}()

	_, port, _ := net.SplitHostPort(ln.Addr().String())
	cfg := serverConfig{
		SMTPHost:         "127.0.0.1",
		SMTPPort:         port,
		EnquiryFrom:      "from@example.com",
		SMTPDialTimeout:  time.Second,
		SMTPTotalTimeout: 2 * time.Second,
	}
	toHeader := "one@example.com, two@example.com"
	msg := buildPlainEmail(cfg.EnquiryFrom, toHeader, "sub", "", "body")
	ctx, cancel := context.WithTimeout(context.Background(), cfg.smtpTotalTimeout())
	defer cancel()
	err = sendSMTPMessage(ctx, cfg, []string{"one@example.com", "two@example.com"}, msg)
	require.NoError(t, err)

	var seen []string
	require.Eventually(t, func() bool {
		for {
			select {
			case addr := <-rcpts:
				seen = append(seen, addr)
			default:
				return len(seen) == 2
			}
		}
	}, time.Second, 10*time.Millisecond)
	require.ElementsMatch(t, []string{"one@example.com", "two@example.com"}, seen)

	headers := parseEmailHeaders(msg)
	require.Equal(t, "one@example.com, two@example.com", headers["to"])
}