package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"time"
)

type enquiryWebhookPayload struct {
	Event      string `json:"event"`
	ID         string `json:"id"`
	ReceivedAt string `json:"received_at"`
}

func enquiryWebhookEnabled(cfg serverConfig) bool {
	return cfg.EnquiryWebhookURL != "" && cfg.EnquiryWebhookSecret != ""
}

func enquiryWebhookSignature(secret string, unixSec int64, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(strconv.FormatInt(unixSec, 10)))
	_, _ = mac.Write([]byte{'.'})
	_, _ = mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

func formatEnquiryWebhookSignatureHeader(unixSec int64, sigHex string) string {
	return fmt.Sprintf("t=%d,v1=%s", unixSec, sigHex)
}

func marshalEnquiryWebhookBody(id string, receivedAt time.Time) ([]byte, error) {
	p := enquiryWebhookPayload{
		Event:      "enquiry.created",
		ID:         id,
		ReceivedAt: receivedAt.UTC().Format(time.RFC3339),
	}
	return json.Marshal(p)
}

var enquiryWebhookNow = func() time.Time { return time.Now().UTC() }

var enquiryWebhookPost = func(req *http.Request) (*http.Response, error) {
	client := &http.Client{Timeout: 5 * time.Second}
	return client.Do(req)
}

func deliverEnquiryWebhook(cfg serverConfig, id string, receivedAt time.Time) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("enquiry webhook panic: id=%s recovered=%v", id, r)
		}
	}()
	if !enquiryWebhookEnabled(cfg) {
		return
	}
	body, err := marshalEnquiryWebhookBody(id, receivedAt)
	if err != nil {
		log.Printf("enquiry webhook marshal failed: id=%s err=%v", id, err)
		return
	}
	ts := enquiryWebhookNow().Unix()
	sig := enquiryWebhookSignature(cfg.EnquiryWebhookSecret, ts, body)
	headerVal := formatEnquiryWebhookSignatureHeader(ts, sig)

	attempt := func(attemptNum int) (status int, retry bool) {
		req, err := http.NewRequest(http.MethodPost, cfg.EnquiryWebhookURL, bytes.NewReader(body))
		if err != nil {
			log.Printf("enquiry webhook request failed: id=%s status=0 attempt=%d", id, attemptNum)
			return 0, true
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-VV-Signature", headerVal)
		req.ContentLength = int64(len(body))

		resp, err := enquiryWebhookPost(req)
		if err != nil {
			log.Printf("enquiry webhook delivery failed: id=%s status=0 attempt=%d", id, attemptNum)
			return 0, true
		}
		defer resp.Body.Close()
		_, _ = io.Copy(io.Discard, resp.Body)
		status = resp.StatusCode
		log.Printf("enquiry webhook delivered: id=%s status=%d attempt=%d", id, status, attemptNum)
		if status >= 500 {
			return status, true
		}
		return status, false
	}

	if _, retry := attempt(1); retry {
		time.Sleep(2 * time.Second)
		attempt(2)
	}
}

func logEnquiryWebhookStartup(cfg serverConfig) {
	if enquiryWebhookEnabled(cfg) {
		return
	}
	log.Print("enquiry webhook: disabled (ENQUIRY_WEBHOOK_URL or ENQUIRY_WEBHOOK_SECRET unset or empty)")
}