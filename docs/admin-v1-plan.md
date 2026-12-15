# Vista Villa reservations admin v1 — implementation plan

Status: planning only. This document is the build spec. A fresh agent implements it. Do not expand the scope.

Base commit when this plan was written: `77a5b3d` on `main` (`f0rt/vistavilla`). The public site is a Go 1.22 Echo v4 binary (`server/`) that serves static files and `POST /api/enquiry`, `POST /api/newsletter`, `GET /api/promo`, `GET /api/config`, `GET /healthz`. Caddy (outside this repo) reverse-proxies to the container. Compose publishes `8090:8080` and mounts `./data:/data`. Enquiries append to `ENQUIRY_LOG_PATH` (default `/data/enquiries.jsonl`) with no id and no status. Newsletter sign-ups append to the same file as JSON lines with `"type":"newsletter"`.

v1 is a phone-first tool for one or two admins. It is not a calendar, not a checklist, and not an LLM.

## Decisions (do not reopen during the build)

1. **Auth reuse.** `f0rt/web121_v2` was read (`internal/auth/oauth.go`, `internal/auth/auth.go`, `internal/server/handlers_auth.go`, `internal/middleware/auth.go`). Reuse that pattern: authorization-code flow against Google, `state` in an HttpOnly cookie, code exchanged server-side with `client_secret`, identity read from `https://www.googleapis.com/oauth2/v2/userinfo`, session is an HMAC-SHA256 signed cookie (`payload.sig`, base64.RawURLEncoding), `HttpOnly`, `SameSite=Lax`, 30-day TTL. That repo does **not** use PKCE. Do not add PKCE in v1. Do not import that module. Copy the small algorithm into this repo.

   Required deltas, because this task is stricter than River Park:

   - Accept the Google account only when `verified_email` is true. The River Park userinfo struct ignores that field. Decode it and reject `false`.
   - Allowlist is `ADMIN_ALLOWED_EMAILS` only. `internal/auth/auth.go` in web121 hardcodes a personal email constant. Do not copy that constant, any real address, the member store, magic links, dev-login, or the review-token bypass.
   - Do not set a session cookie for an account that fails the allowlist.
   - Add a CSRF token on every admin and auth POST (River Park relies on `SameSite` alone).
   - Cookie names are `vv_admin_session` and `vv_oauth_state`, not `rp_session`.

2. **Where the admin is served.** Same process, same container, host gate in Echo. Caddy still needs its own site block so `admin.vistavilla.estate` has a certificate and is reverse-proxied at all. Echo answers admin and auth paths only when `Host` (port stripped) equals `ADMIN_HOST`. Any other host gets **404**, same as an unknown path. Do not redirect the public host to the admin host. Do not put admin HTML under `STATIC_DIR`.

3. **Storage.** One canonical JSON document, `data/reservations.json`, rewritten atomically. Newsletter lines move to `data/newsletter.jsonl` and stay append-only. `data/enquiries.jsonl` is frozen after a successful migration (renamed, bytes unchanged). New website enquiries are inserted into `reservations.json` and are not appended to the jsonl. Totals are copied as quoted; pricing functions are not called during migration or approval.

4. **Ryan’s draft in v1.** No LLM, no outbound call, no “redo” button. The reply `<textarea>` is prefilled by a plain `text/template` in Go (`server/admin_reply_templates.go`), chosen by the enquiry’s `lang` (`en` or `bg`) and the action (approve or deny). The admin edits it before the confirm step. The label on the field is `Draft template — edit before sending. Not sent.` / `Шаблон — редактирайте преди изпращане. Не е изпратено.`

5. **Undo hold is 10 seconds in production** (`ADMIN_UNDO_HOLD`, default `10s`). Nothing is emailed or marked approved/denied until that instant. A server ticker performs the send; the page does not have to call a second “commit” endpoint. Undo before the deadline clears the pending action and calls the mailer zero times. Tests inject the clock and the hold (for example `50ms`). They must not `time.Sleep` for 10 seconds and must not open a real SMTP connection.

6. **Out of v1.** Cleaning / keys / payment checklist, calendar, manual phone or portal bookings, a second confirmer, reopen or cancel, overlap override, auto-deny of competing new enquiries, deleting records, SMS, LLM calls.

## Non-negotiable rules

- Never put booked or approved dates, nightly price floors, or `PROMO_MIN_TOTAL_EUR` / `MinTotalEur` into any public handler, public JSON, `index.html`, `js/*`, `css/*`, or `sitemap.xml`. The admin API returns stored enquiry fields only. It does not return `bookingPromoConfig`.
- `GET /api/promo` stays the existing `promoPublic` shape: `active`, `perNight`, `until`, `minNights`, `minLeadDays`, `stacksWithCode`. No new keys.
- `GET /api/config` stays `{ "minBookingLeadDays": <int> }` only.
- `POST /api/enquiry` and `POST /api/newsletter` still respond `200 {"ok":true}` or the same 422 shape as today. Do not add an id to the public JSON.
- Guest note and name are data. Render them only through `html/template` (auto-escaped). Do not pass them to any model.
- No real guest email addresses and no real personal email addresses in code, fixtures, tests, or this repo. Use `guest@example.com`, `admin@example.com`, and phone `+359 00 000 000`.
- SMTP sits behind an interface. Tests use a fake. `npm run verify` must not send mail: the verify process clears `SMTP_HOST`.
- Public pricing behaviour stays: 3 nights 14–17 Jan 2027 with the €50/night promo quote **€750**; 7 nights 10–17 Jan 2027 with that promo then −15% quote **€1,487.50**; 2 nights 10–12 Jan 2027 with `VISTA10` and that promo quote **€450**. Do not change `server/pricing.go`, `server/promo.go`, or `js/pricing.js` except if a test proves a bug. v1 should not need to touch them.
- Approving overlapping dates is refused. Check-out day is free, same as `calculateStayPrice`: a stay occupies `[checkin, checkout)`.

## File list

Create:

| Path | Responsibility |
| --- | --- |
| `server/store.go` | Reservation types, load/save, `sync.Mutex`, atomic write, flock |
| `server/store_test.go` | Atomic write, round-trip, quoted total preserved as text |
| `server/migrate.go` | Idempotent jsonl split |
| `server/migrate_test.go` | Migration cases below |
| `server/overlap.go` | Half-open date overlap |
| `server/overlap_test.go` | Table in the acceptance list |
| `server/backup.go` | Timestamped JSON copies, keep last N, status line data |
| `server/backup_test.go` | Keep last N, status after failure |
| `server/admin_auth.go` | Host gate, OAuth, session signer, allowlist, CSRF, noindex |
| `server/admin_auth_test.go` | Cookie flags, allowlist, verified email, CSRF, host 404 |
| `server/admin_http.go` | Page and JSON handlers, decision state machine |
| `server/admin_http_test.go` | List, detail, confirm, undo, send, phone, overlap at confirm |
| `server/admin_mail.go` | `mailSender` interface, production adapter over existing `sendSMTP` |
| `server/admin_reply_templates.go` | EN/BG approve and deny templates |
| `server/adminhtml/signin.html` | Google button |
| `server/adminhtml/denied.html` | Allowlist failure, no session |
| `server/adminhtml/list.html` | To-do list |
| `server/adminhtml/detail.html` | Detail, textarea, action buttons |
| `server/adminhtml/confirm.html` | Full reply text, confirm, undo, delivery result |
| `server/adminhtml/admin.css` | Mobile-first layout |
| `server/admin_static.go` | `//go:embed adminhtml/*` |

`adminhtml` is embedded in the binary. Do not COPY it to `/static` in the Dockerfile. The Dockerfile already copies `server/*.go`; embed works with that. No Dockerfile change unless `go:embed` paths force a layout change — they should not.

Modify:

| Path | Change |
| --- | --- |
| `server/main.go` | Load admin config. Run migration before `e.Start`. Register admin routes **before** the `/*` static catch-all. Start the due-send ticker. Host gate + noindex middleware. |
| `server/enquiry.go` | After a valid enquiry, insert a reservation (new id, status `new`) instead of `appendEnquiryLog`. Keep `deliverEnquiry` to the owners. Public response unchanged. |
| `server/newsletter.go` | Append to `NEWSLETTER_LOG_PATH`, not the enquiry log. |
| `server/enquiry_http_test.go` | Point assertions at the reservation store (see acceptance list). Keep every current status code. |
| `.env.example` | Document the new keys with empty values. No secrets, no real addresses. |
| `DEPLOY.md` | Short “Admin host” section that points here and repeats the ops steps below. Do not duplicate the whole plan. |
| `scripts/verify.mjs` | Add the checks in the acceptance list. Do not weaken existing pricing passes. |

Do not modify `js/*`, `index.html`, `css/styles.css`, `sitemap.xml`, `robots.txt` (the public one), `server/pricing.go`, `server/promo.go`, `server/promo_http.go`, `server/config_http.go`.

## Configuration and startup

Add fields on `serverConfig` (do not log their values):

| Env | Default | Rule |
| --- | --- | --- |
| `ADMIN_HOST` | `admin.vistavilla.estate` | Exact host match, case-insensitive, port stripped |
| `ADMIN_PUBLIC_URL` | `https://` + `ADMIN_HOST` | Used only inside the **owner** enquiry email, one extra line |
| `GOOGLE_CLIENT_ID` | empty | Required to enable real sign-in |
| `GOOGLE_CLIENT_SECRET` | empty | Required to enable real sign-in |
| `SESSION_SECRET` | empty | Required to enable admin. Reject if shorter than 32 bytes |
| `ADMIN_ALLOWED_EMAILS` | empty | Comma-separated. Trim. Compare with `strings.EqualFold`. Empty means nobody |
| `RESERVATIONS_PATH` | `/data/reservations.json` | |
| `NEWSLETTER_LOG_PATH` | `/data/newsletter.jsonl` | |
| `BACKUP_DIR` | `/data/backups` | |
| `BACKUP_KEEP` | `20` | Minimum 1. Invalid values fall back to 20 |
| `ADMIN_UNDO_HOLD` | `10s` | `time.ParseDuration`. Production stays 10s |
| `ADMIN_TEST_LOGIN` | unset | See tests. **Fatal on startup if this is `1` and `GOOGLE_CLIENT_ID` is non-empty** |

Admin is **enabled** only when `SESSION_SECRET` is at least 32 bytes and the allowlist is non-empty and either (`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set) or (`ADMIN_TEST_LOGIN=1` and `GOOGLE_CLIENT_ID` is empty).

If admin is disabled, do **not** exit. The public site must still boot. Log one line: `admin disabled`. Routes that would be admin routes 404 on every host. `npm run verify` today does not set these variables; public checks must keep passing in that mode. The new verify block sets the test-login mode explicitly.

Never put these values in git. They live in the root-owned `chmod 600 .env` that compose already loads via `env_file`.

Owner enquiry email (`formatEnquiryEmail`) gains one trailing line when admin is enabled: `Admin: {ADMIN_PUBLIC_URL}/admin/reservations/{id}`. No other copy change. Delivery failure still does not change the guest’s `{"ok":true}`.

## Data model

`reservations.json` (mode `0600`):

```json
{
  "schema_version": 1,
  "reservations": []
}
```

Each reservation (JSON object, field order does not matter):

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Live: `enq_` + 16 hex chars from `crypto/rand`. Migrated: `enq_` + first 16 hex chars of SHA-256 of the **raw jsonl line** including no extra newline. Stable across reruns |
| `version` | int | Starts at 1. Increment on every mutation. Confirm and undo must send the version they displayed |
| `received_at` | RFC3339 UTC | From the old `received_at`, or `time.Now().UTC()` for new posts |
| `status` | string | `new`, `approved`, or `denied`. Nothing else |
| `name`, `contact`, `note` | string | Trimmed. Note omitted when empty |
| `contact_kind` | string | `email` if `isValidEmail(contact)`, otherwise `phone` |
| `optin` | bool | |
| `checkin`, `checkout` | `YYYY-MM-DD` or empty | Copied. Not rewritten |
| `adults`, `children`, `nights` | int | Copied |
| `promo` | string | The guest’s code, uppercased the same way the enquiry handler stores it today (it stores the trimmed raw string — keep that exact string, do not re-uppercase during migration) |
| `total_eur_text` | string | **Exact** JSON number token from the source line, e.g. `1487.50` or `750`. Never a recomputed quote |
| `pre_promo_total_eur_text` | string | Exact token, omitted if the source omitted it |
| `booking_promo_applied` | bool | |
| `booking_promo_per_night_eur_text` | string | Exact token, omitted if absent |
| `booking_promo_discount_eur_text` | string | Exact token, omitted if absent |
| `lang` | `bg` or `en` | |
| `client_total_mismatch` | bool | Copied. Omitted when false |
| `history` | array | `{ "at", "action", "actor", "detail" }`. `actor` is the session email or empty for `received` |
| `pending` | object or null | Set only during the undo window |
| `decision` | object or null | Set when status leaves `new` |

Do **not** store `ip`.

`pending`:

```json
{
  "action": "approve",
  "reply_text": "full text that will be sent",
  "actor_email": "admin@example.com",
  "confirmed_at": "RFC3339",
  "send_after": "RFC3339",
  "token": "16 byte hex"
}
```

`decision`:

```json
{
  "action": "approve",
  "actor_email": "admin@example.com",
  "at": "RFC3339",
  "reply_channel": "email",
  "delivery": "sent",
  "delivery_detail": "smtp ok",
  "reply_text": "the exact text"
}
```

`reply_channel` is `email` or `phone`. `delivery` is `sent`, `not_sent`, or `not_applicable` (phone). `delivery_detail` is a short sanitized sentence. It must not contain SMTP credentials. On SMTP error, store `smtp: ` plus the error text with any substring equal to `SMTP_PASS` removed.

`history.action` values used in v1: `received`, `draft_saved`, `confirm`, `undo`, `sent`, `not_sent`, `phone_recorded`, `blocked_overlap`.

### Atomic write

`writeAtomic(path string, data []byte, mode os.FileMode) error`:

1. `MkdirAll` the parent at `0750`.
2. Create `path + ".tmp." + random` in the **same** directory (`O_CREATE|O_EXCL`, mode `0600`).
3. Write all bytes, `Sync`, close.
4. `Rename` over `path`.
5. On any error, remove the temp file.

Encode with `encoding/json` and a trailing newline. For `total_eur_text` and the other `*_text` money fields, marshal them as JSON strings. Display and mail format them with the text as stored (prefix `€`). Do not parse-then-`%.2f` if that would change `1487.50` into `1487.5` — print the stored token. If the token is an integer (`750`), display `€750`.

Hold `store.mu` across read-modify-write. Also `syscall.Flock` exclusive on `RESERVATIONS_PATH + ".lock"` for the duration of the write, so a second process cannot interleave. One container is the expected deploy.

### Migration

Run once at startup, before serving, if `enquiries.jsonl` exists and `reservations.json` does **not**.

Algorithm:

1. Read the source file bytes. `sha256` them.
2. Parse line by line. Skip empty lines. Invalid JSON: abort migration, leave the source file in place, leave no `reservations.json`, log the line number, and still serve the **public** site (admin stays disabled for this boot). Do not drop valid lines on the floor by skipping bad ones silently.
3. A line whose JSON has `"type":"newsletter"` is a newsletter row. Every other object is an enquiry. Order is file order.
4. Enquiry → reservation. `id` from the raw line hash as above. `status` = `new`. `version` = 1. Copy fields. Money via `json.Decoder` with `UseNumber()`, and `total_eur_text = number.String()` so the token is preserved. Missing `total_eur` becomes `total_eur_text` = `0` and a history detail `missing total on import` — do not call `quoteStayPricing`.
5. `history` = one `received` event at `received_at`.
6. Write `newsletter.jsonl` with the newsletter lines in order (raw original line + `\n`), mode `0640`. Write `reservations.json` atomically. Write `data/migration-v1.json` atomically: `{ "source_sha256", "enquiry_count", "newsletter_count" }`.
7. `Rename` the source to `enquiries.jsonl.imported`. Do not edit its bytes before the rename (copy to the new name via `Rename` of the original file).
8. Write the first backup from the new `reservations.json`.

Idempotency:

- Second boot: source path is gone, `reservations.json` exists → migration returns immediately.
- If `reservations.json` already exists and `enquiries.jsonl` also exists, do **not** import again. Log `reservations.json present, skip migration`.
- A unit test runs the function twice against a temp dir whose first run’s rename is undone by the test copying `enquiries.jsonl.imported` back, with `reservations.json` deleted, and asserts the same ids and the same `total_eur_text`. A second test runs it twice with `reservations.json` left in place and asserts the newsletter file is not appended to.

Imported rows stay `new`. v1 has no “closed” status. They show on the to-do list with their age so old rows are obvious. Do not invent a fourth status.

### New enquiry write path

`handleEnquiry`, after validation succeeds and the pricing result (if any) is computed **as it is today**:

- Build the reservation from that already-computed result. `total_eur_text` is the server total formatted with two decimals only when the value was just computed (`strconv.FormatFloat(total, 'f', 2, 64)` trimmed of a trailing `.00` is **not** required; two decimals is fine for new rows, e.g. `750.00`). Migration is the path that must preserve an existing token. New rows may use two decimals. Approval must not replace either form.
- Persist, then `go deliverEnquiry(...)`.
- Honeypot and too-fast submissions still return `{"ok":true}` and write nothing. Same as now.

`handleNewsletter` writes only `newsletter.jsonl` (same JSON shape as today: `received_at`, `type`, `email`, `lang`, `ip`).

## Overlap

```go
// staysOverlap reports whether [aIn, aOut) intersects [bIn, bOut).
// Dates are YYYY-MM-DD from parseIsoDate. Checkout is exclusive.
func staysOverlap(aIn, aOut, bIn, bOut string) (bool, error)
```

True iff `aIn < bOut && bIn < aOut` as calendar dates (the instants `parseIsoDate` already returns, UTC midnight). Equal checkout and check-in do **not** overlap.

An approve is blocked when any **other** reservation with `status == "approved"` overlaps. `new` and `denied` do not block. Empty check-in or check-out cannot be approved (button disabled, POST returns 422 with the sentence below). Deny is allowed with or without dates and with or without overlap.

The check runs inside `store.mu`, twice:

1. In `POST .../confirm`, before `pending` is saved.
2. Again inside `processDueSends`, immediately before status changes and before `mailSender.Send`.

If the second check fails, do not send, do not set `approved`, clear `pending`, append history `blocked_overlap`, keep `status=new`. The page says: `NOT sent: these dates now overlap an approved stay. Nothing was emailed.` / `НЕ е изпратено: датите вече се застъпват с одобрен престой. Нищо не е изпратено.`

There is no override flag.

Competing `new` rows: the detail page may show one plain line, `Another new enquiry asks for overlapping dates.` It does not block Approve. Do not auto-deny.

## Decision flow

Statuses move only `new → approved` or `new → denied`, and only from `processDueSends` after the hold. Confirm does not change `status`.

1. Detail page. Textarea prefilled with the template for the enquiry language (default the template to the approve wording; switching is done by submitting the matching button, and the confirm page shows the text that was posted, not a regenerated template). If the admin edited the text, that edit is what is stored.
2. The detail form POSTs to preview. Preview does not send and does not set `pending`. It stores the reply text in memory only if that is simpler — **no**: store it on the reservation as `history` action `draft_saved` is optional. Required behaviour: preview writes `pending_draft` fields on the reservation (`draft_reply`, `draft_action`) without setting `pending` and without changing `status`, increments `version`, redirects to the confirm page. The confirm page reads `draft_reply` from the store. The reply body is never put in a query string.
3. Confirm page shows the **entire** `draft_reply` in a `<pre>` (escaped), the guest name, the dates, the quoted total token, and the channel (`email` or `phone`). Buttons:
   - Email approve: `Approve and send this reply / Одобри и изпрати този отговор`
   - Email deny: `Deny and send this reply / Откажи и изпрати този отговор`
   - Phone approve: `Approve — reply by phone / Одобри — отговор по телефон`
   - Phone deny: `Deny — reply by phone / Откажи — отговор по телефон`
   - Secondary: `Back / Назад` returns to the detail. Nothing is sent.
4. POST confirm checks CSRF, session, `version`, and that `status==new`. Overlap recheck for approve. On success set `pending` with `send_after = now + ADMIN_UNDO_HOLD` and the posted reply text (the confirm form resubmits the text shown on the page, and the server stores that submitted text). Redirect to the same reservation URL with the undo panel.
5. Until `now >= send_after`, the mailer is not called. The panel text is `Sending in {n} s. Nothing has been sent.` / `Изпращане след {n} с. Нищо не е изпратено.` Button: `Undo / Отмени`. POST undo requires CSRF, matching `version`, and matching `pending.token`. It clears `pending`, appends `undo`, increments `version`, sends nothing.
6. `processDueSends(now)` scans reservations with `pending != nil && !now.Before(send_after)`. For each, under the lock: recheck overlap for approve; for `contact_kind=phone`, set status, `decision.delivery=not_applicable`, `decision.delivery_detail=reply by phone`, do not call the mailer; for email, call `mailSender.Send` **once**. Then set `decision` and clear `pending`.
   - SMTP nil error: `delivery=sent`, `delivery_detail=smtp ok`, history `sent`.
   - SMTP error: status **still** becomes `approved` or `denied` (the decision stands, dates are held for an approval), `delivery=not_sent`, `delivery_detail` sanitized, history `not_sent`.
7. The page shows one of:
   - `Sent {HH:MM} to {contact}` / `Изпратено {HH:MM} до {contact}` (Europe/Sofia)
   - `NOT sent: {delivery_detail}` / `НЕ е изпратено: {delivery_detail}`
   - `Reply by phone — nothing was emailed.` / `Отговор по телефон — имейл не е изпращан.`
8. A `<meta http-equiv="refresh" content="2">` on the page while `pending` is set, so the result appears without JavaScript. Undo is a normal form. JavaScript is optional.
9. POST confirm when `status != new` or `pending` is already set: 409, body text `This enquiry was already updated. Nothing was sent. Reload and read it again.` Do not send a second email.
10. POST confirm with a stale `version`: same 409 sentence. Nothing is sent.
11. Approve with missing dates: 422, `Dates are missing, so this cannot be approved.` / `Няма дати и престоят не може да бъде одобрен.`
12. Approve overlap: 409, `These dates overlap an approved stay ({checkin}–{checkout}). Approve is blocked. Deny is still available.` Include the other stay’s dates. The other guest’s email is not required in the error. Name is allowed (admin-only page).
13. Empty reply text on an email contact: 422, `Write the reply before sending.` Phone may confirm with the prefilled text; if the admin clears it, phone confirm is still allowed (nothing is emailed).

`processDueSends` is called from a `time.Ticker` of 1 second started in `main`, and once at the start of confirm and undo so tests that set `now` forward do not wait for the ticker. Tests call `processDueSends` directly and do not start the ticker.

Closing the browser does **not** undo. When the hold elapses the ticker sends. That is intentional: the admin already confirmed. Undo is only the 10 second window.

## Mail interface

```go
type mailSender interface {
    Send(ctx context.Context, to, subject, body string) error
}
```

Production implementation uses the existing `sendSMTP` / `buildPlainEmail` path. One recipient: the guest email. `From` is `ENQUIRY_FROM`. `Reply-To` is the first address in `cfg.EnquiryRecipients` (owners), so the guest’s answer comes back to the owners. Subject, sanitized with the existing `sanitizeMailHeader`:

- `en`: `Vista Villa — your stay {DD.MM.YYYY}–{DD.MM.YYYY}`
- `bg`: `Vista Villa — престоят ви {DD.MM.YYYY}–{DD.MM.YYYY}`

Body is the confirmed reply text, control characters stripped except `\n` and `\t`, maximum 8000 runes (reject on confirm with 422 if longer). Do not call `deliverEnquiry` for the guest reply. Do not add the guest to `ENQUIRY_TO`.

If `SMTP_HOST` or `ENQUIRY_FROM` is empty, `Send` returns an error `smtp not configured`. The state machine records `not_sent`. It does not panic.

Fake in tests:

```go
type fakeMailer struct {
    mu   sync.Mutex
    msgs []fakeMail
    err  error
}
```

Assert `len(msgs)==0` on undo, phone, overlap, and CSRF failure. Assert `len(msgs)==1` and the body equals the confirmed text on the success path.

## Reply templates

String constants, `text/template`, missing key fails the test. Data: `Name`, `Checkin`, `Checkout` (already `DD.MM.YYYY`), `Nights`, `Total` (the stored token).

English approve:

```
Hello {{.Name}},

Your stay at Vista Villa is confirmed.
Dates: {{.Checkin}} – {{.Checkout}} ({{.Nights}} nights).
Quoted total: €{{.Total}}.
```

English deny:

```
Hello {{.Name}},

We cannot confirm {{.Checkin}} – {{.Checkout}} ({{.Nights}} nights).
Quoted total: €{{.Total}}.
```

Bulgarian approve:

```
Здравейте, {{.Name}},

Престоят ви във Vista Villa е потвърден.
Дати: {{.Checkin}} – {{.Checkout}} ({{.Nights}} нощувки).
Оферирана сума: €{{.Total}}.
```

Bulgarian deny:

```
Здравейте, {{.Name}},

Не можем да потвърдим {{.Checkin}} – {{.Checkout}} ({{.Nights}} нощувки).
Оферирана сума: €{{.Total}}.
```

Dates in the template and on screen use `DD.MM.YYYY` plus a short weekday in the list rows (`Fri 08.01.2027`). Storage stays ISO.

## Backup

After every successful mutation of `reservations.json` (create, migration, draft save, confirm, undo, due-send result):

1. Copy the file bytes just written to `BACKUP_DIR/reservations-YYYYMMDDTHHMMSS.mmmZ.json` (UTC timestamp, millisecond precision), via `writeAtomic`, mode `0600`.
2. If more than `BACKUP_KEEP` files match `reservations-*.json`, delete the oldest by name (names sort chronologically) until N remain.
3. Record status in `data/backup_status.json`: `{ "at": RFC3339, "ok": true, "file": "basename" }` or `{ "at", "ok": false, "error": "backup write failed" }`.

If the reservation write succeeded and the backup failed: keep the reservation change, set `ok: false`, and show the failure line. Do not roll back an approval because the copy failed.

Every admin HTML page, including the list, has a line in the header:

- success: `Last backup: {DD.MM.YYYY HH:MM} Europe/Sofia`
- never: `Last backup: none`
- failure: `Last backup failed`

The time is `backup_status.json`’s `at` converted to Europe/Sofia, not the container’s local zone.

## HTTP surface

Register a group that runs, in order: host gate, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`, then auth.

Host gate: if path is `/admin`, `/admin/*`, `/auth`, `/auth/*`, `/api/admin`, `/api/admin/*` and host ≠ `ADMIN_HOST`, return 404 **before** auth. Public host with a valid admin cookie still 404s. Admin host serves **only** those paths plus `GET /healthz` and `GET /robots.txt` (`User-agent: *` / `Disallow: /`). Every other path on the admin host is 404, including `/` and `/api/enquiry`. The public host keeps today’s routes and today’s `robots.txt` from disk.

### Auth routes (admin host, no session)

| Method | Path | Behaviour |
| --- | --- | --- |
| GET | `/auth/login` | HTML. One button `Sign in with Google`, link to `/auth/google`. If Google is not configured (test-login mode), the button is absent and the page says `Google sign-in is not configured.` |
| GET | `/auth/google` | Set `vv_oauth_state` cookie (random 16 bytes hex, Max-Age 600, HttpOnly, SameSite=Lax, Secure when HTTPS). Redirect to `https://accounts.google.com/o/oauth2/v2/auth` with `client_id`, `redirect_uri={ADMIN_PUBLIC_URL}/auth/callback`, `response_type=code`, `scope=openid email profile`, `state`, `prompt=select_account`. |
| GET | `/auth/callback` | Require cookie state equal to query `state` (constant-time). Exchange `code` at `https://oauth2.googleapis.com/token` (`grant_type=authorization_code`, client id, secret, redirect URI). GET userinfo with the access token. Require `verified_email==true` and a non-empty email. Allowlist. On success set `vv_admin_session` and redirect to `/admin`. On allowlist miss or unverified email: **do not set the session cookie**, redirect to `/auth/denied`. On state mismatch: redirect `/auth/login`. |
| GET | `/auth/denied` | `This Google account is not allowed.` No cookie. |
| POST | `/auth/logout` | CSRF. Clear session cookie (`Max-Age=-1`). Redirect `/auth/login`. |
| POST | `/auth/test-login` | Registered only in test-login mode. Form field `email` must be on the allowlist. Sets the same session cookie shape. 404 when the mode is off. |

Redirect URI is exactly `https://admin.vistavilla.estate/auth/callback` when `ADMIN_PUBLIC_URL` is the default. No trailing slash.

Session payload JSON: `email` (lowercased), `name`, `csrf` (32 hex chars from `crypto/rand`), `exp` (unix, now+30 days). Sign with HMAC-SHA256 over the raw base64 payload, key `SESSION_SECRET` bytes. Verify with `hmac.Equal`. Reject bad sig, bad JSON, and `exp` in the past.

Cookie: name `vv_admin_session`, Path `/`, Domain empty (host-only), HttpOnly, SameSite=Lax, Secure when the request is TLS or `X-Forwarded-Proto` is `https`, Max-Age 30 days. Tests over plain HTTP omit Secure so the cookie is stored. Production Caddy is HTTPS, so Secure is set. Do not set `Domain=.vistavilla.estate`.

CSRF: every POST under `/admin` and `/auth/logout` must present form field `csrf` or header `X-CSRF-Token` equal to the session `csrf` (constant-time). Missing or wrong → 403 `Forbidden` and the mailer is not called. GET requests are not CSRF-checked.

Unauthenticated `GET /admin...` or `GET /api/admin...` redirects to `/auth/login` for HTML and returns 401 `{"error":"authentication required"}` for `/api/admin/*`. Wrong host never gets as far as 401; it is 404.

### Admin routes (session required)

| Method | Path | Behaviour |
| --- | --- | --- |
| GET | `/admin` | To-do HTML. Query `status` = `new` (default), `approved`, or `denied`. Anything else redirects to `?status=new`. |
| GET | `/admin/reservations/:id` | Detail HTML, or the undo / result panel when `pending` or `decision` is set. Unknown id → 404. |
| POST | `/admin/reservations/:id/preview` | Save draft, redirect to confirm view (the detail URL with the confirm block). CSRF, version. |
| POST | `/admin/reservations/:id/confirm` | Start the hold. CSRF, version, `action` = `approve` or `deny`. |
| POST | `/admin/reservations/:id/undo` | CSRF, version, `pending_token`. |
| GET | `/api/admin/reservations` | JSON array of list items. Authenticated only. |
| GET | `/api/admin/reservations/:id` | JSON reservation **without** any promo-config floor. Authenticated only. |
| GET | `/api/admin/backup` | `{ "ok", "at", "line" }` where `line` is the same sentence as the HTML. Authenticated only. |

Id pattern: `^enq_[0-9a-f]{16}$`. Anything else 404.

List JSON item: `id`, `status`, `name`, `checkin`, `checkout`, `nights`, `total_eur_text`, `received_at`, `age`. No email address on the list payload (it is on the detail). That keeps a shoulder-surfed list slightly smaller; detail still shows the contact.

Sort: within the selected status, `received_at` **ascending** (longest waiting at the top). The home screen is `?status=new`. The header has three links, in this order, with these exact labels: `New`, `Approved`, `Denied`. The active one is the current filter. Filters live in the URL.

List row, visible text: guest name, `DD.MM.YYYY – DD.MM.YYYY`, `{nights} nights`, `€{total_eur_text}`, and age (`3 h`, `2 d`, or `just now` under 60 seconds). Whole row is one link, min height 48px. Empty state: `Nothing in this list.`

Detail shows, as text: name, contact, whether it is email or phone, note, check-in, check-out, nights, adults, children, promo code (or `No code`), booking-promo lines only when `booking_promo_applied` is true (per-night token, discount token, pre-promo token), quoted total token, opt-in as `Agreed to offers: yes` or `no`, language, mismatch warning `The guest’s screen showed a different total.` when the flag is true, status, history timestamps in Europe/Sofia. Do not render IP. Do not render `MinTotalEur`.

`<meta name="robots" content="noindex, nofollow">` on every admin and auth HTML page. `<meta name="viewport" content="width=device-width, initial-scale=1">`.

Layout: single column, body margin 16px, font size at least 16px, buttons full width, min height 48px, stacked. No icon-only buttons. The confirm `<pre>` wraps (`white-space: pre-wrap`). This is the phone layout; it can be the only layout.

## Public behaviour that must stay

Night count is `checkout - checkin` in calendar days, 1–365, check-out day not a billed night (`server/pricing.go` `calculateStayPrice`). Long-stay 7+ nights is 15% after any per-night promo; `VISTA10` is 10% and only when nights &lt; 7; the fixed per-night promo is applied first (`quoteStayPricing`). Lead time and promo floors stay server-side. `TestPricingScenarios` in `server/pricing_test.go` must still pass without edits to expected numbers.

`newTestEcho` grows a store rooted in `t.TempDir()` but the HTTP assertions for status codes stay. Honeypot still writes zero reservations. `TestValidEnquiryLogs` asserts one reservation with `status=new`, a matching id regex, and `total_eur_text` equal to the server-computed total’s stored token, and asserts the public body is `{"ok":true}` with no `id` key.

## Security notes for the implementer

- Constant-time compares for HMAC, OAuth state, and CSRF.
- `html/template` for all guest strings. CSS is a static embedded file with no guest data.
- Admin JSON encoder uses `SetEscapeHTML(true)`.
- Do not log reservation bodies, cookies, authorization codes, or the session token.
- `SESSION_SECRET` and Google secret are read from the environment only.
- Test-login cannot be combined with a Google client id (startup fatal). Production `.env` must not set `ADMIN_TEST_LOGIN`.
- Rate-limit `GET /auth/google` and `GET /auth/callback` with the existing IP limiter pattern at 20 requests / 10 minutes / IP. Too many → 429 plain text. This limiter is separate from the enquiry limiter.

## Ops steps (Jeff)

Do these on the droplet. Do not commit the resulting files.

1. DNS at GoDaddy, before or with the Caddy change. Add a record for host `admin` on `vistavilla.estate` that points at the **droplet running Caddy**, not at GitHub Pages. If the live apex is an `A` record to that droplet, add `A` / host `admin` / the same IPv4 / TTL 600. If the live site is still the GitHub Pages addresses in `DEPLOYMENT.md` (`185.199.108.153` and the three siblings), do **not** copy those. `admin` must reach Caddy. Wait until `dig +short admin.vistavilla.estate` shows the droplet address.
2. Attach the `vistavilla` container to the existing Caddy docker network. Do **not** publish `8090` on `0.0.0.0`. Prefer removing the public port mapping, or bind `127.0.0.1:8090:8080` only if host debugging is required. Set `TRUSTED_PROXIES` to the Caddy network subnet (see the comment already in `.env.example`), not `172.17.0.1`.
3. Add this Caddy site (the compose service name is `vistavilla`; change the upstream only if the container name on that network differs). `header_up Host {host}` is required so Echo sees `admin.vistavilla.estate`:

   ```
   admin.vistavilla.estate {
       encode gzip
       reverse_proxy vistavilla:8080 {
           header_up Host {host}
           header_up X-Forwarded-Proto {scheme}
           header_up X-Forwarded-For {remote_host}
       }
   }
   ```

4. On the server `.env` (already `chown root:root` and `chmod 600`): set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET` (`openssl rand -base64 32`), `ADMIN_ALLOWED_EMAILS` (the admin Google accounts, comma-separated), and leave `ADMIN_HOST=admin.vistavilla.estate`. Do not set `ADMIN_TEST_LOGIN`. Do not print the file.
5. `docker compose up --build -d` from the app directory. Confirm migration in the logs (`migration enquiry_count=… newsletter_count=…`) or `skip migration` on later boots. Confirm `data/enquiries.jsonl.imported` exists after the first boot that saw a jsonl, and that new sign-ups land in `data/newsletter.jsonl`.
6. Checks: `curl -sI -H 'Host: vistavilla.estate' https://vistavilla.estate/admin` is 404. `curl -sI https://admin.vistavilla.estate/auth/login` is 200 and contains `noindex`. `curl -sI https://admin.vistavilla.estate/` is 404. Public `https://vistavilla.estate/api/config` is still only `minBookingLeadDays`.

Off-box copies of `data/backups/` are not part of v1.

## Google Cloud Console steps (owner)

The River Park app can keep its existing OAuth client. One Web client may list several redirect URIs. Prefer editing that client. Create a new Web client only if that project must not list `vistavilla.estate`.

1. Open [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials) in the project that owns the River Park client.
2. Open that OAuth 2.0 Client ID (type **Web application**).
3. **Authorized JavaScript origins.** Add `https://admin.vistavilla.estate`. Leave the existing River Park origins in place. No trailing slash.
4. **Authorized redirect URIs.** Add exactly `https://admin.vistavilla.estate/auth/callback`. No trailing slash, no `www`, no `http://`.
5. OAuth consent screen: scopes only `openid`, `email`, and `profile`. If publishing status is **Testing**, add each admin Google account under **Test users**. A normal Google account has `verified_email=true`; a workspace account that Google marks unverified will be rejected by the server on purpose.
6. Copy the client id and client secret into the server `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Do not paste them into chat, GitHub, or this repository.

If a new client is created instead, name it `Vista Villa reservations admin`, set the origin and redirect URI above, and put **that** client’s id and secret in `.env`. Do not commit either value.

## Acceptance tests

Run from the repo:

```bash
cd server && go test ./...
cd .. && npm run verify
```

Both must pass. Fixtures use `guest@example.com`, `other@example.com`, `admin@example.com`, and `+359 00 000 000` only.

Helper the tests should share: build an Echo with `newTestEcho` extended so admin tests can call `newAdminTestEcho(t)` which sets `ADMIN_HOST=admin.test`, a 32-byte `SESSION_SECRET`, allowlist `admin@example.com`, `ADMIN_TEST_LOGIN` mode, `ADMIN_UNDO_HOLD=50ms`, a temp data dir, and a `fakeMailer`. Requests that should hit admin set `req.Host = "admin.test"`. Requests that should prove the public host leave `Host` as `example.com` or `vistavilla.test`.

### Go — migration, store, totals

`TestMigrateSeparatesNewsletterAndPreservesTotalToken`

- Fixture jsonl (two lines). Line 1: an enquiry object with `"total_eur":1487.50` and `"pre_promo_total_eur":1750` and no `"type"`. Line 2: `{"type":"newsletter","email":"guest@example.com","lang":"bg","received_at":"2026-01-01T00:00:00Z"}`.
- After migrate: one reservation, `total_eur_text=="1487.50"`, `pre_promo_total_eur_text=="1750"`, `status=="new"`, id matches `^enq_[0-9a-f]{16}$`.
- `newsletter.jsonl` contains one line with `"type":"newsletter"` and does not contain `1487.50`.
- `reservations.json` does not contain the key `ip` and does not contain `PROMO_MIN_TOTAL`.
- Source file has been renamed to `enquiries.jsonl.imported` and its bytes equal the fixture.

`TestMigrateIsIdempotent`

- Run migration, record ids and newsletter bytes, restore the jsonl and delete `reservations.json`, run again: same ids, same `total_eur_text`.
- Run migration once and run it again without deleting `reservations.json`: newsletter file length unchanged, reservation count unchanged.

`TestMigrateDoesNotCallPricing`

- Enquiry line with `total_eur` = `1` and dates that would quote €750 under the promo. After migrate, `total_eur_text` is `1`. (Assert by the stored token; do not compare to `quoteStayPricing`.)

`TestAtomicWriteReplacesWholeFile`

- Start from a valid `reservations.json`. Make `writeAtomic` fail halfway by pointing the directory at a read-only parent after the initial create — or, simpler and deterministic: a test double of the writer is not required if the test uses a canceled context. Required assertion: when `Rename` is not reached (simulate by making the destination directory a file path’s parent missing and unwritable), the previous `reservations.json` bytes are unchanged and no leftover `*.tmp.*` remains in a writable directory case. Writable success case: readers never observe a truncated file (write a large payload, read it back, JSON valid, reservation count matches).

`TestQuotedTotalUnchangedOnApprove`

- Seed a reservation `total_eur_text` = `1487.50`, email contact `guest@example.com`, dates with no overlap.
- Run preview, confirm, advance the clock past the hold, `processDueSends`.
- Read the file: `total_eur_text` is still `1487.50`. `fakeMailer` was called once. Body contains `1487.50`.

### Go — overlap

`TestStaysOverlapTable` table:

| Name | A in | A out | B in | B out | Overlap |
| --- | --- | --- | --- | --- | --- |
| checkout day is free | 2027-01-10 | 2027-01-13 | 2027-01-13 | 2027-01-16 | false |
| touches at check-in boundary | 2027-01-10 | 2027-01-13 | 2027-01-08 | 2027-01-10 | false |
| one night overlap | 2027-01-10 | 2027-01-13 | 2027-01-12 | 2027-01-15 | true |
| identical range | 2027-01-10 | 2027-01-13 | 2027-01-10 | 2027-01-13 | true |
| contained | 2027-01-10 | 2027-01-13 | 2027-01-11 | 2027-01-12 | true |
| adjacent one night | 2027-01-10 | 2027-01-11 | 2027-01-11 | 2027-01-12 | false |

`TestApproveBlockedWhenOverlapRecheckedAtConfirm`

- Seed approved stay 2027-01-10 → 2027-01-13.
- POST confirm approve for a `new` stay 2027-01-12 → 2027-01-15 with a valid session.
- Response 409, body contains `overlap` and `Approve is blocked`.
- `fakeMailer` has zero messages. Status of the new row is still `new`. No `pending`.

`TestOverlapRecheckedAgainBeforeSend`

- Both rows `new` and overlapping. Confirm approve on A (pending set, mailer empty). Directly set B to `approved` in the store (simulates the other admin’s hold completing first). Advance time. `processDueSends`.
- A is still `new`, history contains `blocked_overlap`, mailer empty.

`TestDenyDoesNotBlockDates`

- Denied stay and a new stay on the same dates. Approve of the new stay reaches `pending`, then after the hold becomes `approved`, mailer called once.

`TestNewDoesNotBlockDates`

- Two `new` stays, same dates. Approving the first succeeds. The second then gets 409 on confirm.

### Go — auth and host

`TestAdminRoutes404OnPublicHost`

- `GET /admin`, `GET /auth/login`, `GET /api/admin/reservations` with `Host: vistavilla.test` → 404 even when the request carries a valid session cookie.

`TestAdminHostDoesNotServePublicSite`

- `GET /` and `GET /api/config` with `Host: admin.test` → 404.
- `GET /healthz` with `Host: admin.test` → 204.

`TestAdminAPIRequiresSession`

- `GET /api/admin/reservations` on `admin.test` without a cookie → 401 JSON `authentication required`.
- With a test-login cookie for `admin@example.com` → 200 and a JSON array.

`TestAllowlistRejectsUnknownAndUnverified`

- Pure function or handler-level test with a fake Google userinfo `httptest.Server`: `verified_email:false` for `admin@example.com` → redirect to `/auth/denied`, response `Set-Cookie` does not contain `vv_admin_session=`.
- `verified_email:true` for `stranger@example.com` → same.
- `verified_email:true` for `Admin@Example.com` (different case) → session cookie set.
- No HTTP call to `accounts.google.com` or `googleapis.com` in the success path of this test (the token and userinfo URLs point at the fake server). The production code paths keep the real URLs; the test injects the base URL.

`TestOAuthStateMismatch`

- Callback with a missing or different `state` cookie → redirect `/auth/login`, no session cookie.

`TestCSRFRequiredOnPost`

- Authenticated POST confirm without `csrf` → 403. Mailer empty. Status still `new`.
- POST with the session token’s csrf → proceeds to `pending` (use a non-overlapping email reservation).

`TestSessionCookieFlags`

- Over HTTP test server: cookie `vv_admin_session` is HttpOnly, SameSite=Lax, and Secure is false.
- A request with `X-Forwarded-Proto: https` and a trusted proxy configuration that the handler already treats as HTTPS: Secure is true. If the test harness does not mark the proxy trusted, set Secure from `X-Forwarded-Proto` only when `TRUSTED_PROXIES` contains the peer. Document the assertion the code actually implements and test that: **Secure is set only if `c.IsTLS()` or (`X-Forwarded-Proto==https` and the peer is a trusted proxy).** An untrusted peer sending `X-Forwarded-Proto: https` does not get a Secure cookie and does not get a session (redirect them to the https public URL instead of setting an insecure cookie). Add `TestSecureCookieIgnoredFromUntrustedProxy` for that.

`TestNoindexHeader`

- `GET /auth/login` and `GET /admin` on the admin host include `X-Robots-Tag: noindex, nofollow` and the HTML contains `name="robots"` / `noindex`.

### Go — send, undo, phone, list

`TestConfirmThenUndoSendsNothing`

- Email reservation, confirm, assert `pending != nil` and mailer empty and status `new`.
- Undo immediately. `pending` nil, status `new`, mailer empty, history has `undo`.
- Advance the clock past the original `send_after` and call `processDueSends`. Mailer still empty.

`TestHoldThenSendRecordsSMTPOK`

- Confirm, do not undo, set now to `send_after`, `processDueSends`.
- Status `approved`, `decision.delivery=="sent"`, `decision.reply_text` equals the confirmed body, mailer count 1, `To` is `guest@example.com`.
- HTML GET of the detail contains `Sent` and the contact, and contains `Approve and send this reply` only on the confirm view **before** send (this test checks the result page, which must contain `Sent` and must not contain a second send button).

`TestSMTPFailureRecordsNotSent`

- `fakeMailer.err = errors.New("dial refused")`.
- After the hold, status is `approved`, `delivery=="not_sent"`, detail contains `dial refused`, HTML contains `NOT sent`.
- Mailer was called once (no retry loop in v1).

`TestPhoneOnlySendsNothing`

- Contact `+359 00 000 000`, `contact_kind` `phone`.
- Detail HTML contains `Approve — reply by phone / Одобри — отговор по телефон` and `Deny — reply by phone / Откажи — отговор по телефон`.
- Confirm approve, advance, `processDueSends`.
- Status `approved`, `delivery=="not_applicable"`, mailer count 0.
- HTML contains `Reply by phone — nothing was emailed.`

`TestButtonsUseExactBilingualLabels`

- Email detail HTML contains both full strings `Approve and send this reply / Одобри и изпрати този отговор` and `Deny and send this reply / Откажи и изпрати този отговор`.

`TestConfirmPageShowsFullReply`

- Preview with a reply body that includes a unique sentence `UNIQUE-REPLY-SENTENCE`.
- Confirm GET HTML contains that sentence inside the preview element, and contains the guest name.

`TestListNewFirstAndFilters`

- Three reservations: `new` received earlier, `new` received later, `approved`.
- `GET /admin` (no query) lists both new names and not the approved name, earlier `received_at` first (assert index of the older name &lt; index of the newer name).
- `GET /admin?status=approved` shows the approved name and not the new names.
- `GET /admin?status=denied` body contains `Nothing in this list.`
- Each new row’s HTML contains the name, the night count, and the total token.

`TestBackupOnEachChangeKeepsLastN`

- `BACKUP_KEEP=2`. Create three reservations through the store API (three mutations).
- Backup dir has 2 files. `GET /api/admin/backup` `line` starts with `Last backup:` and is not `Last backup: none`.
- Force the next backup to fail (backup dir replaced with a file). Mutation still saved. Status line is `Last backup failed`.

`TestPublicEnquiryResponseHasNoIDAndNoAdminData`

- POST `/api/enquiry` on the public host with the same shape as `TestValidEnquiryLogs`.
- Body equals `{"ok":true}` (no extra keys). A reservation exists in the store.
- `GET /api/promo` and `GET /api/config` bodies do not contain the reservation check-in, the guest email, `PROMO_MIN_TOTAL`, or `minTotal`.

`TestNewsletterFileIsSeparate`

- POST `/api/newsletter` with `guest@example.com`.
- That address is in `newsletter.jsonl` and there is no new reservation.

`TestPricingRegressionLocked`

- Do not replace `TestPricingScenarios`. Add this test next to it, with promo config `PerNightEur=50`, `EndDateISO=2027-01-31`, `MinNights=2`, `MinLeadDays=4`, `MinTotalEur=0`, `StacksWithCode=true`, `bookingTime` = 2026-12-15 12:00 Europe/Sofia.
- `quoteStayPricing("2027-01-14","2027-01-17","", …)` grand total 750.
- `quoteStayPricing("2027-01-10","2027-01-17","", …)` grand total 1487.50.
- `quoteStayPricing("2027-01-10","2027-01-12","VISTA10", …)` grand total 450.
- This test calls pricing. Migration and approve tests must not.

`TestGuestNoteIsEscaped`

- Note is `<script>alert(1)</script>`. Detail HTML contains `&lt;script&gt;` and does not contain a raw `<script>alert`.

### `npm run verify` checks

Keep every existing `pass(...)` line, in particular:

- `Booking promo grand total €750 (€900 − €150 per-night promo)` for dates `2027-01-14` → `2027-01-17` under `mockPromoActive` (`perNight: 50`).
- `7 nights Jan: per-night promo before −15% → €1 487,50` for `2027-01-10` → `2027-01-17`.
- `2 nights + VISTA10 + per-night promo → €450` for `2027-01-10` → `2027-01-12` with code `VISTA10`.

The verify server spawn must set `SMTP_HOST` to empty (override the inherited environment) so a mistake cannot send mail. It must also set, only for the new admin block (the public checks can run with admin disabled; simplest is to set these for the whole verify process, since public behaviour must not change when admin test mode is on):

- `ADMIN_TEST_LOGIN=1`
- `ADMIN_HOST=admin.test`
- `SESSION_SECRET` a fixed 32+ character test string committed in `verify.mjs` (it is not a production secret)
- `ADMIN_ALLOWED_EMAILS=admin@example.com`
- `ADMIN_UNDO_HOLD=200ms`
- `GOOGLE_CLIENT_ID` unset
- `RESERVATIONS_PATH`, `NEWSLETTER_LOG_PATH`, `BACKUP_DIR` under a temp dir

Add these checks. Fail the script the same way existing checks fail:

1. `GET {base}/admin` with the default host returns 404.
2. `GET {base}/api/admin/reservations` with the default host returns 404.
3. `GET {base}/auth/login` with the default host returns 404.
4. `GET {base}/api/config` JSON has only the key `minBookingLeadDays`.
5. `GET {base}/api/promo` JSON keys are a subset of `active`, `perNight`, `until`, `minNights`, `minLeadDays`, `stacksWithCode`. The raw text does not include `minTotal` or `PROMO_MIN_TOTAL`.
6. `GET {base}/` and `GET {base}/js/pricing.js` and `GET {base}/js/app.js` do not include `PROMO_MIN_TOTAL_EUR`.
7. With header `Host: admin.test`, `GET /auth/login` returns 200, `X-Robots-Tag` contains `noindex`, body contains `noindex`. `POST /auth/test-login` with `email=admin@example.com` returns a `vv_admin_session` cookie. A second request `GET /admin` with that cookie and `Host: admin.test` returns 200 and body contains `Last backup:` and `New`.
8. POST a public enquiry (existing verify style: `MIN_FILL_SECONDS=0`) for `Guest Example`, `guest@example.com`, check-in/out a free range, adults 2. Public response body is exactly `{"ok":true}`. Then `GET /admin?status=new` with the session and `Host: admin.test` contains `Guest Example` and does **not** contain that guest’s email on the list (email is detail-only). Open the detail URL from the list href. Body contains `guest@example.com`, the total token, and `Approve and send this reply / Одобри и изпрати този отговор`.
9. Submit the preview and confirm forms (parse the csrf hidden input; do not hardcode it). Immediately POST undo. Then wait 500ms and reload. Body contains neither `Sent` nor a successful send. `delivery` on `GET /api/admin/reservations/{id}` is absent or the status is still `new`.
10. A second enquiry, phone `+359 00 000 000`. Confirm the phone approve button text. Confirm and wait 500ms. Body contains `Reply by phone — nothing was emailed.` Status JSON is `approved` and `delivery` is `not_applicable`.
11. Seed is not available from Node. Overlap check: create two email enquiries for the same dates via the public API, approve the first through the forms and wait 500ms, then confirm-approve the second. The response or the following HTML contains `Approve is blocked`. The second reservation’s status JSON is `new`.
12. Screenshot, width 390, height 844: the `?status=new` list and the confirm page (before the final POST) saved under `/opt/cursor/artifacts/` as `admin-list-390.png` and `admin-confirm-390.png`. These are for the PR description. The script fails if either file is missing or smaller than 5KB.
13. `GET {base}/admin` after those private rows exist still returns 404 on the public host, and the 404 body does not contain `guest@example.com`.

Do not point Playwright at `https://admin.vistavilla.estate`. Do not use a live Google account.

## Suggested build order

1. `writeAtomic`, store, migration tests. Wire enquiry and newsletter. Public HTTP tests green.
2. Overlap unit tests, then the confirm-time check.
3. Session, host gate, CSRF, noindex. No Google network in tests (fake token server).
4. Templates, list, detail, confirm, undo, `processDueSends`, fake mailer tests.
5. Backup line.
6. `.env.example` and the short `DEPLOY.md` pointer.
7. `npm run verify` additions, then the full `go test` and `npm run verify`.

## Definition of done

- `cd server && go test ./...` passes, including every test named in this document.
- `npm run verify` passes, including the three existing money lines (€750, €1,487.50, €450) and the new admin checks.
- Public handlers and static JS do not grow fields.
- No Google client secret, no `SESSION_SECRET` of production, and no real person’s email in the diff.
- Phone-width screenshots exist as verify artifacts.
- A PR describes the ops and Google Console steps by linking to this file. Do not merge until the owner says so in their own words.
