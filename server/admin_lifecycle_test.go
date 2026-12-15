package main

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func mustSofia(t *testing.T, y int, m time.Month, d int) time.Time {
	t.Helper()
	loc := sofiaLoc()
	return time.Date(y, m, d, 12, 0, 0, 0, loc)
}

func resWithDates(status, checkin, checkout string) reservation {
	return reservation{Status: status, Checkin: checkin, Checkout: checkout}
}

func TestEffectiveStateBoundaries(t *testing.T) {
	ci, co := "2027-03-19", "2027-03-22"
	r := resWithDates("approved", ci, co)

	require.Equal(t, "approved", effectiveState(r, mustSofia(t, 2027, 3, 4)))
	require.Equal(t, "upcoming", effectiveState(r, mustSofia(t, 2027, 3, 5)))
	require.Equal(t, "upcoming", effectiveState(r, mustSofia(t, 2027, 3, 18)))
	require.Equal(t, "in_house", effectiveState(r, mustSofia(t, 2027, 3, 19)))
	require.Equal(t, "in_house", effectiveState(r, mustSofia(t, 2027, 3, 21)))
	require.Equal(t, "completed", effectiveState(r, mustSofia(t, 2027, 3, 22)))
	require.Equal(t, "completed", effectiveState(r, mustSofia(t, 2027, 3, 24)))

	r2 := resWithDates("completed", ci, co)
	require.Equal(t, "completed", effectiveState(r2, mustSofia(t, 2027, 3, 23)))
	require.Equal(t, "completed", effectiveState(r2, mustSofia(t, 2027, 3, 24)))

	r3 := resWithDates("cleaning_notified", ci, co)
	require.Equal(t, "completed", effectiveState(r3, mustSofia(t, 2027, 3, 23)))
	require.Equal(t, "completed", effectiveState(r3, mustSofia(t, 2027, 3, 24)))
}

func TestEffectiveStateSofiaMidnightEdge(t *testing.T) {
	loc := sofiaLoc()
	ci, co := "2027-01-02", "2027-01-06"
	r := resWithDates("approved", ci, co)
	justBefore := time.Date(2026, 12, 18, 23, 30, 0, 0, loc)
	onBoundary := time.Date(2026, 12, 19, 0, 0, 0, 0, loc)
	require.Equal(t, "approved", effectiveState(r, justBefore))
	require.Equal(t, "upcoming", effectiveState(r, onBoundary))
}

func TestMigrateReservationStatusesIdempotent(t *testing.T) {
	doc := &reservationsDoc{Reservations: []reservation{
		{Status: "received"}, {Status: "denied"}, {Status: "approved"}, {Status: "received"},
	}}
	changed, need := migrateReservationStatuses(doc)
	require.True(t, changed)
	require.False(t, need)
	require.Equal(t, "received", doc.Reservations[0].Status)
	require.Equal(t, "declined", doc.Reservations[1].Status)
	changed2, _ := migrateReservationStatuses(doc)
	require.False(t, changed2)
}

func TestAPIAllowedTransitions(t *testing.T) {
	recv := reservation{Status: "received"}
	up := reservation{Status: "upcoming", Checkin: "2027-01-10", Checkout: "2027-01-13"}
	in := reservation{Status: "in_house", Checkin: "2026-12-10", Checkout: "2026-12-14"}
	now := mustSofia(t, 2026, 12, 12)
	for _, to := range []string{"approved", "declined"} {
		require.True(t, apiCanTransition(recv, now, to))
	}
	require.False(t, apiCanTransition(recv, now, "cleaned"))
	require.False(t, apiCanTransition(up, mustSofia(t, 2027, 1, 5), "no_show"))
	require.True(t, apiCanTransition(up, mustSofia(t, 2027, 1, 10), "no_show"))
	require.False(t, apiCanTransition(up, mustSofia(t, 2027, 1, 13), "no_show"))
	require.False(t, apiCanTransition(in, now, "cancelled_guest"))
	require.True(t, apiCanTransition(in, now, "no_show"))
	require.True(t, apiCanTransition(reservation{Status: "declined"}, now, "received"))
}

func TestEffectiveStateClockMatrix(t *testing.T) {
	loc := sofiaLoc()
	at := func(y int, m time.Month, d, h, mi int) time.Time {
		return time.Date(y, m, d, h, mi, 0, 0, loc)
	}
	ci, co := "2027-01-10", "2027-01-13"
	type row struct {
		stored, want string
		now          time.Time
	}
	for _, k := range []row{
		{"approved", "approved", at(2026, 12, 26, 23, 59)},
		{"approved", "upcoming", at(2026, 12, 27, 0, 0)},
		{"approved", "in_house", at(2027, 1, 10, 0, 0)},
		{"approved", "completed", at(2027, 1, 13, 0, 0)},
		{"approved", "completed", at(2027, 1, 15, 0, 0)},
		{"cleaning_notified", "completed", at(2027, 1, 14, 23, 59)},
		{"cleaning_notified", "completed", at(2027, 1, 15, 0, 0)},
	} {
		got := effectiveState(resWithDates(k.stored, ci, co), k.now)
		require.Equal(t, k.want, got, "stored=%s now=%s", k.stored, k.now)
	}
}

func TestOverlapFreesOnCancel(t *testing.T) {
	now := mustSofia(t, 2026, 12, 15)
	doc := &reservationsDoc{Reservations: []reservation{
		{ID: "enq_aaaaaaaaaaaaaaaa", Status: "approved", Checkin: "2027-05-01", Checkout: "2027-05-05"},
		{ID: "enq_bbbbbbbbbbbbbbbb", Status: "cancelled_guest", Checkin: "2027-05-02", Checkout: "2027-05-04"},
	}}
	other, err := overlapBlockingDoc(doc, "enq_cccccccccccccccc", "2027-05-03", "2027-05-06", now)
	require.NoError(t, err)
	require.NotNil(t, other)
	require.Equal(t, "enq_aaaaaaaaaaaaaaaa", other.ID)
	_, err = overlapBlockingDoc(doc, "enq_aaaaaaaaaaaaaaaa", "2027-05-02", "2027-05-04", now)
	require.NoError(t, err)
}