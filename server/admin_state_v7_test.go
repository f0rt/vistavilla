package main

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestStateAPIDepositPaid(t *testing.T) {
	e, art, store := newAPITestEcho(t)
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	art.setNow(now)
	id := "enq_aabbccddaabbcc01"
	seedRes(t, store, reservation{
		ID: id, Version: 1, ReceivedAt: now, Status: "approved",
		Checkin: "2027-04-01", Checkout: "2027-04-04",
		History: []historyEntry{{At: now, Action: "received"}, {At: now, Action: "api_state_set", Actor: "api", Detail: "received → approved"}},
	})
	rec := apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"deposit_paid"}`)
	require.Equal(t, http.StatusOK, rec.Code)
	got, _ := store.get(id)
	require.Equal(t, "approved", got.Status)
	require.True(t, got.DepositPaid)
	require.Equal(t, "deposit_paid", got.History[len(got.History)-1].Action)
	require.Equal(t, "Deposit paid", deriveStay(got, now).Label)
	rec = apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"deposit_paid"}`)
	require.Equal(t, http.StatusConflict, rec.Code)
}

func TestStateAPICleaningEvents(t *testing.T) {
	e, art, store := newAPITestEcho(t)
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	art.setNow(now)
	id := "enq_aabbccddaabbcc02"
	seedRes(t, store, reservation{
		ID: id, Version: 1, ReceivedAt: now, Status: "approved", DepositPaid: true,
		Checkin: "2026-12-20", Checkout: "2026-12-22",
		History: []historyEntry{{At: now, Action: "received"}},
	})
	rec := apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"cleaning_booked"}`)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	rec = apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"cleaning_done"}`)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, "Upcoming", deriveStay(store.getMust(id), now).Label)

	id2 := "enq_aabbccddaabbcc03"
	seedRes(t, store, reservation{ID: id2, Version: 1, ReceivedAt: now, Status: "approved", Checkin: "2027-06-01", Checkout: "2027-06-03"})
	rec = apiPOST(t, e, "/api/admin/reservations/"+id2+"/state", testAPIToken, `{"state":"cleaning_booked"}`)
	require.Equal(t, http.StatusConflict, rec.Code)
}

func TestStateAPINoShowAndCancelGuards(t *testing.T) {
	e, art, store := newAPITestEcho(t)
	now := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	art.setNow(now)
	id := "enq_aabbccddaabbcc04"
	seedRes(t, store, reservation{ID: id, Version: 1, ReceivedAt: now, Status: "upcoming", Checkin: "2026-12-14", Checkout: "2026-12-15"})
	rec := apiPOST(t, e, "/api/admin/reservations/"+id+"/state", testAPIToken, `{"state":"no_show"}`)
	require.Equal(t, http.StatusConflict, rec.Code)

	id2 := "enq_aabbccddaabbcc05"
	seedRes(t, store, reservation{ID: id2, Version: 1, ReceivedAt: now, Status: "upcoming", Checkin: "2026-12-14", Checkout: "2026-12-17"})
	rec = apiPOST(t, e, "/api/admin/reservations/"+id2+"/state", testAPIToken, `{"state":"no_show"}`)
	require.Equal(t, http.StatusOK, rec.Code)

	id3 := "enq_aabbccddaabbcc06"
	seedRes(t, store, reservation{ID: id3, Version: 1, ReceivedAt: now, Status: "approved", Checkin: "2026-12-14", Checkout: "2026-12-18"})
	rec = apiPOST(t, e, "/api/admin/reservations/"+id3+"/state", testAPIToken, `{"state":"cancelled_guest"}`)
	require.Equal(t, http.StatusConflict, rec.Code)
	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
}