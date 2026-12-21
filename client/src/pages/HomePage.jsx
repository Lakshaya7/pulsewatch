import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  PlusCircle,
  Radio,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';

// Keep Cmd/Ctrl/Shift/middle-click opening in a new tab naturally
const shouldHandleLinkClick = (e) =>
  !e.defaultPrevented &&
  e.button === 0 &&
  !e.metaKey &&
  !e.altKey &&
  !e.ctrlKey &&
  !e.shiftKey;

const PREVIEW_ROWS = [
  {
    name: 'Payments API',
    meta: 'GET • /health',
    status: 'Operational',
    latency: '142 ms',
    dotClass: 'bg-emerald-400',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  {
    name: 'Search Index',
    meta: 'GET • /ready',
    status: 'Degraded',
    latency: '1840 ms',
    dotClass: 'bg-amber-400',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  {
    name: 'Webhook Worker',
    meta: 'GET • /status',
    status: 'Down',
    latency: '5000 ms',
    dotClass: 'bg-rose-400',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
];

const STEPS = [
  {
    number: '01',
    title: 'Add an endpoint',
    description:
      'Set a target HTTP/HTTPS URL, method (GET or HEAD), expected status code, check interval, and timeout.',
    icon: PlusCircle,
  },
  {
    number: '02',
    title: 'PulseWatch polls it',
    description:
      'A non-overlapping background scheduler probes your API, records latency history, and retains 7 days of logs.',
    icon: Radio,
  },
  {
    number: '03',
    title: 'Investigate incidents',
    description:
      'Three consecutive failures open an incident automatically. Track status, log root-cause notes, and verify recovery.',
    icon: ShieldAlert,
  },
];

const TUTORIAL_LESSONS = [
  {
    id: 'add',
    step: '1',
    shortLabel: 'Add an API',
    title: 'Fill in your first monitor in under a minute',
    intro:
      'Inside the dashboard, click Add Monitor and tell PulseWatch which URL to check and what a healthy reply looks like.',
  },
  {
    id: 'statuses',
    step: '2',
    shortLabel: 'Read statuses',
    title: 'What every status badge means at a glance',
    intro:
      'PulseWatch combines HTTP status code, response speed, and failure count into five simple status badges.',
  },
  {
    id: 'sandbox',
    step: '3',
    shortLabel: 'Try test URLs',
    title: 'Practice safely with real public test endpoints',
    intro:
      'No API of your own yet? Copy any free, no-key URL below and add it on /dashboard to see each status color in action.',
  },
  {
    id: 'triage',
    step: '4',
    shortLabel: 'Charts & incidents',
    title: 'Check response speed and resolve outages',
    intro:
      'Once checks start rolling in, use the Metrics popup to inspect trends and the Incidents tab to document what went wrong.',
  },
];

const FORM_FIELD_GUIDE = [
  {
    field: 'Target URL',
    example: 'https://www.githubstatus.com/api/v2/status.json',
    tip: 'Any public http:// or https:// web address or API health route.',
  },
  {
    field: 'HTTP Method',
    example: 'GET (recommended)',
    tip: 'Use GET for almost every API. HEAD is lighter if an endpoint supports headers-only checks.',
  },
  {
    field: 'Check Interval',
    example: '30s, 1 min, or 5 min',
    tip: 'Pick 5 min for public third-party APIs so you stay polite and avoid rate limits.',
  },
  {
    field: 'Expected Status & Timeout',
    example: 'HTTP 200 • 5000 ms',
    tip: '200 means OK. Timeout (1000–15000 ms) stops slow requests from hanging forever.',
  },
];

const STATUS_CHEAT_SHEET = [
  {
    label: 'Operational',
    rule: 'Expected status & under 1500 ms',
    detail: 'Everything is responding quickly and correctly.',
    dotClass: 'bg-emerald-400',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  {
    label: 'Degraded',
    rule: 'Slow (>= 1500 ms) or 1–2 failed checks',
    detail: 'Still reachable (or briefly hiccupping), worth watching before it turns into a full outage.',
    dotClass: 'bg-amber-400',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  {
    label: 'Down',
    rule: '3 consecutive failed checks',
    detail: 'Triggers an automatic Open incident so you can track the outage and root cause.',
    dotClass: 'bg-rose-400',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
  {
    label: 'Pending',
    rule: 'Just added, waiting for check #1',
    detail: 'Click Check Now for an instant result or wait for the next 30-second poll tick.',
    dotClass: 'bg-sky-400',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
  {
    label: 'Paused',
    rule: 'Temporarily switched off',
    detail: 'Background polling skips this monitor while keeping all of its past logs safe.',
    dotClass: 'bg-slate-400',
    badgeClass: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
  },
];

const PRACTICE_URLS = [
  {
    name: 'GitHub Status (Healthy)',
    url: 'https://www.githubstatus.com/api/v2/status.json',
    settings: 'GET • 300s • Expected 200',
    expectLabel: 'Operational',
    expectClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    dotClass: 'bg-emerald-400',
    note: 'Real live status JSON feed that usually replies quickly.',
  },
  {
    name: 'DummyJSON 2s Delay (Slow)',
    url: 'https://dummyjson.com/products/1?delay=2000',
    settings: 'GET • 300s • Expected 200',
    expectLabel: 'Degraded',
    expectClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    dotClass: 'bg-amber-400',
    note: 'Returns HTTP 200 after 2 seconds—shows how the 1500 ms warning works.',
  },
  {
    name: 'Postman Echo 500 (Outage)',
    url: 'https://postman-echo.com/status/500',
    settings: 'GET • 300s • Expected 200',
    expectLabel: 'Down',
    expectClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    dotClass: 'bg-rose-400',
    note: 'Always returns HTTP 500. Click Check Now 3 times to auto-open an incident.',
  },
];

const BEGINNER_FAQ = [
  {
    question: 'What does latency (ms) actually measure?',
    answer:
      'Latency is how many milliseconds (1000 ms = 1 second) it took for an endpoint to reply to a check. Lower is faster—anything at or above 1500 ms is marked Degraded as an early heads-up.',
  },
  {
    question: 'Why wait for 3 failures before opening an incident?',
    answer:
      'Single network blips happen all the time. Waiting for 3 consecutive failed checks reduces false alarms while still flagging real outages quickly.',
  },
  {
    question: 'What happens if a failing API comes back online?',
    answer:
      'As soon as the next check succeeds, PulseWatch resets the failure streak to 0, updates the badge based on speed, and automatically resolves any open or investigating incident for that monitor.',
  },
  {
    question: 'How long are probe logs saved?',
    answer:
      'Raw check logs stay available for 7 days (you can view 1h, 6h, 24h, or 7d charts in the Metrics modal). Older logs are automatically cleared by a MongoDB TTL index so storage stays lean.',
  },
];

// Deterministic SVG coordinates (static illustration, no random values)
const TRACE_PATH =
  'M 0 88 L 28 84 L 56 86 L 84 78 L 112 82 L 140 62 L 168 42 L 196 46 L 224 72 L 252 79 L 280 76 L 308 32 L 336 18 L 360 22';

export default function HomePage({ onNavigate }) {
  const [activeLessonIndex, setActiveLessonIndex] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [copyErrorUrl, setCopyErrorUrl] = useState('');
  const copyTimerRef = useRef(null);
  const tabRefs = useRef([]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleDashboardClick = (e) => {
    if (!shouldHandleLinkClick(e)) return;
    e.preventDefault();
    onNavigate?.('/dashboard');
  };

  const handleCopyUrl = async (url) => {
    setCopyErrorUrl('');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const helper = document.createElement('textarea');
        helper.value = url;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(helper);
        if (!copied) throw new Error('Copy command failed');
      }

      setCopiedUrl(url);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedUrl('');
      }, 2200);
    } catch {
      setCopiedUrl('');
      setCopyErrorUrl(url);
    }
  };

  const handleTabKeyDown = (e, index) => {
    const lastIndex = TUTORIAL_LESSONS.length - 1;
    let nextIndex = null;

    if (e.key === 'ArrowRight') nextIndex = index === lastIndex ? 0 : index + 1;
    if (e.key === 'ArrowLeft') nextIndex = index === 0 ? lastIndex : index - 1;
    if (e.key === 'Home') nextIndex = 0;
    if (e.key === 'End') nextIndex = lastIndex;

    if (nextIndex === null) return;
    e.preventDefault();
    setActiveLessonIndex(nextIndex);
    tabRefs.current[nextIndex]?.focus();
  };

  const activeLesson = TUTORIAL_LESSONS[activeLessonIndex];

  return (
    <div className="relative min-h-screen overflow-x-clip bg-slate-950 text-slate-100">
      {/* Subtle SRE control-room grid & top pulse hairline */}
      <div
        aria-hidden="true"
        className="pw-grid-bg pw-grid-mask pointer-events-none absolute inset-x-0 top-0 h-[560px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-500/50 to-transparent"
      />

      {/* Slim Header */}
      <header className="relative z-10 border-b border-slate-800/70 bg-slate-950/75 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600/20 ring-1 ring-indigo-500/40">
              <Activity className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-sm font-bold tracking-tight text-slate-50">
                PulseWatch
              </span>
              <span className="hidden border-l border-slate-700 pl-2.5 text-xs text-slate-400 sm:inline">
                API monitoring
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href="#quick-start"
              className="hidden rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 transition hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:inline-flex"
            >
              Quick-Start Guide
            </a>
            <a
              href="/dashboard"
              onClick={handleDashboardClick}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
            >
              Open Dashboard
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        {/* Hero Section */}
        <section className="grid grid-cols-1 items-center gap-12 py-14 sm:py-20 lg:grid-cols-12 lg:gap-10">
          {/* Left: Messaging */}
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900/90 px-3 py-1 text-[11px] font-medium text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
              Control-room health checks &amp; incident triage
            </div>

            <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-50 sm:text-5xl sm:leading-[1.1]">
              Know when your APIs go quiet.
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
              PulseWatch runs automated HTTP checks against the endpoints you
              depend on, records response-time history in MongoDB, and opens an
              incident automatically after repeated failures so your team can
              investigate fast.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="/dashboard"
                onClick={handleDashboardClick}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
              >
                Open Dashboard
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>

              <a
                href="#quick-start"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:border-slate-700 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <BookOpen className="h-4 w-4 text-indigo-400" aria-hidden="true" />
                Beginner tutorial
              </a>
            </div>

            <p className="mt-6 text-xs text-slate-500">
              30s / 1m / 5m intervals • AbortController timeouts •
              3-failure incident rule • 7-day rolling logs
            </p>
          </div>

          {/* Right: Compact Monitor-Card Illustration (clearly labeled preview) */}
          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/90 shadow-2xl shadow-slate-950/60">
              {/* Preview Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/70 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-slate-600"
                  />
                  <span className="text-xs font-medium text-slate-200">
                    Monitor Snapshot
                  </span>
                </div>
                <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-300">
                  Preview • Sample data
                </span>
              </div>

              <div className="space-y-4 p-4 sm:p-5">
                {/* Endpoint Rows */}
                <div className="space-y-2">
                  {PREVIEW_ROWS.map((row) => (
                    <div
                      key={row.name}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-100">
                          {row.name}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                          {row.meta}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5">
                        <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
                          {row.latency}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${row.badgeClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${row.dotClass}`}
                          />
                          {row.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Inline SVG Latency Trace */}
                <div className="rounded-lg border border-slate-800/80 bg-slate-950/70 p-3">
                  <div className="mb-2 flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-300">
                      Latency trace (illustrative)
                    </span>
                    <span className="font-mono text-amber-300/80">
                      1500 ms threshold
                    </span>
                  </div>

                  <svg
                    viewBox="0 0 360 104"
                    role="img"
                    aria-label="Illustrative latency trace with a 1500 millisecond degraded threshold line"
                    className="h-24 w-full"
                  >
                    <defs>
                      <linearGradient
                        id="pwPreviewFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#6366f1"
                          stopOpacity="0.28"
                        />
                        <stop
                          offset="100%"
                          stopColor="#6366f1"
                          stopOpacity="0"
                        />
                      </linearGradient>
                    </defs>

                    <line
                      x1="0"
                      y1="26"
                      x2="360"
                      y2="26"
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                    <line
                      x1="0"
                      y1="56"
                      x2="360"
                      y2="56"
                      stroke="#f59e0b"
                      strokeOpacity="0.35"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <line
                      x1="0"
                      y1="88"
                      x2="360"
                      y2="88"
                      stroke="#1e293b"
                      strokeWidth="1"
                    />

                    <path
                      d={`${TRACE_PATH} L 360 104 L 0 104 Z`}
                      fill="url(#pwPreviewFill)"
                    />

                    <path
                      d={TRACE_PATH}
                      fill="none"
                      stroke="#6366f1"
                      strokeOpacity="0.65"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    <path
                      d={TRACE_PATH}
                      pathLength="380"
                      fill="none"
                      stroke="#a5b4fc"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pw-trace-highlight"
                    />

                    <circle
                      cx="360"
                      cy="22"
                      r="5"
                      fill="#818cf8"
                      className="pw-pulse-ring"
                    />
                    <circle cx="356" cy="22" r="2.75" fill="#e0e7ff" />
                  </svg>
                </div>

                {/* Sample Incident Event */}
                <div className="flex items-start gap-2.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-1 h-2 w-2 shrink-0 rounded-full bg-rose-400"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-xs font-medium text-rose-200">
                        Incident opened • Webhook Worker
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-rose-300/80">
                        Sample event
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-rose-200/80">
                      3 consecutive timeouts after 5000 ms
                    </p>
                  </div>
                </div>
              </div>
            </div>
            <p className="mt-2.5 text-center text-[11px] text-slate-500 lg:text-right">
              Illustrative interface preview — not connected to live monitor data.
            </p>
          </div>
        </section>

        {/* Three-Step Workflow Strip */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="scroll-mt-10 border-t border-slate-800/80 py-14"
        >
          <div className="mb-8 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-indigo-400">
                Workflow
              </p>
              <h2
                id="how-it-works-heading"
                className="mt-1 text-xl font-semibold tracking-tight text-slate-100"
              >
                From endpoint URL to incident triage
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {STEPS.map(({ number, title, description, icon: Icon }) => (
              <div
                key={number}
                className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-indigo-400">
                    {number}
                  </span>
                  <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </div>
                <h3 className="mt-4 text-sm font-semibold text-slate-100">
                  {title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Beginner Quick-Start Interactive Tutorial */}
        <section
          id="quick-start"
          aria-labelledby="quick-start-heading"
          className="scroll-mt-10 border-t border-slate-800/80 py-14"
        >
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-indigo-400">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Quick-Start Tutorial
              </p>
              <h2
                id="quick-start-heading"
                className="mt-1 text-xl font-semibold tracking-tight text-slate-100"
              >
                New to API monitoring? Start here.
              </h2>
              <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                Walk through the 4 basics before opening the live dashboard.
              </p>
            </div>
            <span className="rounded-full border border-slate-800 bg-slate-900 px-3 py-1 font-mono text-[11px] text-slate-400">
              Step {activeLessonIndex + 1} of {TUTORIAL_LESSONS.length}
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/75">
            {/* Step Tab Selector */}
            <div
              role="tablist"
              aria-label="PulseWatch beginner tutorial steps"
              className="grid grid-cols-2 border-b border-slate-800 bg-slate-950/60 sm:grid-cols-4"
            >
              {TUTORIAL_LESSONS.map((lesson, idx) => {
                const isSelected = idx === activeLessonIndex;
                return (
                  <button
                    key={lesson.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    id={`tutorial-tab-${lesson.id}`}
                    type="button"
                    role="tab"
                    tabIndex={isSelected ? 0 : -1}
                    aria-selected={isSelected}
                    aria-controls={`tutorial-panel-${lesson.id}`}
                    onClick={() => setActiveLessonIndex(idx)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={`flex items-center gap-2 border-b-2 px-4 py-3 text-left text-xs font-medium transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${
                      isSelected
                        ? 'border-indigo-500 bg-slate-900/80 text-indigo-200'
                        : 'border-transparent text-slate-400 hover:bg-slate-900/40 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {lesson.step}
                    </span>
                    <span className="truncate">{lesson.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Lesson Body */}
            <div
              id={`tutorial-panel-${activeLesson.id}`}
              role="tabpanel"
              aria-labelledby={`tutorial-tab-${activeLesson.id}`}
              className="p-5 sm:p-6"
            >
              <h3 className="text-base font-semibold text-slate-50">
                {activeLesson.title}
              </h3>
              <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-sm">
                {activeLesson.intro}
              </p>

              {/* Step 1 Content */}
              {activeLesson.id === 'add' && (
                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {FORM_FIELD_GUIDE.map((item) => (
                    <div
                      key={item.field}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">
                          {item.field}
                        </span>
                        <span className="rounded bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-indigo-300">
                          {item.example}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-400">
                        {item.tip}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Step 2 Content */}
              {activeLesson.id === 'statuses' && (
                <div className="mt-5 space-y-2.5">
                  {STATUS_CHEAT_SHEET.map((item) => (
                    <div
                      key={item.label}
                      className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`inline-flex w-28 shrink-0 items-center justify-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${item.badgeClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${item.dotClass}`}
                          />
                          {item.label}
                        </span>
                        <span className="text-xs font-medium text-slate-200">
                          {item.rule}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 sm:max-w-sm sm:text-right">
                        {item.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Step 3 Content */}
              {activeLesson.id === 'sandbox' && (
                <div className="mt-5 space-y-3">
                  {PRACTICE_URLS.map((item) => {
                    const isCopied = copiedUrl === item.url;
                    const hasError = copyErrorUrl === item.url;

                    return (
                      <div
                        key={item.url}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-100">
                                {item.name}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${item.expectClass}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${item.dotClass}`}
                                />
                                Expect: {item.expectLabel}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-400">
                              {item.note}
                            </p>
                          </div>

                          <span className="font-mono text-[10px] text-slate-500">
                            {item.settings}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <code className="min-w-0 flex-1 truncate rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-indigo-200">
                            {item.url}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyUrl(item.url)}
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                              isCopied
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                                : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Copy URL
                              </>
                            )}
                          </button>
                        </div>
                        {hasError && (
                          <p className="mt-1.5 text-[11px] text-amber-300">
                            Could not copy automatically — select the URL above
                            and press Ctrl/Cmd+C.
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-slate-500">
                    Tip: Paste any copied URL into{' '}
                    <span className="text-slate-300">Add Monitor</span> on{' '}
                    <span className="font-mono text-slate-300">/dashboard</span>
                    . Use the 5-minute interval for public endpoints.
                  </p>
                </div>
              )}

              {/* Step 4 Content */}
              {activeLesson.id === 'triage' && (
                <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                      <RefreshCw
                        className="h-3.5 w-3.5 text-indigo-400"
                        aria-hidden="true"
                      />
                      Trigger an instant check
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">
                      Don&apos;t want to wait for the timer? Click{' '}
                      <span className="text-slate-200">Check Now</span> on any
                      monitor card to send a live probe immediately.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                      <BarChart3
                        className="h-3.5 w-3.5 text-sky-400"
                        aria-hidden="true"
                      />
                      Inspect latency &amp; logs
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">
                      Click <span className="text-slate-200">Metrics</span> to
                      view the uptime bar strip, response-time graph, and recent
                      probe logs across{' '}
                      <span className="font-mono text-slate-200">
                        1h / 6h / 24h / 7d
                      </span>
                      .
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                      <ShieldAlert
                        className="h-3.5 w-3.5 text-rose-400"
                        aria-hidden="true"
                      />
                      Triage &amp; write notes
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">
                      In the <span className="text-slate-200">Incidents</span>{' '}
                      tab, move outages from{' '}
                      <span className="text-rose-300">Open</span> →{' '}
                      <span className="text-amber-300">Investigating</span> →{' '}
                      <span className="text-emerald-300">Resolved</span> and
                      save root-cause notes.
                    </p>
                  </div>
                </div>
              )}

              {/* Tutorial Step Controls */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-4">
                <button
                  type="button"
                  disabled={activeLessonIndex === 0}
                  onClick={() => setActiveLessonIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition motion-reduce:transition-none hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Previous
                </button>

                {activeLessonIndex < TUTORIAL_LESSONS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveLessonIndex((i) =>
                        Math.min(TUTORIAL_LESSONS.length - 1, i + 1)
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition motion-reduce:transition-none hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    Next: {TUTORIAL_LESSONS[activeLessonIndex + 1].shortLabel}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <a
                    href="/dashboard"
                    onClick={handleDashboardClick}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition motion-reduce:transition-none hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    Try it in Dashboard
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Beginner Key-Terms FAQ (native accessible accordions) */}
          <div className="mt-6">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Quick Answers for Beginners
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {BEGINNER_FAQ.map((item) => (
                <details
                  key={item.question}
                  className="group rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 open:border-slate-700"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-medium text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 [&::-webkit-details-marker]:hidden">
                    <span>{item.question}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                    />
                  </summary>
                  <p className="mt-2.5 border-t border-slate-800/80 pt-2.5 text-xs leading-relaxed text-slate-400">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final Dashboard CTA */}
        <section className="pb-16">
          <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 px-6 py-9 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:px-8">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-500/60 to-transparent"
            />
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-slate-50">
                Ready to check your endpoints?
              </h2>
              <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                Open the live dashboard to monitor status, inspect latency trends,
                and triage incidents.
              </p>
            </div>
            <a
              href="/dashboard"
              onClick={handleDashboardClick}
              className="mt-5 inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 sm:mt-0"
            >
              Open Dashboard
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>

      {/* Slim Footer */}
      <footer className="border-t border-slate-800/70 py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:px-6">
          <span>PulseWatch • API Health &amp; Incident Monitoring</span>
          <a
            href="/dashboard"
            onClick={handleDashboardClick}
            className="text-slate-400 transition hover:text-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Open Dashboard
          </a>
        </div>
      </footer>
    </div>
  );
}