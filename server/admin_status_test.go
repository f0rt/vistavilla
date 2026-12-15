package main

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func pinSofia(y int, m time.Month, d, h, min, sec int) time.Time {
	loc := sofiaLoc()
	return time.Date(y, m, d, h, min, sec, 0, loc).UTC()
}

func TestDeriveStayTruthTableClosed(t *testing.T) {
	now := pinSofia(2026, 12, 15, 16, 0, 0)
	cases := []struct {
		status string
		label  string
		class  string
		icon   string
	}{
		{"declined", "Declined", "s7-closed", "circle-x"},
		{"cancelled_guest", "Cancelled by guest", "s7-closed", "ban"},
		{"cancelled_host", "Cancelled by host", "s7-closed", "ban"},
		{"no_show", "No-show", "s7-closed", "user-x"},
	}
	for _, c := range cases {
		sv := deriveStay(reservation{Status: c.status, Checkin: "2027-01-01", Checkout: "2027-01-03"}, now)
		require.Equal(t, c.label, sv.Label, c.status)
		require.Equal(t, c.class, sv.StatusClass, c.status)
		require.Equal(t, c.icon, sv.Icon, c.status)
		require.False(t, sv.StatusOverdue)
	}
}

func TestDeriveStayDepositBeatsCleaningWait(t *testing.T) {
	now := pinSofia(2026, 12, 19, 11, 0, 0)
	r := reservation{
		Status: "approved", Checkin: "2027-01-02", Checkout: "2027-01-04",
		ReceivedAt: pinSofia(2026, 12, 18, 10, 0, 0),
		History: []historyEntry{{At: pinSofia(2026, 12, 18, 10, 0, 0), Action: "received"}, {At: pinSofia(2026, 12, 18, 10, 30, 0), Action: "api_state_set", Actor: "api", Detail: "received → approved"}},
	}
	sv := deriveStay(r, now)
	require.Equal(t, "Awaiting deposit", sv.Label)
	var labels []string
	for _, w := range sv.Waiting {
		labels = append(labels, w.Label)
	}
	require.Contains(t, labels, "Deposit payment")
	require.Contains(t, labels, "Cleaning to be booked")
}

func TestApprovalOverdueBoundary(t *testing.T) {
	loc := sofiaLoc()
	received := time.Date(2026, 12, 15, 10, 0, 0, 0, loc)
	r := reservation{Status: "received", ReceivedAt: received, Checkin: "2027-02-01", Checkout: "2027-02-03"}
	deadline := received.Add(2 * time.Hour)
	sv := deriveStay(r, deadline.Add(-time.Nanosecond))
	require.False(t, sv.StatusOverdue)
	require.Equal(t, "s7-approval", sv.StatusClass)
	sv2 := deriveStay(r, deadline)
	require.True(t, sv2.StatusOverdue)
	require.Contains(t, sv2.Label, "1h")
	require.True(t, sv2.InTodo)
	require.True(t, sv2.InOverdue)
}

func TestEuroDisplay(t *testing.T) {
	require.Equal(t, "€750", euroDisplay("750"))
	require.Equal(t, "€750", euroDisplay("750.00"))
	require.Equal(t, "€1,487.50", euroDisplay("1487.50"))
	require.Equal(t, "€1,487", euroDisplay("1487.00"))
	require.Equal(t, "€0.50", euroDisplay("0.50"))
}

func TestGuestConfirmedShowsAwaitingDeposit(t *testing.T) {
	now := pinSofia(2026, 12, 15, 16, 0, 0)
	r := reservation{Status: "approved", GuestConfirmed: true, Checkin: "2027-03-01", Checkout: "2027-03-04", ReceivedAt: now}
	sv := deriveStay(r, now)
	require.Equal(t, "Awaiting deposit", sv.Label)
	require.NotContains(t, sv.Label, "Confirmed")
}

func TestInHouseUnpaidDeposit(t *testing.T) {
	now := pinSofia(2026, 12, 15, 16, 0, 0)
	r := reservation{Status: "in_house", Checkin: "2026-12-14", Checkout: "2026-12-18"}
	sv := deriveStay(r, now)
	require.Equal(t, "In the house", sv.Label)
	require.Equal(t, "s7-inhouse", sv.StatusClass)
	require.False(t, sv.InTodo)
}

func TestLatenessSamples(t *testing.T) {
	require.Equal(t, "40h", formatLateness(40*time.Hour))
	require.Equal(t, "47h", formatLateness(47*time.Hour))
	require.Equal(t, "2d", formatLateness(48*time.Hour))
	require.Equal(t, "5d", formatLateness(5*24*time.Hour))
}

func TestReplyNotSentOverdueBoundary(t *testing.T) {
	decisionAt := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	r := reservation{
		Status: "approved", DepositPaid: true,
		Checkin: "2027-02-01", Checkout: "2027-02-04",
		Decision: &decisionRecord{At: decisionAt, Delivery: "not_sent"},
	}
	at159 := decisionAt.Add(2*time.Hour - time.Nanosecond)
	sv := deriveStay(r, at159)
	require.False(t, sv.InOverdue, "1h59m before reply deadline not overdue")
	require.True(t, sv.InTodo)
	var reply waitView
	for _, w := range sv.Waiting {
		if w.Key == "reply" {
			reply = w
		}
	}
	require.False(t, reply.ShowAsPill)
	require.Equal(t, "Reply not sent", reply.Label)

	at2h := decisionAt.Add(2 * time.Hour)
	sv2 := deriveStay(r, at2h)
	require.True(t, sv2.InOverdue)
	for _, w := range sv2.Waiting {
		if w.Key == "reply" {
			require.True(t, w.ShowAsPill)
			require.Contains(t, w.Label, "Reply not sent · 1h")
		}
	}
}

func TestDepositPaidReplyNotSentStillShowsCleaningWait(t *testing.T) {
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	r := reservation{
		Status: "approved", DepositPaid: true,
		Checkin: "2026-12-18", Checkout: "2026-12-20",
		ReceivedAt: now,
		History: []historyEntry{
			{At: now, Action: "received"},
			{At: now, Action: "api_state_set", Actor: "api", Detail: "received → approved"},
			{At: now, Action: "deposit_paid", Actor: "api"},
		},
		Decision: &decisionRecord{
			At: time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC), Delivery: "not_sent",
		},
	}
	sv := deriveStay(r, now)
	var labels []string
	for _, w := range sv.Waiting {
		labels = append(labels, w.Label)
	}
	require.Contains(t, labels, "Cleaning to be booked")
}

func TestSortTodoOverdueUsesWorstItemDeadline(t *testing.T) {
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	echo := reservation{
		Status: "approved", Name: "Echo",
		Checkin: "2027-03-26", Checkout: "2027-03-28",
		ReceivedAt: now,
		History:    []historyEntry{{At: now, Action: "received"}, {At: time.Date(2026, 12, 13, 10, 0, 0, 0, time.UTC), Action: "api_state_set", Actor: "api", Detail: "received → approved"}},
		Decision:   &decisionRecord{At: time.Date(2026, 12, 13, 10, 0, 0, 0, time.UTC), Delivery: "not_sent"},
	}
	papa := reservation{
		Status: "approved", Name: "Papa",
		Checkin: "2027-01-15", Checkout: "2027-01-18",
		ReceivedAt: now,
		History:    []historyEntry{{At: now, Action: "received"}, {At: time.Date(2026, 12, 13, 8, 0, 0, 0, time.UTC), Action: "api_state_set", Actor: "api", Detail: "received → approved"}},
	}
	_, dlEcho, okEcho := sortKeyTodoOverdue(echo, now)
	_, dlPapa, okPapa := sortKeyTodoOverdue(papa, now)
	require.True(t, okEcho && okPapa)
	require.True(t, dlEcho.Before(dlPapa), "reply 2d overdue should sort before deposit 7h overdue")
}

func TestTodoVsAllReplyPillPlacement(t *testing.T) {
	now := time.Date(2026, 12, 15, 14, 0, 0, 0, time.UTC)
	r := reservation{
		Status: "approved", DepositPaid: true,
		Checkin: "2027-02-01", Checkout: "2027-02-04",
		Decision: &decisionRecord{
			At: time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC), Delivery: "not_sent",
		},
	}
	sv := deriveStay(r, now)
	pills := buildExtraPills(sv.Waiting)
	require.Len(t, pills, 1)
	quiet := buildWaitRows(sv.Waiting)
	require.Empty(t, quiet)
}