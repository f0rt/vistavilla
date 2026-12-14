# Vista Villa — container deployment

This replaces the previous `nginx:alpine` container that bind-mounted the repo. The app is a single Go (Echo) binary that serves static files and handles `POST /api/enquiry`.

## Build and run (Docker Compose)

```bash
docker compose up --build -d
```

Site: **http://localhost:8090**  
Health: **http://localhost:8090/healthz**

Enquiries append as JSON lines to `./data/enquiries.jsonl` on the host (mapped to `/data` in the container).

## Build only

```bash
docker build -t vistavilla:latest .
docker run --rm -p 8090:8080 -v "$(pwd)/data:/data" vistavilla:latest
```

## Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `8080` | HTTP listen port inside the container |
| `STATIC_DIR` | `/static` in image | Root for `index.html`, `css/`, `js/`, `img/` |
| `ENQUIRY_LOG_PATH` | `/data/enquiries.jsonl` | Append-only enquiry log |
| `MIN_FILL_SECONDS` | `3` | Minimum time before form submit is accepted |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | — | SMTP relay (optional) |
| `ENQUIRY_TO`, `ENQUIRY_FROM` | — | Email recipient and From header (required with SMTP) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | — | Optional Telegram notification |

Delivery failures (email/Telegram) do not fail the guest response as long as the JSONL write succeeds.

## Jeff — production on port 8090

```bash
cd /path/to/vistavilla
mkdir -p data
docker compose up --build -d
```

With email (example):

```bash
export SMTP_HOST=smtp.example.com SMTP_PORT=587 SMTP_USER=... SMTP_PASS=...
export ENQUIRY_TO=... ENQUIRY_FROM=noreply@vistavilla.estate
docker compose up --build -d
```