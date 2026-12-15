package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

const testAPIToken = "01234567890123456789012345678901"

func newAPITestEcho(t *testing.T) (*echo.Echo, *adminRuntime, *reservationStore) {
	t.Helper()
	t.Setenv("ADMIN_API_TOKEN", testAPIToken)
	e, art, _, store := newAdminTestEcho(t)
	art.admin.APIToken = testAPIToken
	return e, art, store
}

func apiPOST(t *testing.T, e *echo.Echo, path, token, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewBufferString(body))
	req.Host = "admin.test"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func TestStateAPITokenGates(t *testing.T) {
	t.Setenv("ADMIN_API_TOKEN", "")
	e, art, _, store := newAdminTestEcho(t)
	art.admin.APIToken = ""
	seedRes(t, store, reservation{ID: "enq_1111111111111111", Version: 1, ReceivedAt: time.Now().UTC(), Status: "received"})
	rec := apiPOST(t, e, "/api/admin/reservations/enq_1111111111111111/state", testAPIToken, `{"state":"approved"}`)
	require.Equal(t, http.StatusNotFound, rec.Code)

	t.Setenv("ADMIN_API_TOKEN", testAPIToken)
	e2, art2, _, store2 := newAdminTestEcho(t)
	art2.admin.APIToken = testAPIToken
	idOK := "enq_aabbccddaabbccdd"
	seedRes(t, store2, reservation{ID: idOK, Version: 1, ReceivedAt: time.Now().UTC(), Status: "received", Checkin: "2027-06-01", Checkout: "2027-06-03", TotalEurText: "1"})
	got, ok := store2.get(idOK)
	require.True(t, ok)
	require.Equal(t, "received", got.Status)
	rec = apiPOST(t, e2, "/api/admin/reservations/"+idOK+"/state", "", `{"state":"approved"}`)
	require.Equal(t, http.StatusUnauthorized, rec.Code)
	got, _ = store2.get(idOK)
	require.Equal(t, "received", got.Status)
	rec = apiPOST(t, e2, "/api/admin/reservations/"+idOK+"/state", "wrong-token", `{"state":"approved"}`)
	require.Equal(t, http.StatusUnauthorized, rec.Code)
	got, _ = store2.get(idOK)
	require.Equal(t, "received", got.Status)
	rec = apiPOST(t, e2, "/api/admin/reservations/"+idOK+"/state", testAPIToken, `{"state":"approved"}`)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
}

func TestStateAPITransitions(t *testing.T) {
	e, art, store := newAPITestEcho(t)
	now := time.Date(2026, 12, 15, 10, 0, 0, 0, time.UTC)
	art.setNow(now)
	id := "enq_aaaaaaaaaaaaaaaa"
	seedRes(t, store, reservation{ID: id, Version: 1, ReceivedAt: now, Status: "received", Checkin: "2027-08-01", Checkout: "2027-08-05"})

	rec := apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"bogus"}`)
	require.Equal(t, http.StatusBadRequest, rec.Code)

	rec = apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"cleaned"}`)
	require.Equal(t, http.StatusConflict, rec.Code)
	var conflict map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &conflict))
	require.Equal(t, "received", conflict["effective_state"])

	rec = apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"approved","note":"ok"}`)
	require.Equal(t, http.StatusOK, rec.Code)

	seedRes(t, store, reservation{ID: "enq_bbbbbbbbbbbbbbbb", Version: 1, ReceivedAt: now, Status: "approved", Checkin: "2027-08-02", Checkout: "2027-08-04"})
	id2 := "enq_cccccccccccccccc"
	seedRes(t, store, reservation{ID: id2, Version: 1, ReceivedAt: now, Status: "received", Checkin: "2027-08-03", Checkout: "2027-08-06"})
	rec = apiPOST(t, e, "/api/admin/reservations/"+id2+"/state", testAPIToken, `{"state":"approved"}`)
	require.Equal(t, http.StatusConflict, rec.Code)

	rec = apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"declined"}`)
	require.Equal(t, http.StatusConflict, rec.Code)

	rec = apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"received"}`)
	require.Equal(t, http.StatusConflict, rec.Code)
}