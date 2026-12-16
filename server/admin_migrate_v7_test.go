package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestMigrateV7CleaningBackup(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "reservations.json")
	backupDir := filepath.Join(dir, "backups")
	raw := `{"schema_version":1,"reservations":[{"id":"enq_a","status":"cleaning_notified","history":[]},{"id":"enq_b","status":"cleaned","history":[]}]}`
	require.NoError(t, os.WriteFile(path, []byte(raw), 0o600))
	backup := newBackupManager(backupDir, filepath.Join(dir, "st.json"), 5)
	store := newReservationStore(path, nil)
	store.onPreMigrate = backup.writePreMigrationCopy
	require.NoError(t, store.load())
	require.Equal(t, "completed", normalizeStoredStatus(store.getMust("enq_a").Status))
	require.Equal(t, "completed", normalizeStoredStatus(store.getMust("enq_b").Status))
	require.False(t, store.getMust("enq_a").DepositPaid)
	ents, err := os.ReadDir(backupDir)
	require.NoError(t, err)
	require.Len(t, ents, 1)
	data, err := os.ReadFile(filepath.Join(backupDir, ents[0].Name()))
	require.NoError(t, err)
	require.Equal(t, raw, string(data))
	// second load noop
	require.NoError(t, store.load())
	ents2, _ := os.ReadDir(backupDir)
	require.Len(t, ents2, 1)
}

func TestMigrateV7BackupFailureAborts(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "reservations.json")
	raw := `{"schema_version":1,"reservations":[{"id":"enq_a","status":"cleaned","history":[]}]}`
	require.NoError(t, os.WriteFile(path, []byte(raw), 0o600))
	store := newReservationStore(path, nil)
	store.onPreMigrate = func([]byte) error { return os.ErrPermission }
	err := store.load()
	require.Error(t, err)
	onDisk, _ := os.ReadFile(path)
	require.Equal(t, raw, string(onDisk))
}

func (s *reservationStore) getMust(id string) reservation {
	r, ok := s.get(id)
	if !ok {
		panic(id)
	}
	return r
}

func TestMigrateV7HistoryDetail(t *testing.T) {
	doc := &reservationsDoc{Reservations: []reservation{{ID: "x", Status: "cleaned"}}}
	changed, need := migrateReservationStatuses(doc)
	require.True(t, changed)
	require.True(t, need)
	require.Equal(t, "completed", doc.Reservations[0].Status)
	found := false
	for _, h := range doc.Reservations[0].History {
		if h.Action == "migrate_v7_cleaning" {
			found = true
		}
	}
	require.True(t, found)
}