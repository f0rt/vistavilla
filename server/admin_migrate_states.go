package main

func migrateReservationStatuses(doc *reservationsDoc) bool {
	changed := false
	for i := range doc.Reservations {
		before := doc.Reservations[i].Status
		doc.Reservations[i].Status = normalizeStoredStatus(doc.Reservations[i].Status)
		if doc.Reservations[i].Status != before {
			changed = true
		}
	}
	return changed
}