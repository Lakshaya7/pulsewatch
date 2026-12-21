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

### Prerequisites

* **Node.js** `v18+` (developed and tested on **`v24.11.0`**)
* A **MongoDB Atlas** cluster (free M0 tier) or local MongoDB instance

### 1. Clone & Configure Backend (`server/`)

```bash
git clone https://github.com/Lakshaya7/pulsewatch.git
cd pulsewatch/server
npm install
cp .env.example .env
```

Edit **`server/.env`** *(gitignored — never commit real credentials)*:

```env
PORT=5001
MONGO_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/pulsewatch?retryWrites=true&w=majority
CLIENT_URL=http://localhost:5173

# Optional: Server-side away-from-dashboard alerts (keep strictly in server/.env)
ALERT_WEBHOOK_URL=
NTFY_TOPIC_URL=
# Optional override (clamped 1000–15000 ms, defaults to 8000 ms)
WEBHOOK_TIMEOUT_MS=8000
```

> **macOS note:** PulseWatch defaults to port **`5001`** to avoid macOS AirPlay Receiver occupying port `5000`.

### 2. Seed Demo Data & Start the API

```bash
npm run seed
npm run dev
```

Verify health at `http://localhost:5001/api/health`.

### 3. Start the Frontend (`client/`)

In a second terminal tab:

```bash
cd ../client
npm install
npm run dev
```

Open **`http://localhost:5173`** (Vite proxies `/api` requests straight to `http://localhost:5001` during local development).

### 4. Test Away-From-Dashboard Webhooks (Optional)

Configure either `NTFY_TOPIC_URL` (e.g. a private random `https://ntfy.sh/<random-topic>`) or `ALERT_WEBHOOK_URL` (Discord/Slack/generic JSON webhook) in `server/.env`, restart `npm run dev`, and run:

```bash
curl -X POST http://localhost:5001/api/alerts/test-webhook
```

*(Opening that URL in a browser sends `GET`, which safely returns `405 Method Not Allowed`.)*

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
| `DELETE` | `/api/endpoints/:id` | Delete monitor and cascade-delete its logs, incidents, and alert events |
| `GET` | `/api/incidents` | List incidents (`?status=open\|investigating\|resolved`) |
| `PATCH` | `/api/incidents/:id` | Transition status (`open → investigating → resolved`) and/or save `rootCauseNotes` |
| `GET` | `/api/alerts` | List durable alerts + `unreadCount` (`?limit=1..100&unreadOnly=true\|false`) |
| `PATCH` | `/api/alerts/:id/read` | Mark one alert event as read |
| `PATCH` | `/api/alerts/read-all` | Mark all unread alert events as read |
| `POST` | `/api/alerts/test-webhook` | Send a synthetic alert to configured server-side channels (`405` on `GET`) |

## Automated Testing & Quality Checks

### Backend (`server/`)

Runs **Jest + Supertest** against an isolated **`mongodb-memory-server`** and local `127.0.0.1` mock HTTP servers (no external network traffic or Atlas writes):

```bash
cd server
npm test
```

Coverage across 3 suites:

* **`tests/api.test.js`:** `/api/health`, `404`/`400`/`409` error handling, `Endpoint` CRUD & Zod validation, cascade delete, MongoDB `summary`/`metrics` aggregations, `Incident` transition state machine, and `/api/alerts` read endpoints.
* **`tests/monitorAndAlerts.test.js`:** `pending` baseline suppression, 3-failure `down` incident trigger, duplicate-incident guard, fast recovery auto-resolve, slow recovery (`"Probe recovered; still degraded"`), 10-minute `up ↔ degraded` flap cooldown, `AbortController` timeout, and `409` overlapping-check lock.
* **`tests/webhookService.test.js`:** `405`/`400`/`200`/`502` test-webhook responses, real IPv4 transport to `ntfy` and generic JSON receivers, ASCII/CR-LF header sanitization, secret-safe error logging, and clamped `WEBHOOK_TIMEOUT_MS` timeout enforcement.

### Frontend (`client/`)

```bash
cd client
npm run lint
npm run build
```

## Security & Reliability Notes

* **Strictly server-side secrets:** `MONGO_URI`, `ALERT_WEBHOOK_URL`, and `NTFY_TOPIC_URL` live exclusively in `server/.env` (gitignored) and are never exposed to `client/` or printed in logs/responses.
* **Public `ntfy.sh` reminder:** Public topics are readable by anyone who guesses the exact topic name—always use a long, random string.
* **Webhook hardening:** Discord payloads set `allowed_mentions: { parse: [] }` to block accidental `@everyone`/`@here` pings; `POST /api/alerts/test-webhook` never accepts destination URLs from the request body (preventing SSRF); `ntfy` headers are sanitized to printable ASCII.
* **Node v24 IPv6 resilience:** Outbound webhooks use Node's native `node:http`/`node:https` with explicit `family: 4` for hostnames (and `dns.setDefaultResultOrder('ipv4first')` at startup) so broken IPv6 routes cannot stall delivery.
* **Graceful shutdown:** `SIGINT`/`SIGTERM` stops the cron scheduler, drops idle HTTP keep-alive connections immediately, closes open sockets, and disconnects Mongoose cleanly.

## AI Workflow Log (`Code0` — `frigga.code0`)

* **Step 5B — React State, Concurrency & Accessibility Review:** Code0 flagged racing metrics/dashboard requests, missing modal ARIA dialog attributes/focus trapping, object-reference refetching, and missing `aria-pressed`/`aria-selected` toggle states. Added `AbortController` + request-key/request-ID guards, primitive effect dependencies, focus trapping with `Escape` restore, and resolved React 19 `react-hooks/set-state-in-effect` ESLint errors via async-only effect fetches and a keyed form component. Verified with `npm run lint`, `npm run build`, DevTools Network inspection, and keyboard navigation.
* **Step 5C — Day-to-Day UX Audit:** Code0 identified 5 high-impact UX rough edges (missing monitor search, ephemeral/unflagged incident drafts, native `window.confirm`, inconsistent form-modal close policy, and premature empty/loading states). Implemented search + status filters, lifted `notesDraft` state with `beforeunload` warning, an accessible `ConfirmDialog`, unsaved-discard confirmation, and filter-keyed skeletons—zero new npm packages.
* **Step 5E — Alert Feed & Notification Design:** Code0 recommended building a durable MongoDB-backed alert feed first, layering opt-in browser notifications on the same event IDs, adding a 10-minute flap cooldown without hiding outages/recoveries, and wording slow recoveries accurately (`"Probe recovered; still degraded"`). Verified end-to-end manually and in `tests/monitorAndAlerts.test.js`.
* **Steps 2–4 — Additional Schema / API / Poller Reviews:** *(Optional: add your 1–2 line notes here summarizing any Code0 checks you ran on your Mongoose indexes, controllers, and `monitorService.js`.)*
