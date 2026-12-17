# Admin read API

Read-only JSON access to reservations on the **admin host** (same host gate as the panel). HTML routes and write APIs are not available with the read token.

## Authentication

Set `ADMIN_READ_TOKEN` in the environment (must differ from `ADMIN_API_TOKEN`). Send it on each request:

```http
Authorization: Bearer $ADMIN_READ_TOKEN
```

No session cookie or CSRF token is required. When `ADMIN_READ_TOKEN` is unset, these routes accept only an authenticated admin session (unchanged).

## Endpoints

### `GET /api/admin/reservations`

Query: optional `status` (same stored values as the panel; default `received`). Use `status=all` to return every reservation regardless of status.

Returns a JSON array of objects with:

| Field | Description |
|-------|-------------|
| `id` | Reservation id (`enq_…`) |
| `status` | Stored status |
| `name` | Guest name |
| `checkin`, `checkout` | ISO dates |
| `nights` | Night count |
| `total_eur_text` | Quoted total |
| `received_at` | RFC3339 timestamp |
| `age` | Human-readable age since receipt |

Example:

```bash
curl -sS -H "Host: admin.example.test" \
  -H "Authorization: Bearer $ADMIN_READ_TOKEN" \
  "https://admin.example.test/api/admin/reservations?status=received"
```

### `GET /api/admin/reservations/:id`

Returns the full reservation document (same JSON shape as stored for the admin panel), including contact, history, pending actions, and drafts.

Example:

```bash
curl -sS -H "Host: admin.example.test" \
  -H "Authorization: Bearer $ADMIN_READ_TOKEN" \
  "https://admin.example.test/api/admin/reservations/enq_0123456789abcdef"
```

### `GET /api/admin/closed-ranges`

Returns owner-closed date ranges (admin host only):

```json
{
  "ranges": [
    {
      "id": "cr_0123456789abcdef",
      "from": "2027-08-10",
      "to": "2027-08-11",
      "reason": "cleaning",
      "note": "optional private note",
      "closed_by": "admin session",
      "closed_at": "2027-01-15T10:00:00Z",
      "updated_at": "2027-01-16T12:00:00Z"
    }
  ]
}
```

`reason` is one of: `cleaning`, `maintenance`, `owner_use`, `other` (default `other` when omitted on write).

`closed_by` is `"admin session"` or `"api token"` (never a token value). `closed_at` is RFC3339 UTC, set when the range is created. `updated_at` is set when a range is edited via PATCH.

### `GET /api/admin/buffer-conflict-count`

Returns how many unordered pairs of blocking stays violate the one-day gap rule (closed dates are not included):

```json
{ "count": 0 }
```

Example:

```bash
curl -sS -H "Host: admin.example.test" \
  -H "Authorization: Bearer $ADMIN_READ_TOKEN" \
  "https://admin.example.test/api/admin/buffer-conflict-count"
```

## Write APIs (`ADMIN_API_TOKEN` or admin session)

### Closed ranges

- `POST /api/admin/closed-ranges` — body `{"from":"YYYY-MM-DD","to":"YYYY-MM-DD","reason":"other","note":"…"}`. Returns `ranges` and optional `warnings` when the closure touches an approved stay or its gap (not an error). Invalid `reason` → 422. Sets `closed_by` and `closed_at` on create.
- `PATCH /api/admin/closed-ranges/:id` — edit `from`, `to`, `reason`, and `note` (same validation and overlap warnings as POST). Sets `updated_at`. Requires admin session with CSRF or `ADMIN_API_TOKEN`; `ADMIN_READ_TOKEN` receives **403**.
- `DELETE /api/admin/closed-ranges/:id` — remove a whole range.
- `DELETE /api/admin/closed-ranges/:id/days/:date` — remove one day (splits the range when needed).

Session POST/PATCH/DELETE require CSRF like other admin forms; API token writes use `Authorization: Bearer $ADMIN_API_TOKEN` only.

### Reservation state (`POST /api/admin/reservations/:id/state`)

When approving would break the gap rule or include a closed night, the API returns **409** with:

```json
{
  "error": "These dates clash with approved stay(s): Guest name (20.07.2027 - 25.07.2027) (gap day). The earliest possible check-in for this stay length is 27.07.2027. You can still approve with an explicit override from the admin. Overrides are only possible in the admin session.",
  "conflict": {
    "kind": "gap",
    "clashes": [{ "kind": "gap", "with": "Guest name (20.07.2027 - 25.07.2027)" }],
    "earliest_checkin": "2027-07-27",
    "allow_override": true
  }
}
```

Night overlap (`kind`: `overlap`, `allow_override`: false) is hard-blocked on every path; the session confirm form shows no override checkbox.

Gap-only clashes (`kind`: `gap`, `allow_override`: true) may be approved from the admin session with `override_buffer=true` on the confirm form. The reservation stores `approved_buffer_override`, `buffer_override_at`, and `buffer_override_by` (session email).

Closed-night conflicts (`kind`: `closed`) cannot be overridden.

`override_buffer` is **ignored** for API-token callers (still 409). API errors list every clashing stay in `conflict.clashes` with `kind` `overlap` or `gap`. `earliest_checkin` is the first date the same-length stay can book without violating stays, gaps, or closures.

## What the read token cannot do

- `POST`, `PATCH`, or `DELETE` on `/api/admin/closed-ranges` (GET only)
- `POST /api/admin/reservations/:id/state` (use `ADMIN_API_TOKEN` instead)
- `GET /api/admin/backup`
- Any `/admin` HTML page or form POST