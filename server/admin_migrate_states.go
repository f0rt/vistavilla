package main

import (
	"fmt"
	"time"
)

func migrateReservationStatuses(doc *reservationsDoc) (changed bool, needV7Backup bool) {
	for i := range doc.Reservations {
		before := doc.Reservations[i].Status
		doc.Reservations[i].Status = normalizeStoredStatus(doc.Reservations[i].Status)
		if doc.Reservations[i].Status != before {
			changed = true
		}
	}
	for i := range doc.Reservations {
		st := doc.Reservations[i].Status
		if st != "cleaning_notified" && st != "cleaned" {
			continue
		}
		needV7Backup = true
		old := st
		doc.Reservations[i].Status = "completed"
		doc.Reservations[i].History = append(doc.Reservations[i].History, historyEntry{
			At:     time.Now().UTC(),
			Action: "migrate_v7_cleaning",
			Actor:  "system",
			Detail: fmt.Sprintf("Migrated stored %s to completed; cleaning is tracked on the arriving stay.", old),
		})
		changed = true
	}
	if needV7Backup {
		doc.SchemaVersion = 2
	}
	return changed, needV7Backup
}