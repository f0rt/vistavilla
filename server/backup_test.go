package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestBackupOnEachChangeKeepsLastN(t *testing.T) {
	t.Setenv("BACKUP_KEEP", "2")
	e, art, _, store := newAdminTestEcho(t)
	ids := []string{"enq_0000000000000001", "enq_0000000000000002", "enq_0000000000000003"}
	for _, id := range ids {
		require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
			doc.Reservations = append(doc.Reservations, reservation{
				ID: id, Version: 1, Status: "received", TotalEurText: "1",
			})
			return nil
		}))
	}
	entries, err := os.ReadDir(art.backup.dir)
	require.NoError(t, err)
	var files int
	for _, e := range entries {
		if !e.IsDir() {
			files++
		}
	}
	require.LessOrEqual(t, files, 2)
	cookie := loginAdmin(t, e)
	req := adminRequest(http.MethodGet, "/api/admin/backup")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	require.Contains(t, rec.Body.String(), "Last backup:")
	art.backup.setFailNext(true)
	require.NoError(t, store.mutate(func(doc *reservationsDoc) error {
		doc.Reservations[0].Version++
		return nil
	}))
	require.Equal(t, "Last backup failed", art.backup.statusLine())
}