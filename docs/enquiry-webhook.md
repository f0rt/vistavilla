# Enquiry created webhook

When a guest successfully submits the public enquiry form and the reservation is saved, the server may POST a small JSON notification to an external URL. Admin actions, migrations, imports, and failed submissions do not trigger this webhook.

## Environment variables

Both must be non-empty after trimming whitespace; otherwise the webhook is disabled and a single log line is emitted at startup.

| Variable | Description |
|----------|-------------|
| `ENQUIRY_WEBHOOK_URL` | HTTPS (or HTTP) endpoint that accepts `POST` with a JSON body. |
| `ENQUIRY_WEBHOOK_SECRET` | Shared secret used to sign each request. |

See `.env.example` for placeholder values.

## Request

- **Method:** `POST`
- **Content-Type:** `application/json`
- **Body** (exactly three keys, no personal data):

```json
{"event":"enquiry.created","id":"enq_0123456789abcdef","received_at":"2026-06-01T10:15:30Z"}
```

- `id` is the reservation id (`enq_` + 16 hex chars).
- `received_at` is the enquiry receipt time in UTC (RFC3339).

### Signature header

```
X-VV-Signature: t=<unix-seconds>,v1=<lowercase-hex-hmac>
```

Compute `v1` as HMAC-SHA256 with key `ENQUIRY_WEBHOOK_SECRET` over the byte sequence: decimal `t`, ASCII `.`, then the **raw JSON body bytes** exactly as sent.

Example (pseudocode):

```
message = string(t) + "." + raw_body
v1 = lowercase_hex(hmac_sha256(secret, message))
```

## Verifying a delivery (receiver)

1. Read header `X-VV-Signature` and split `t` and `v1` (comma-separated `key=value` pairs).
2. Reject if `t` is missing or `now_unix - t > 300` (five minutes) to limit replay.
3. Read the raw request body bytes without re-encoding JSON.
4. Recompute HMAC as above and compare `v1` in constant time.
5. Process the JSON only after the signature matches.

## Delivery behavior (sender)

- Fire-and-forget in a background goroutine; the guest response is not delayed.
- 5 second timeout per HTTP attempt.
- One retry after about 2 seconds on network failure or HTTP 5xx; no retry on 4xx.
- Logs include enquiry `id`, HTTP status, and attempt number only (never the secret or full URL).