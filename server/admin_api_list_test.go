package main

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestAdminAPIListLowercaseJSONKeys(t *testing.T) {
	e, _, _, store := newReadAPITestEcho(t)
	seedRes(t, store, baseRes("enq_a100000000000001"))
	seedRes(t, store, reservation{
		ID: "enq_a100000000000002", Version: 1, ReceivedAt: time.Now().UTC(),
		Status: "approved", Name: "Other", Checkin: "2027-07-01", Checkout: "2027-07-03",
	})

	rec := apiGET(t, e, "/api/admin/reservations", testReadToken)
	require.Equal(t, http.StatusOK, rec.Code)
	var list []map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &list))
	require.NotEmpty(t, list)
	for _, key := range []string{"id", "status", "name", "checkin", "checkout", "nights", "total_eur_text", "received_at", "age"} {
		_, ok := list[0][key]
		require.True(t, ok, "missing key %q, keys=%v", key, list[0])
	}
	_, hasCap := list[0]["ID"]
	require.False(t, hasCap)
}

func TestAdminAPIListStatusAll(t *testing.T) {
	e, _, _, store := newReadAPITestEcho(t)
	seedRes(t, store, baseRes("enq_b100000000000001"))
	seedRes(t, store, reservation{
		ID: "enq_b100000000000002", Version: 1, ReceivedAt: time.Now().UTC(),
		Status: "approved", Name: "Other", Checkin: "2027-07-01", Checkout: "2027-07-03",
	})

	recNoFilter := apiGET(t, e, "/api/admin/reservations?status=received", testReadToken)
	require.Equal(t, http.StatusOK, recNoFilter.Code)
	var receivedOnly []map[string]any
	require.NoError(t, json.Unmarshal(recNoFilter.Body.Bytes(), &receivedOnly))

	recAll := apiGET(t, e, "/api/admin/reservations?status=all", testReadToken)
	require.Equal(t, http.StatusOK, recAll.Code)
	var all []map[string]any
	require.NoError(t, json.Unmarshal(recAll.Body.Bytes(), &all))
	require.Len(t, all, 2)
	require.Less(t, len(receivedOnly), len(all))
}