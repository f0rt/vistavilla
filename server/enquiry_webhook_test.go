package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestEnquiryWebhookSignatureReference(t *testing.T) {
	secret := "webhook-test-secret"
	body := []byte(`{"event":"enquiry.created","id":"enq_0123456789abcdef","received_at":"2026-01-01T12:00:00Z"}`)
	const ts int64 = 1700000000
	got := enquiryWebhookSignature(secret, ts, body)
	require.Len(t, got, 64)
	// Reference HMAC-SHA256 of "1700000000." concatenated with body bytes.
	require.Equal(t, "7e4b3b3433f3e07cc5b7ef2cc7b3b7239151bf20978def9d246d2c1188c27c5d", got)
}

func TestEnquiryWebhookSignatureHeaderFormat(t *testing.T) {
	hdr := formatEnquiryWebhookSignatureHeader(1700000000, "abc123")
	require.Equal(t, "t=1700000000,v1=abc123", hdr)
}

func TestEnquiryWebhookBodyThreeKeys(t *testing.T) {
	body, err := marshalEnquiryWebhookBody("enq_aabbccddeeff0011", time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	var m map[string]any
	require.NoError(t, json.Unmarshal(body, &m))
	require.Len(t, m, 3)
	require.Equal(t, "enquiry.created", m["event"])
	require.Equal(t, "enq_aabbccddeeff0011", m["id"])
	require.NotEmpty(t, m["received_at"])
}

func TestEnquirySubmitReturnsFastWhileWebhookSleeps(t *testing.T) {
	var hits int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		time.Sleep(3 * time.Second)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(srv.Close)

	cfg := serverConfig{
		MinFillSeconds:       0,
		EnquiryWebhookURL:    srv.URL,
		EnquiryWebhookSecret: "secret-for-speed-test",
	}
	enquiryWebhookPost = func(req *http.Request) (*http.Response, error) {
		return http.DefaultClient.Do(req)
	}
	t.Cleanup(func() {
		enquiryWebhookPost = func(req *http.Request) (*http.Response, error) {
			client := &http.Client{Timeout: 5 * time.Second}
			return client.Do(req)
		}
	})

	e, _ := newTestEcho(t, cfg)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Ana", "contact": "ana@example.com", "adults": 2, "children": 0,
		"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3, "total": 900,
		"lang": "bg", "form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	start := time.Now()
	e.ServeHTTP(rec, req)
	elapsed := time.Since(start)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Less(t, elapsed, 200*time.Millisecond)
	time.Sleep(100 * time.Millisecond)
	require.GreaterOrEqual(t, atomic.LoadInt32(&hits), int32(1))
}

func TestEnquiryWebhookRetry500Not400(t *testing.T) {
	var calls int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := atomic.AddInt32(&calls, 1)
		if n == 1 {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusBadRequest)
	}))
	t.Cleanup(srv.Close)

	cfg := serverConfig{
		EnquiryWebhookURL:    srv.URL,
		EnquiryWebhookSecret: "retry-secret",
	}
	enquiryWebhookPost = func(req *http.Request) (*http.Response, error) {
		return (&http.Client{Timeout: 5 * time.Second}).Do(req)
	}
	t.Cleanup(func() {
		enquiryWebhookPost = func(req *http.Request) (*http.Response, error) {
			client := &http.Client{Timeout: 5 * time.Second}
			return client.Do(req)
		}
	})

	deliverEnquiryWebhook(cfg, "enq_retrytest00001", time.Now().UTC())
	require.Equal(t, int32(2), atomic.LoadInt32(&calls))

	atomic.StoreInt32(&calls, 0)
	srv400 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&calls, 1)
		w.WriteHeader(http.StatusBadRequest)
	}))
	t.Cleanup(srv400.Close)
	cfg.EnquiryWebhookURL = srv400.URL
	deliverEnquiryWebhook(cfg, "enq_retrytest00002", time.Now().UTC())
	require.Equal(t, int32(1), atomic.LoadInt32(&calls))
}

func TestEnquiryWebhookUnsetSendsNothing(t *testing.T) {
	var calls int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&calls, 1)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(srv.Close)

	cfg := serverConfig{MinFillSeconds: 0}
	e, store := newTestEcho(t, cfg)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Ana", "contact": "ana@example.com", "adults": 2,
		"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3,
		"form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Len(t, store.doc.Reservations, 1)
	time.Sleep(150 * time.Millisecond)
	require.Equal(t, int32(0), atomic.LoadInt32(&calls))
}

func TestEnquiryWebhookNotSentOnInvalidSubmit(t *testing.T) {
	var calls int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&calls, 1)
		io.ReadAll(r.Body)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(srv.Close)

	cfg := serverConfig{
		MinFillSeconds:       0,
		EnquiryWebhookURL:    srv.URL,
		EnquiryWebhookSecret: "secret",
	}
	e, store := newTestEcho(t, cfg)
	started := time.Now().Add(-10 * time.Second).UnixMilli()
	body := map[string]any{
		"name": "Ana", "contact": "???", "adults": 2,
		"checkin": "2027-01-10", "checkout": "2027-01-13", "nights": 3,
		"form_started_at": started,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/enquiry", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusUnprocessableEntity, rec.Code)
	require.Empty(t, store.doc.Reservations)
	time.Sleep(100 * time.Millisecond)
	require.Equal(t, int32(0), atomic.LoadInt32(&calls))
}

func TestEnquiryWebhookRequestHeadersAndBody(t *testing.T) {
	var gotSig, gotCT string
	var gotBody []byte
	done := make(chan struct{}, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotSig = r.Header.Get("X-VV-Signature")
		gotCT = r.Header.Get("Content-Type")
		gotBody, _ = io.ReadAll(r.Body)
		close(done)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(srv.Close)

	secret := "signing-secret"
	cfg := serverConfig{EnquiryWebhookURL: srv.URL, EnquiryWebhookSecret: secret}
	enquiryWebhookNow = func() time.Time { return time.Unix(1700000000, 0).UTC() }
	t.Cleanup(func() { enquiryWebhookNow = func() time.Time { return time.Now().UTC() } })
	enquiryWebhookPost = func(req *http.Request) (*http.Response, error) {
		return (&http.Client{Timeout: 5 * time.Second}).Do(req)
	}
	t.Cleanup(func() {
		enquiryWebhookPost = func(req *http.Request) (*http.Response, error) {
			client := &http.Client{Timeout: 5 * time.Second}
			return client.Do(req)
		}
	})

	recv := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	deliverEnquiryWebhook(cfg, "enq_0123456789abcdef", recv)
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("webhook server not called")
	}
	sig := enquiryWebhookSignature(secret, 1700000000, gotBody)
	require.Equal(t, formatEnquiryWebhookSignatureHeader(1700000000, sig), gotSig)
	require.Equal(t, "application/json", gotCT)
}