package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestAtomicWriteReplacesWholeFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "reservations.json")
	initial := `{"schema_version":1,"reservations":[]}` + "\n"
	require.NoError(t, writeAtomic(path, []byte(initial), 0o600))

	badParent := filepath.Join(dir, "blocked")
	require.NoError(t, os.WriteFile(badParent, []byte("x"), 0o444))
	badPath := filepath.Join(badParent, "reservations.json")
	err := writeAtomic(badPath, []byte(`{"x":1}`+"\n"), 0o600)
	require.Error(t, err)
	got, err := os.ReadFile(path)
	require.NoError(t, err)
	require.Equal(t, initial, string(got))

	var many []reservation
	for i := 0; i < 50; i++ {
		many = append(many, reservation{ID: "enq_0000000000000001", Version: 1, Status: "received", TotalEurText: "1", ReceivedAt: time.Now().UTC()})
	}
	store := newReservationStore(path, nil)
	require.NoError(t, store.load())
	require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
		doc.Reservations = many
		return nil
	}))
	require.NoError(t, store.load())
	require.Len(t, store.doc.Reservations, 50)
}

func TestQuotedTotalUnchangedOnApprove(t *testing.T) {
	e, art, fake, store := newAdminTestEcho(t)
	r := reservation{
		ID: "enq_aaaaaaaaaaaaaaaa", Version: 1, ReceivedAt: time.Now().UTC(), Status: "received",
		Name: "Guest", Contact: "guest@example.com", ContactKind: "email",
		Checkin: "2027-02-01", Checkout: "2027-02-04", Nights: 3,
		TotalEurText: "1487.50", Lang: "en", History: []historyEntry{{At: time.Now().UTC(), Action: "received"}},
	}
	require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
		doc.Reservations = append(doc.Reservations, r)
		return nil
	}))
	cookie := loginAdmin(t, e)
	csrf := extractCSRF(t, getAdminHTML(t, e, cookie, "/admin/legacy/reservations/enq_aaaaaaaaaaaaaaaa"))
	replyBody := "Hello — quoted total €1487.50 shown in mail."
	form := "csrf=" + csrf + "&version=1&reply_text=" + urlQueryBody(replyBody) + "&draft_action=approve"
	req := adminRequest(http.MethodPost, "/admin/reservations/enq_aaaaaaaaaaaaaaaa/preview", form)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	csrf = extractCSRF(t, getAdminHTML(t, e, cookie, "/admin/legacy/reservations/enq_aaaaaaaaaaaaaaaa"))
	form = "csrf=" + csrf + "&version=2&draft_action=approve&confirm=primary"
	req = adminRequest(http.MethodPost, "/admin/reservations/enq_aaaaaaaaaaaaaaaa/confirm", form)
	req.AddCookie(cookie)
	e.ServeHTTP(httptest.NewRecorder(), req)
	now := time.Now().UTC().Add(100 * time.Millisecond)
	art.setNow(now)
	art.processDueSends(now)
	got, ok := store.get("enq_aaaaaaaaaaaaaaaa")
	require.True(t, ok)
	require.Equal(t, "1487.50", got.TotalEurText)
	require.Equal(t, 1, fake.count())
	require.Contains(t, fake.last().Body, "1487.50")
}