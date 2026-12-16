package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/stretchr/testify/require"
)

const testReadToken = "read0123456789012345678901234567"

func newReadAPITestEcho(t *testing.T) (*echo.Echo, *adminRuntime, *fakeMailer, *reservationStore) {
	t.Helper()
	t.Setenv("ADMIN_READ_TOKEN", testReadToken)
	e, art, fake, store := newAdminTestEcho(t)
	art.admin.ReadToken = testReadToken
	return e, art, fake, store
}

func apiGET(t *testing.T, e *echo.Echo, path, bearer string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Host = "admin.test"
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func TestReadTokenListAndGet(t *testing.T) {
	e, _, _, store := newReadAPITestEcho(t)
	id := "enq_f0f0f0f0f0f0f0f0"
	seedRes(t, store, baseRes(id))

	rec := apiGET(t, e, "/api/admin/reservations", testReadToken)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var list []map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &list))
	require.NotEmpty(t, list)
	require.Equal(t, id, list[0]["id"])

	rec = apiGET(t, e, "/api/admin/reservations/"+id, testReadToken)
	require.Equal(t, http.StatusOK, rec.Code)
	var one map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &one))
	require.Equal(t, id, one["id"])
	require.Equal(t, "Guest", one["name"])
}

func TestReadTokenAuthFailures(t *testing.T) {
	e, _, _, store := newReadAPITestEcho(t)
	seedRes(t, store, baseRes("enq_a1a1a1a1a1a1a1a1"))

	for _, tok := range []string{"", "wrong-token"} {
		rec := apiGET(t, e, "/api/admin/reservations", tok)
		require.Equal(t, http.StatusUnauthorized, rec.Code, tok)
		var m map[string]string
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m))
		require.Contains(t, strings.ToLower(m["error"]), "authentication")
	}
}

func TestReadTokenRejectedWhenUnset(t *testing.T) {
	e, art, _, store := newAdminTestEcho(t)
	art.admin.ReadToken = ""
	seedRes(t, store, baseRes("enq_b2b2b2b2b2b2b2b2b"))

	rec := apiGET(t, e, "/api/admin/reservations", testReadToken)
	require.Equal(t, http.StatusUnauthorized, rec.Code)
}

func TestAPITokenDoesNotGrantReadEndpoints(t *testing.T) {
	e, art, store := newAPITestEcho(t)
	art.admin.ReadToken = testReadToken
	seedRes(t, store, baseRes("enq_c3c3c3c3c3c3c3c3"))

	rec := apiGET(t, e, "/api/admin/reservations", testAPIToken)
	require.Equal(t, http.StatusUnauthorized, rec.Code)
}

func TestReadTokenCannotPostState(t *testing.T) {
	e, art, _, store := newReadAPITestEcho(t)
	art.admin.APIToken = testAPIToken
	id := "enq_d4d4d4d4d4d4d4d4"
	seedRes(t, store, reservation{ID: id, Version: 1, ReceivedAt: time.Now().UTC(), Status: "received", Checkin: "2027-06-01", Checkout: "2027-06-03"})

	rec := apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testReadToken, `{"state":"approved"}`)
	require.Equal(t, http.StatusUnauthorized, rec.Code)
	got, _ := store.get(id)
	require.Equal(t, "received", got.Status)
	require.Equal(t, 1, got.Version)
}

func TestReadTokenCannotAccessBackup(t *testing.T) {
	e, _, _, _ := newReadAPITestEcho(t)
	rec := apiGET(t, e, "/api/admin/backup", testReadToken)
	require.Equal(t, http.StatusUnauthorized, rec.Code)
}

func TestSessionStillWorksForReadAPI(t *testing.T) {
	e, _, _, store := newReadAPITestEcho(t)
	seedRes(t, store, baseRes("enq_e5e5e5e5e5e5e5e5"))
	cookie := loginAdmin(t, e)
	req := adminRequest(http.MethodGet, "/api/admin/reservations")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
}

func TestReadAPIWrongHost404(t *testing.T) {
	e, _, _, store := newReadAPITestEcho(t)
	seedRes(t, store, baseRes("enq_f6f6f6f6f6f6f6f6"))
	req := httptest.NewRequest(http.MethodGet, "/api/admin/reservations", nil)
	req.Host = "vistavilla.test"
	req.Header.Set("Authorization", "Bearer "+testReadToken)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Equal(t, http.StatusNotFound, rec.Code)
}

func TestEqualReadAndAPITokenDisablesRead(t *testing.T) {
	t.Setenv("ADMIN_READ_TOKEN", testAPIToken)
	t.Setenv("ADMIN_API_TOKEN", testAPIToken)
	ac := loadAdminConfig()
	require.Empty(t, ac.ReadToken)

	e, art, _, store := newAdminTestEcho(t)
	art.admin.ReadToken = ""
	art.admin.APIToken = testAPIToken
	seedRes(t, store, baseRes("enq_1212121212121212"))

	rec := apiGET(t, e, "/api/admin/reservations", testAPIToken)
	require.Equal(t, http.StatusUnauthorized, rec.Code)
}

func TestReadTokenSkipsProcessDueSends(t *testing.T) {
	e, art, fake, store := newReadAPITestEcho(t)
	id := "enq_1313131313131313"
	r := baseRes(id)
	now := time.Now().UTC()
	r.Pending = &pendingAction{
		Action: "approve", ReplyText: "Hi", ActorEmail: "admin@example.com",
		ConfirmedAt: now, SendAfter: now.Add(-time.Second), Token: "abc", ReplyChannel: "email",
	}
	seedRes(t, store, r)

	rec := apiGET(t, e, "/api/admin/reservations/"+id, testReadToken)
	require.Equal(t, http.StatusOK, rec.Code)
	got, _ := store.get(id)
	require.Equal(t, "received", got.Status)
	require.NotNil(t, got.Pending)
	require.Equal(t, 0, fake.count())
	art.processDueSends(now)
	got, _ = store.get(id)
	require.Equal(t, "approved", got.Status)
}