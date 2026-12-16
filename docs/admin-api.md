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

## What the read token cannot do

- `POST /api/admin/reservations/:id/state` (use `ADMIN_API_TOKEN` instead)
- `GET /api/admin/backup`
- Any `/admin` HTML page or form POST