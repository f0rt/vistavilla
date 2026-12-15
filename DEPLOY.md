# Vista Villa — container deployment

This replaces the previous `nginx:alpine` container that bind-mounted the repo. The app is a single Go (Echo) binary that serves static files and handles `POST /api/enquiry`.

## Build and run (Docker Compose)

1. Copy `.env.example` to `.env` and set SMTP credentials and enquiry addresses.
2. On the server, restrict the secrets file: **`chmod 600 .env`** and ensure it is **owned by root** (or the user running Docker). **Never commit `.env`** — it is gitignored.

```bash
mkdir -p data
cp .env.example .env
# edit .env with real values
chmod 600 .env
docker compose up --build -d
```

Site: **http://localhost:8090**  
Health: **http://localhost:8090/healthz**

Enquiries append as JSON lines to `./data/enquiries.jsonl` on the host (mapped to `/data` in the container). Email/Telegram delivery runs after a successful log write; delivery errors are logged server-side only and do not change the guest response.

## Build only

```bash
docker build -t vistavilla:latest .
docker run --rm -p 8090:8080 -v "$(pwd)/data:/data" --env-file .env vistavilla:latest
```

## Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `8080` | HTTP listen port inside the container |
| `STATIC_DIR` | `/static` in image | Root for `index.html`, `css/`, `js/`, `img/` |
| `ENQUIRY_LOG_PATH` | `/data/enquiries.jsonl` | Append-only enquiry log |
| `MIN_FILL_SECONDS` | `3` | Minimum time before form submit is accepted |
| `TRUSTED_PROXIES` | *(empty)* | Comma-separated IPs/CIDRs of reverse proxies allowed to set `X-Forwarded-For` for rate limiting. Empty = trust none (use direct peer IP only). **Required behind Caddy:** set to Caddy’s container IP or the subnet of the shared Docker network — not the default `bridge` gateway (`172.17.0.1`), which Docker uses for published ports and must not be trusted. Find Caddy’s address: `docker network inspect <network>`. Prefer a compose network with a fixed subnet and only expose the app to Caddy on that network; avoid publishing `8090` on `0.0.0.0`, or bind `127.0.0.1:8090:8080` if you need host-side debugging. |
| `ENQUIRY_RATE_LIMIT` | `5` | Max enquiries per client IP per 10 minutes (`0` = off) |
| `SMTP_HOST` | `smtp-relay.brevo.com` | SMTP relay (Brevo on port 2525 works on DigitalOcean) |
| `SMTP_PORT` | `2525` | SMTP port; uses **STARTTLS** when the server offers it |
| `SMTP_USER`, `SMTP_PASS` | — | SMTP credentials (required for delivery) |
| `ENQUIRY_TO`, `ENQUIRY_FROM` | — | Enquiry recipients (`ENQUIRY_TO`: bare addresses only, comma-separated) and From header. When `ENQUIRY_FROM` is set, `ENQUIRY_TO` is validated at startup and the process exits on error. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | — | Optional Telegram notification |
| `PROMO_PER_NIGHT_EUR` | `0` (off) | € discount per night (`×` stay nights) for enquiries submitted on or before `PROMO_END` (Europe/Sofia). Default campaign value: `50`. |
| `PROMO_END` | — | Last inclusive promo day (`YYYY-MM-DD`, Europe/Sofia). Example: `2027-01-31`. |
| `PROMO_MIN_NIGHTS` | `2` | Minimum stay nights for the booking promo. |
| `PROMO_MIN_LEAD_DAYS` | `4` | Minimum calendar days between enquiry date and check-in (Europe/Sofia) for the promo to apply. |
| `PROMO_MIN_TOTAL_EUR` | `0` | Minimum pre-promo stay total (after long-stay / code rules) for eligibility. Not exposed to the frontend. |
| `PROMO_STACKS_WITH_CODE` | `true` | When `false`, the fixed promo does not combine with `VISTA10` (still stacks with long-stay discounts). |

**DigitalOcean droplets** block outbound SMTP on ports **25, 465, and 587**. Use a transactional relay on **2525** (default above) or another provider-approved port.

Guest names and other user-derived values are stripped of control characters before they appear in email headers. When the guest leaves a valid email as contact, `Reply-To` is set to that address.

## Jeff — production on port 8090

```bash
cd /path/to/vistavilla
mkdir -p data
cp .env.example .env
# set SMTP_USER/SMTP_PASS (Brevo), ENQUIRY_TO, ENQUIRY_FROM
chmod 600 .env
docker compose up --build -d
```

Compose maps **8090:8080**, mounts **`./data:/data`**, loads **`.env`**, and restarts the container **`unless-stopped`**.