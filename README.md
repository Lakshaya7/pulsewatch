# PulseWatch — API Health & Incident Monitoring Dashboard

PulseWatch is a full-stack API monitoring and incident triage platform built with **React 19, Vite, Tailwind CSS v4, Recharts, Express 5, Mongoose 9, and MongoDB**. It polls HTTP/HTTPS endpoints on a non-overlapping schedule, tracks latency and uptime history, automatically opens and resolves incidents, persists durable status-change alerts with flap suppression, and dispatches away-from-dashboard webhooks (Discord, Slack, `ntfy.sh`, or generic JSON).

## Key Features

* **Automated Polling Engine (`node-cron` v4):** Single 30-second master tick with `noOverlap: true`, strict `AbortController` timeouts (`1000–15000 ms`), response-body cancellation, and an in-flight `Set` lock preventing manual/cron collisions (`409 Conflict`).
* **Smart Status Classification & Incidents:**
  * `Operational`: expected HTTP status and `< 1500 ms` latency.
  * `Degraded`: slow response (`>= 1500 ms`) or 1–2 consecutive failures.
  * `Down`: 3 consecutive failed checks — automatically opens an `Incident` (`open → investigating → resolved` state machine with post-mortem root-cause notes).
  * Auto-resolves open incidents on recovery and emits accurate wording (`"Probe recovered; still degraded"` when latency stays `>= 1500 ms`).
* **Durable Alert Feed & Away-From-Dashboard Webhooks:**
  * `AlertEvent` collection (30-day TTL index) persists real status transitions across page reloads.
  * Suppresses initial `pending` baseline checks and applies a **10-minute flap cooldown** strictly to repeated `up ↔ degraded` oscillations (atomically tracking `suppressedFlapCount`), while major events (`down`, `recovered`, `recovered_degraded`) always bypass cooldown.
  * Optional opt-in browser desktop notifications (deduplicated per browser via `localStorage`).
  * Zero-dependency server-side publisher (`webhookService.js`) supporting **Discord**, **Slack**, **`ntfy.sh`**, and **generic JSON webhooks** over native IPv4-preferred `node:http`/`node:https` transport (avoiding Node v24 Undici Happy Eyeballs stalls on broken IPv6 routes).
* **MongoDB Aggregation Metrics:** Server-side `$match` / `$group` pipelines calculate 1h–7d uptime percentages, min/avg/max latency, and dashboard KPIs. Raw `CheckLog` documents auto-expire via a single-field **7-day TTL index**.
* **Accessible Control-Room UI:**
  * Lightweight History API router (`useSyncExternalStore`) separating the **`/`** landing page (with an interactive 4-step beginner quick-start guide and copyable public test URLs) from the lazy-loaded **`/dashboard`** chunk.
  * Monitor search & status filters, in-app `ConfirmDialog` (`alertdialog`), unsaved incident note tracking across tab switches (`beforeunload` guard), keyboard focus traps, `aria-pressed`/`aria-selected` semantics, and `prefers-reduced-motion` support.

## Project Structure
```text
pulsewatch/
├── client/                        # React 19 + Vite + Tailwind CSS v4 + Recharts
│   └── src/
│       ├── pages/
│       │   ├── HomePage.jsx       # Control-room landing page + quick-start tutorial
│       │   └── DashboardPage.jsx  # Lazy-loaded operational dashboard & alerts bell
│       ├── utils/router.js        # Lightweight History API router
│       └── App.jsx                # Route switcher + 404 fallback
└── server/                        # Express 5 + Mongoose 9 + Zod 4 + node-cron 4
    ├── src/
    │   ├── config/db.js           # MongoDB connection
    │   ├── models/                # Endpoint, CheckLog (7d TTL), Incident, AlertEvent (30d TTL)
    │   ├── validators/schemas.js  # Zod v4 request validation
    │   ├── middleware/            # Request/ObjectId guards & centralized error handler
    │   ├── services/              # monitorService, metricsService, webhookService
    │   ├── controllers/           # endpointController, incidentController, alertController
    │   ├── routes/                # Express routers
    │   ├── scripts/seed.js        # Realistic demo seed script
    │   ├── app.js                 # Express app (imported cleanly by Supertest)
    │   └── server.js              # Entry point (IPv4-first DNS, poller, graceful shutdown)
    └── tests/                     # Jest + Supertest + mongodb-memory-server suites
```

## Quick Start (Local Development)

### 1. Backend (`server/`)

```bash
cd server
npm install
cp .env.example .env
```
Set `MONGO_URI` (and optionally `ALERT_WEBHOOK_URL` or `NTFY_TOPIC_URL`) in `server/.env`:

```env
PORT=5001
MONGO_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/pulsewatch?retryWrites=true&w=majority
CLIENT_URL=http://localhost:5173
ALERT_WEBHOOK_URL=
NTFY_TOPIC_URL=
WEBHOOK_TIMEOUT_MS=8000
```

> **macOS note:** Defaults to port **`5001`** to avoid AirPlay Receiver on port `5000`.

```bash
npm run seed
npm run dev
```

### 2. Frontend (`client/`)

```bash
cd ../client
npm install
npm run dev
```

Open **`http://localhost:5173`** (Vite proxies `/api` to `http://localhost:5001`).

### 3. Test Webhook Alerts (Optional)

```bash
curl -X POST http://localhost:5001/api/alerts/test-webhook
```
*(Opening this URL in a browser sends `GET`, which safely returns `405 Method Not Allowed`.)*

## REST API Reference

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service uptime and MongoDB connection state |
| `GET` | `/api/endpoints` | List monitors (`?status=up\|down\|degraded\|pending&active=true\|false`) |
| `GET` | `/api/endpoints/summary` | Dashboard KPIs (`?hours=1..168`, default `24`) |
| `GET` | `/api/endpoints/:id` | Single monitor + 20 most recent probe logs |
| `GET` | `/api/endpoints/:id/metrics` | Aggregated uptime, min/avg/max latency, and chart timeline (`?hours=1..168`) |
| `POST` | `/api/endpoints` | Create monitor (Zod v4 validated; `409` on duplicate URL) |
| `POST` | `/api/endpoints/:id/check` | Run an immediate live probe (`409` if already in flight) |
| `PATCH` | `/api/endpoints/:id` | Partial update (pause/resume, URL, interval, timeout, expected status) |
| `DELETE` | `/api/endpoints/:id` | Delete monitor and cascade-delete logs, incidents, and alert events |
| `GET` | `/api/incidents` | List incidents (`?status=open\|investigating\|resolved`) |
| `PATCH` | `/api/incidents/:id` | Transition status (`open → investigating → resolved`) and/or save `rootCauseNotes` |
| `GET` | `/api/alerts` | List durable alerts + `unreadCount` (`?limit=1..100&unreadOnly=true\|false`) |
| `PATCH` | `/api/alerts/:id/read` | Mark one alert event as read |
| `PATCH` | `/api/alerts/read-all` | Mark all unread alert events as read |
| `POST` | `/api/alerts/test-webhook` | Send a synthetic alert to configured server-side channels (`405` on `GET`) |

## Automated Testing & Quality Checks

```bash
# Backend: Jest + Supertest + mongodb-memory-server (isolated, no Atlas writes)
cd server && npm test

# Frontend: ESLint + Vite production build
cd ../client && npm run lint && npm run build
```
## Security & Reliability Notes

* `MONGO_URI`, `ALERT_WEBHOOK_URL`, and `NTFY_TOPIC_URL` stay strictly inside `server/.env` (gitignored) and are never logged or sent to `client/`.
* Discord payloads set `allowed_mentions: { parse: [] }`; `POST /api/alerts/test-webhook` ignores request bodies (preventing SSRF); `ntfy` headers are sanitized to printable ASCII.
* Outbound webhooks use native `node:http`/`node:https` with explicit `family: 4` for hostnames so broken IPv6 routes cannot stall delivery.
* `SIGINT`/`SIGTERM` stops the cron scheduler, drops idle keep-alive sockets immediately, closes open connections, and disconnects Mongoose cleanly.

## AI Workflow Log (`Code0` — `frigga.code0`)

* **Step 5B — React State, Concurrency & Accessibility Review:** Flagged racing metrics/dashboard requests, missing modal ARIA dialog/focus trapping, object-reference refetches, and missing toggle semantics. Fixed with `AbortController`, request-key/request-ID guards, primitive effect deps, focus trapping, and React 19 ESLint cleanups.
* **Step 5C — Day-to-Day UX Audit:** Surfaced missing search, unflagged/ephemeral incident drafts, native `window.confirm`, inconsistent form-modal close policy, and premature empty states. Fixed with search + filters, lifted `notesDraft` + `beforeunload`, `ConfirmDialog`, unsaved-discard prompt, and filter-keyed skeletons.
* **Step 5E — Alert Feed & Notification Design:** Recommended a durable MongoDB-backed alert feed first, opt-in browser notifications on the same event IDs, 10-minute flap cooldown for `up ↔ degraded`, and accurate `"Probe recovered; still degraded"` recovery wording.
