# PulseWatch — API Health & Incident Monitoring Dashboard

PulseWatch is a full-stack API monitoring and incident triage platform built with **React 19, Vite, Tailwind CSS v4, Recharts, Express 5, Mongoose 9, and MongoDB**. It polls HTTP/HTTPS endpoints on a non-overlapping schedule, tracks latency and uptime history, automatically opens and resolves incidents, persists durable status-change alerts with flap suppression, and dispatches away-from-dashboard alerts via **`ntfy.sh`** push notifications or generic JSON webhooks.

## Live Demo

* **App (Landing & Tutorial):** [pulsewatch-navy.vercel.app](https://pulsewatch-navy.vercel.app)
* **Live Dashboard:** [pulsewatch-navy.vercel.app/dashboard](https://pulsewatch-navy.vercel.app/dashboard)
* **Backend API Health:** [pulsewatch-api-ub4q.onrender.com/api/health](https://pulsewatch-api-ub4q.onrender.com/api/health)

> **Hosted on free tiers (Vercel + Render + MongoDB Atlas):** Render puts idle Free web services to sleep after 15 minutes without traffic, so the very first request may take ~30–60 seconds to wake up the API and resume the background poller.

## Key Features

* **Automated Polling Engine (`node-cron` v4):** Single 30-second master tick with `noOverlap: true`, strict `AbortController` timeouts (`1000–15000 ms`), response-body cancellation, and an in-flight `Set` lock preventing manual/cron collisions (`409 Conflict`).
* **Smart Status Classification & Incidents:**
  * `Operational`: expected HTTP status and `< 1500 ms` latency.
  * `Degraded`: slow response (`>= 1500 ms`) or 1–2 consecutive failures.
  * `Down`: 3 consecutive failed checks — automatically opens an `Incident` (`open → investigating → resolved` state machine with post-mortem root-cause notes).
  * Auto-resolves open incidents on recovery and emits accurate wording (`"Probe recovered; still degraded"` when latency stays `>= 1500 ms`).
* **Durable Alert Feed & Away-From-Dashboard Alerts:**
  * `AlertEvent` collection (30-day TTL index) persists real status transitions across page reloads.
  * Suppresses initial `pending` baseline checks and applies a **10-minute flap cooldown** strictly to repeated `up ↔ degraded` oscillations (atomically tracking `suppressedFlapCount`), while major events (`down`, `recovered`, `recovered_degraded`) always bypass cooldown.
  * Optional opt-in browser desktop notifications (deduplicated per browser via `localStorage`).
  * Zero-dependency server-side publisher (`webhookService.js`) supporting **`ntfy.sh`** push alerts and **generic JSON webhooks** over native IPv4-preferred `node:http`/`node:https` transport (avoiding Node v24 Undici Happy Eyeballs stalls on broken IPv6 routes).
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

### 4. Test Away-From-Dashboard Alerts (Optional)

Configure either `NTFY_TOPIC_URL` (e.g. a private random `https://ntfy.sh/<random-topic>`) or `ALERT_WEBHOOK_URL` (generic JSON webhook receiver) in `server/.env`, restart `npm run dev`, and run:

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

* **Backend test coverage (3 suites, 25/25 passing):**
  * `tests/api.test.js` — `/api/health`, `404`/`400`/`409` errors, CRUD & Zod validation, cascade delete, MongoDB `summary`/`metrics` aggregations, `Incident` transition state machine, and `/api/alerts` read endpoints.
  * `tests/monitorAndAlerts.test.js` — `pending` baseline suppression, 3-failure `down` incident trigger, duplicate-incident guard, fast recovery auto-resolve, slow recovery (`"Probe recovered; still degraded"`), 10-minute flap cooldown, `AbortController` timeout, and `409` overlapping-check lock.
  * `tests/webhookService.test.js` — `405`/`400`/`200`/`502` test-webhook responses, IPv4 transport to `ntfy` and generic JSON receivers, ASCII/CR-LF header sanitization, secret-safe error logging, and clamped `WEBHOOK_TIMEOUT_MS` timeout enforcement.

## Security & Reliability Notes

* **Strictly server-side secrets:** `MONGO_URI`, `ALERT_WEBHOOK_URL`, and `NTFY_TOPIC_URL` live exclusively in `server/.env` (gitignored) and are never exposed to `client/` or printed in logs/responses.
* **Public `ntfy.sh` reminder:** Public topics are readable by anyone who guesses the exact topic name—always use a long, random string.
* **Webhook hardening:** `POST /api/alerts/test-webhook` never accepts destination URLs from the request body (preventing SSRF); `ntfy` headers are sanitized to printable ASCII (stripping CR/LF and non-ASCII characters); error logs expose only channel names, timings, and HTTP status codes.
* **Node v24 IPv6 resilience:** Outbound webhooks use native `node:http`/`node:https` with explicit `family: 4` for hostnames (and `dns.setDefaultResultOrder('ipv4first')` at startup) so broken IPv6 routes cannot stall delivery.
* **Graceful shutdown:** `SIGINT`/`SIGTERM` stops the cron scheduler, drops idle HTTP keep-alive connections immediately, closes open sockets, and disconnects Mongoose cleanly.

## AI Workflow Log (`Code0` — `frigga.code0`)

* **Step 5B — React State, Concurrency & Accessibility Review:** Flagged racing metrics/dashboard requests, missing modal ARIA dialog/focus trapping, object-reference refetches, and missing toggle semantics. Fixed with `AbortController`, request-key/request-ID guards, primitive effect dependencies, focus trapping, and React 19 ESLint cleanups.
* **Step 5C — Day-to-Day UX Audit:** Surfaced missing search, unflagged/ephemeral incident drafts, native `window.confirm`, inconsistent form-modal close policy, and premature empty states. Fixed with search + filters, lifted `notesDraft` + `beforeunload`, `ConfirmDialog`, unsaved-discard prompt, and filter-keyed skeletons.
* **Step 5E — Alert Feed & Notification Design:** Recommended a durable MongoDB-backed alert feed first, opt-in browser notifications on the same event IDs, 10-minute flap cooldown for `up ↔ degraded`, and accurate `"Probe recovered; still degraded"` recovery wording.

## Screenshots

### Landing Page
PulseWatch landing view with an illustrative Monitor Snapshot preview card, latency threshold trace, and sample incident event.

![PulseWatch Landing Page](docs/screenshots/landing-page.png)

### Quick-Start Guide
Interactive 4-step beginner tutorial covering monitor setup, statuses, test URLs, charts/incidents, and quick FAQs.

![PulseWatch Quick-Start Guide](docs/screenshots/quick-start-guide.png)

### Add New Monitor Modal
Monitor creation dialog for URL, HTTP method, polling interval, expected status code, and AbortController timeout.

![PulseWatch Add New Monitor Modal](docs/screenshots/add-monitor-modal.png)

### Live Dashboard & Alert Feed
Dashboard KPIs, status filters, monitor cards, and installation-wide alert feed showing transitions, desktop alert opt-in, and flap muting.

![PulseWatch Live Dashboard & Alert Feed](docs/screenshots/dashboard-alerts.png)

## AI Development Experience (Code0)

I used the **Code0 VS Code extension** (`frigga.code0`, switched to Copilot mode after the initial session connection message) as a **read-only code reviewer and architecture sounding board** rather than letting it blindly edit files. I independently reviewed each recommendation against the live codebase, decided what fit PulseWatch's scope, implemented the code myself, and verified behavior with Jest/Supertest, ESLint, and Vite production builds.

### Specific Tasks Where Code0 Was Used

1. **React state, race-condition & accessibility review (`client/src/App.jsx`, `client/src/components/EndpointDetailModal.jsx`)**
   - **How it helped:** Flagged stale metrics responses overwriting newer endpoint/window selections, overlapping `loadAll` refresh calls, unnecessary metrics refetches caused by depending on the whole `endpoint` object, missing dialog semantics/focus/Escape handling, unlabeled icon close buttons, and missing `aria-pressed`/tab selection states.
   - **What I independently verified:** Traced the affected `useEffect` hooks and props, verified the metrics-request race guard and accessibility attributes in the updated `client/src/`, and confirmed clean `npm run lint` and `npm run build` runs.
   - **Outcome:** Eliminated stale metrics display on endpoint/window switches and improved keyboard and assistive-tech usability inside the modal.

2. **Day-to-day UX audit across the dashboard (`client/src/`)**
   - **How it helped:** Identified five practical rough edges in daily use: no name/URL search alongside status filters in `App.jsx`, no saved/unsaved state for incident note drafts in `IncidentsView.jsx`, the native `window.confirm` delete prompt, predictable Escape/backdrop/unsaved-edit behavior in `EndpointFormModal.jsx`, and ambiguous loading vs. empty states across `IncidentsView`, the monitor list, and `KpiStrip`.
   - **What I independently verified:** Checked the current component behaviors against those findings to separate quick polish wins from larger UI changes so the app stayed focused and minimal.
   - **Outcome:** Used the prioritized list to guide frontend polish decisions and transparently document remaining UX enhancements.

3. **Landing page & routing architecture (`/` vs. `/dashboard`)**
   - **How it helped:** Designed an SRE-style welcome flow matching the existing dark slate/indigo theme (Tailwind v4, `lucide-react`, inline SVG/CSS pulsing preview card respecting reduced motion, and a 3-step workflow strip) and recommended lazy-loading `/dashboard` so the landing bundle avoids loading Recharts up front, plus adding a production SPA rewrite.
   - **What I independently verified:** Checked the Vite production bundle output (`dist/assets/index-*.js` at `257.55 kB` alongside a separate lazy `DashboardPage-*.js` chunk at `477.34 kB`) and added `vercel.json` so direct `/dashboard` refreshes work cleanly in production.
   - **Outcome:** Faster initial `/` load with clean separation between the landing overview and the live monitoring dashboard.

4. **Zero-login notification & anti-spam architecture (`server/src/services/monitorService.js`, `client/src/pages/DashboardPage.jsx`)**
   - **How it helped:** Proposed starting with a durable server-recorded in-app alert feed on real status transitions, keeping optional webhook targets server-side, suppressing the initial `pending` baseline, applying flap cooldowns on `up <-> degraded` oscillations without hiding `down`/recovery events, and distinguishing slow recoveries with *"Probe recovered; still degraded"*.
   - **What I independently verified:** Implemented the alert feed with `ntfy.sh` and generic JSON webhooks (intentionally omitting Discord/Slack) and verified every transition and edge case in `tests/monitorAndAlerts.test.js` and `tests/webhookService.test.js` (`25/25` tests passing, including slow recovery >= 1500 ms, 10-minute flap cooldown, `AbortController` timeouts, and secret-URL redaction).
   - **Outcome:** Reliable, low-noise alerting without requiring user accounts, logins, or leaking webhook secrets to the browser.

## Known Limitations

- **Render free-tier cold start:** The backend sleeps after about 15 minutes of inactivity, so the first request after a quiet period can take roughly 30–60 seconds to respond.
- **Single-workspace alerting:** Without user accounts/auth, the in-app alert feed and webhook destinations are installation-wide.
- **Ongoing UX polish:** Further refinements from the Code0 UX audit (such as name/URL search, unsaved-note indicators, and an in-app delete confirmation modal) remain good next-iteration candidates.
