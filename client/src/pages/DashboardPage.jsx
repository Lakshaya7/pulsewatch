import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Activity,
  Home,
  Plus,
  RefreshCw,
  Pause,
  Play,
  Trash2,
  Pencil,
  BarChart3,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Search,
  X,
  ShieldCheck,
  Gauge,
  ExternalLink,
  AlertOctagon,
  Save,
  RotateCcw,
  Check,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

// ---------------------------------------------------------------------------
// API Client Helpers (uses native fetch with timeout & AbortController support)
// ---------------------------------------------------------------------------

const rawApiUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, "");
const API_BASE_URL = rawApiUrl
  ? rawApiUrl.endsWith("/api")
    ? rawApiUrl
    : `${rawApiUrl}/api`
  : "/api";
const REQUEST_TIMEOUT_MS = 20000;

/**
 * Determine whether an error came from an aborted/canceled request
 * rather than an actual network failure or server error.
 */
const isCanceledError = (error) =>
  error?.name === 'AbortError' ||
  error?.name === 'CanceledError' ||
  error?.code === 'ERR_CANCELED';

/**
 * Perform a JSON HTTP request against the PulseWatch backend API.
 * Combines caller AbortSignal with an internal timeout guard and
 * attaches `error.response` metadata for consistent error extraction.
 */
const requestJson = async (
  path,
  { method = 'GET', body, params, signal } = {}
) => {
  const entries = params
    ? Object.entries(params)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([key, value]) => [key, String(value)])
    : [];
  const query =
    entries.length > 0 ? new URLSearchParams(entries).toString() : '';
  const url = `${API_BASE_URL}${path}${query ? `?${query}` : ''}`;

  const controller = new AbortController();
  let timedOut = false;

  const handleExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', handleExternalAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method,
      headers:
        body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : null;

    if (!response.ok) {
      const error = new Error(
        payload?.error || `Request failed with status ${response.status}`
      );
      error.response = { status: response.status, data: payload };
      throw error;
    }

    return payload;
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(
        `Request timed out after ${REQUEST_TIMEOUT_MS}ms`
      );
      timeoutErr.code = 'ECONNABORTED';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', handleExternalAbort);
    }
  }
};

const fetchSummary = async (hours = 24, { signal } = {}) => {
  const payload = await requestJson('/endpoints/summary', {
    params: { hours },
    signal,
  });
  return payload.data;
};

const fetchEndpoints = async ({ signal } = {}) => {
  const payload = await requestJson('/endpoints', { signal });
  return payload.data;
};

const createEndpoint = async (body) => {
  const payload = await requestJson('/endpoints', { method: 'POST', body });
  return payload.data;
};

const updateEndpoint = async (id, body) => {
  const payload = await requestJson(`/endpoints/${id}`, {
    method: 'PATCH',
    body,
  });
  return payload.data;
};

const deleteEndpoint = async (id) =>
  requestJson(`/endpoints/${id}`, { method: 'DELETE' });

const checkEndpointNow = async (id) => {
  const payload = await requestJson(`/endpoints/${id}/check`, {
    method: 'POST',
  });
  return payload.data;
};

const fetchEndpointMetrics = async (id, hours = 24, { signal } = {}) => {
  const payload = await requestJson(`/endpoints/${id}/metrics`, {
    params: { hours },
    signal,
  });
  return payload.data;
};

const fetchIncidents = async (status, { signal } = {}) => {
  const params = status && status !== 'all' ? { status } : undefined;
  const payload = await requestJson('/incidents', { params, signal });
  return payload.data;
};

const updateIncident = async (id, body) => {
  const payload = await requestJson(`/incidents/${id}`, {
    method: 'PATCH',
    body,
  });
  return payload.data;
};

const fetchAlerts = async ({ limit = 30, signal } = {}) => {
  const payload = await requestJson('/alerts', {
    params: { limit },
    signal,
  });
  return {
    alerts: payload.data || [],
    unreadCount: payload.unreadCount ?? 0,
  };
};

const markAlertReadApi = async (id) => {
  const payload = await requestJson(`/alerts/${id}/read`, {
    method: 'PATCH',
  });
  return {
    alert: payload.data,
    unreadCount: payload.unreadCount ?? 0,
  };
};

const markAllAlertsReadApi = async () => {
  const payload = await requestJson('/alerts/read-all', {
    method: 'PATCH',
  });
  return {
    updatedCount: payload.updatedCount ?? 0,
    unreadCount: payload.unreadCount ?? 0,
  };
};

const extractApiError = (error) => {
  const resData = error?.response?.data;
  if (resData?.details?.length) {
    return resData.details.map((d) => `${d.field}: ${d.message}`).join(' • ');
  }
  return resData?.error || error?.message || 'Something went wrong';
};

// ---------------------------------------------------------------------------
// Desktop Notification Preference & Deduplication Helpers
// ---------------------------------------------------------------------------

const DESKTOP_ALERTS_KEY = 'pulsewatch:desktop-alerts-enabled';
const NOTIFIED_IDS_KEY = 'pulsewatch:notified-alert-ids';
const MAX_NOTIFIED_IDS = 200;

const isNotificationSupported = () =>
  typeof window !== 'undefined' && 'Notification' in window;

const getInitialNotificationPermission = () =>
  isNotificationSupported() ? window.Notification.permission : 'unsupported';

const readStoredDesktopEnabled = () => {
  try {
    return window.localStorage.getItem(DESKTOP_ALERTS_KEY) === 'true';
  } catch {
    return false;
  }
};

const writeStoredDesktopEnabled = (enabled) => {
  try {
    window.localStorage.setItem(DESKTOP_ALERTS_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors (private browsing / quota)
  }
};

const readStoredNotifiedIds = () => {
  try {
    const raw = window.localStorage.getItem(NOTIFIED_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.slice(-MAX_NOTIFIED_IDS)) : new Set();
  } catch {
    return new Set();
  }
};

const writeStoredNotifiedIds = (idSet) => {
  try {
    const capped = Array.from(idSet).slice(-MAX_NOTIFIED_IDS);
    window.localStorage.setItem(NOTIFIED_IDS_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage errors
  }
};

// ---------------------------------------------------------------------------
// Formatting & Routing Helpers
// ---------------------------------------------------------------------------

const formatTimeAgo = (isoDate) => {
  if (!isoDate) return 'Never';
  const diffSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000)
  );
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
};

const formatShortTime = (isoDate) => {
  if (!isoDate) return '—';
  return new Date(isoDate).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatDateTime = (isoDate) => {
  if (!isoDate) return '—';
  return new Date(isoDate).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const formatLatency = (ms) => {
  if (ms === null || ms === undefined) return '—';
  return `${ms} ms`;
};

const STATUS_META = {
  up: {
    label: 'Operational',
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  },
  degraded: {
    label: 'Degraded',
    dot: 'bg-amber-400',
    badge: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  },
  down: {
    label: 'Down',
    dot: 'bg-rose-400',
    badge: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  },
  pending: {
    label: 'Pending',
    dot: 'bg-sky-400',
    badge: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
  },
  paused: {
    label: 'Paused',
    dot: 'bg-slate-400',
    badge: 'bg-slate-500/10 text-slate-300 border-slate-500/30',
  },
};

const INCIDENT_STATUS_META = {
  open: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  investigating: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  resolved: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
};

const ALERT_SEVERITY_META = {
  critical: {
    icon: AlertOctagon,
    iconClass: 'text-rose-400',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    dotClass: 'bg-rose-400',
  },
  warning: {
    icon: AlertTriangle,
    iconClass: 'text-amber-400',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    dotClass: 'bg-amber-400',
  },
  recovery: {
    icon: CheckCircle2,
    iconClass: 'text-emerald-400',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    dotClass: 'bg-emerald-400',
  },
};

const shouldHandleLinkClick = (e) =>
  !e.defaultPrevented &&
  e.button === 0 &&
  !e.metaKey &&
  !e.altKey &&
  !e.ctrlKey &&
  !e.shiftKey;

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const METRICS_WINDOWS = [
  { label: '1h', value: 1 },
  { label: '6h', value: 6 },
  { label: '24h', value: 24 },
  { label: '7d', value: 168 },
];

const DEFAULT_FORM = {
  name: '',
  url: '',
  method: 'GET',
  intervalSeconds: 60,
  timeoutMs: 5000,
  expectedStatus: 200,
};

const getInitialForm = (initialData) =>
  initialData
    ? {
        name: initialData.name || '',
        url: initialData.url || '',
        method: initialData.method || 'GET',
        intervalSeconds: initialData.intervalSeconds || 60,
        timeoutMs: initialData.timeoutMs || 5000,
        expectedStatus: initialData.expectedStatus || 200,
      }
    : DEFAULT_FORM;

// ---------------------------------------------------------------------------
// Dashboard Subcomponents
// ---------------------------------------------------------------------------

/** Visual status pill for an endpoint (handles paused override). */
function StatusBadge({ status, isActive = true }) {
  const key = isActive ? status || 'pending' : 'paused';
  const meta = STATUS_META[key] || STATUS_META.pending;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

/** Accessible alerts bell & popover feed with opt-in desktop notifications. */
function AlertsBellMenu({
  alerts,
  unreadCount,
  alertsError,
  alertsReady,
  markingAllRead,
  markingAlertId,
  desktopPermission,
  desktopAlertsEnabled,
  endpointsById,
  isOpen,
  onToggleOpen,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onToggleDesktopAlerts,
  onSendTestNotification,
  onOpenMonitorMetrics,
}) {
  const containerRef = useRef(null);
  const bellButtonRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        onClose();
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        bellButtonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={bellButtonRef}
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        aria-controls="alerts-feed-popover"
        aria-label={
          unreadCount > 0 ? `Alerts, ${unreadCount} unread` : 'Alerts'
        }
        className={`relative inline-flex items-center justify-center rounded-lg border p-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          isOpen
            ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
            : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-slate-100'
        }`}
      >
        {unreadCount > 0 ? (
          <BellRing className="h-4 w-4 text-rose-300" aria-hidden="true" />
        ) : (
          <Bell className="h-4 w-4" aria-hidden="true" />
        )}
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-slate-950"
          >
            {badgeText}
          </span>
        )}
      </button>

      {isOpen && (
        <section
          id="alerts-feed-popover"
          aria-label="Status change alert feed"
          className="fixed left-4 right-4 top-16 z-40 flex max-h-[75vh] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl shadow-slate-950/70 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/60 px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Alerts
              </h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                  {unreadCount} unread
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={unreadCount === 0 || markingAllRead || !alertsReady}
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <CheckCheck className="h-3 w-3" aria-hidden="true" />
                {markingAllRead ? 'Marking...' : 'Mark all read'}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close alerts feed"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Opt-in Browser Desktop Alerts Control */}
          <div className="border-b border-slate-800/80 bg-slate-950/40 px-4 py-2.5">
            {desktopPermission === 'unsupported' ? (
              <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <BellOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Desktop alerts aren&apos;t supported in this browser.
              </p>
            ) : desktopPermission === 'denied' ? (
              <p className="flex items-start gap-1.5 text-[11px] text-amber-300">
                <BellOff
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Desktop alerts are blocked in browser site settings. Re-allow
                  notifications for this site to enable them.
                </span>
              </p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-pressed={desktopAlertsEnabled}
                  onClick={onToggleDesktopAlerts}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    desktopAlertsEnabled
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      : 'border-indigo-500/40 bg-indigo-500/10 text-indigo-200 hover:bg-indigo-500/20'
                  }`}
                >
                  {desktopAlertsEnabled ? (
                    <>
                      <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                      Desktop alerts: ON
                    </>
                  ) : (
                    <>
                      <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                      Enable desktop alerts
                    </>
                  )}
                </button>

                {desktopAlertsEnabled && desktopPermission === 'granted' && (
                  <button
                    type="button"
                    onClick={onSendTestNotification}
                    className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 hover:text-slate-100"
                  >
                    Test
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Feed Body */}
          <div className="flex-1 overflow-y-auto">
            {alertsError ? (
              <div className="px-4 py-8 text-center">
                <AlertTriangle
                  className="mx-auto h-6 w-6 text-amber-400"
                  aria-hidden="true"
                />
                <p className="mt-2 text-xs font-medium text-slate-200">
                  Alert feed unavailable
                </p>
                <p className="mt-1 text-[11px] text-slate-400">{alertsError}</p>
              </div>
            ) : !alertsReady ? (
              <div className="space-y-2 p-4" aria-busy="true">
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 animate-pulse rounded-lg bg-slate-800/60"
                  />
                ))}
              </div>
            ) : alerts.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <CheckCircle2
                  className="mx-auto h-6 w-6 text-emerald-400"
                  aria-hidden="true"
                />
                <p className="mt-2 text-xs font-medium text-slate-200">
                  No status changes recorded yet
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  Alerts appear when monitors go down, recover, or flip between
                  operational and degraded.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {alerts.map((alert) => {
                  const sev =
                    ALERT_SEVERITY_META[alert.severity] ||
                    ALERT_SEVERITY_META.warning;
                  const SevIcon = sev.icon;
                  const canOpenMetrics = Boolean(
                    endpointsById.get(String(alert.endpointId))
                  );
                  const isBusy = markingAlertId === alert._id;

                  return (
                    <li
                      key={alert._id}
                      className={`px-4 py-3 transition ${
                        alert.isRead ? 'bg-slate-900/60' : 'bg-indigo-950/20'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <SevIcon
                          className={`mt-0.5 h-4 w-4 shrink-0 ${sev.iconClass}`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-100">
                              {!alert.isRead && (
                                <span
                                  aria-label="Unread"
                                  className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-indigo-400 align-middle"
                                />
                              )}
                              {alert.title}
                            </p>
                            <span className="shrink-0 text-[10px] text-slate-500">
                              {formatTimeAgo(alert.createdAt)}
                            </span>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[11px] font-medium text-slate-300">
                              {alert.endpointName}
                            </span>
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                              {alert.previousStatus} → {alert.nextStatus}
                            </span>
                            {alert.suppressedFlapCount > 0 && (
                              <span
                                title="Additional rapid degraded/operational flips muted during the 10-minute cooldown"
                                className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                              >
                                +{alert.suppressedFlapCount}{' '}
                                {alert.suppressedFlapCount === 1
                                  ? 'flap'
                                  : 'flaps'}{' '}
                                muted
                              </span>
                            )}
                          </div>

                          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                            {alert.message}
                          </p>

                          <div className="mt-2 flex items-center gap-2">
                            {canOpenMetrics && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenMonitorMetrics(String(alert.endpointId))
                                }
                                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/15"
                              >
                                View metrics
                              </button>
                            )}
                            {!alert.isRead && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onMarkRead(alert._id)}
                                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
                              >
                                {isBusy ? 'Marking...' : 'Mark read'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Subtle scope footer */}
          <div className="border-t border-slate-800/80 bg-slate-950/60 px-4 py-2 text-[10px] text-slate-500">
            Feed is installation-wide • Desktop alerts apply to this browser
            only
          </div>
        </section>
      )}
    </div>
  );
}

/** Top 4 KPI summary cards with honest loading/unavailable states. */
function KpiStrip({ summary, loading }) {
  const cards = [
    {
      label: 'Total Monitors',
      value: summary ? summary.totalEndpoints : '—',
      sub: summary
        ? `${summary.up} up • ${summary.degraded} degraded • ${summary.down} down`
        : loading
          ? 'Loading monitors...'
          : 'Status unavailable',
      icon: Activity,
      accent: 'text-indigo-400',
    },
    {
      label: '24h Uptime',
      value:
        summary && summary.overallUptimePercent !== null
          ? `${summary.overallUptimePercent}%`
          : '—',
      sub: !summary
        ? loading
          ? 'Loading uptime...'
          : 'Data unavailable'
        : summary.paused
          ? `${summary.paused} paused`
          : 'Across all checks',
      icon: ShieldCheck,
      accent: 'text-emerald-400',
    },
    {
      label: 'Avg Response Time',
      value: summary ? formatLatency(summary.avgLatencyMs) : '—',
      sub: !summary
        ? loading
          ? 'Loading latency...'
          : 'Data unavailable'
        : `Last ${summary.windowHours || 24}h window`,
      icon: Gauge,
      accent: 'text-sky-400',
    },
    {
      label: 'Open Incidents',
      value: summary ? summary.openIncidents : '—',
      sub: !summary
        ? loading
          ? 'Loading incident status...'
          : 'Status unavailable'
        : summary.openIncidents > 0
          ? 'Needs investigation'
          : 'All systems healthy',
      icon: AlertTriangle,
      accent: !summary
        ? 'text-slate-400'
        : summary.openIncidents > 0
          ? 'text-rose-400'
          : 'text-emerald-400',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map(({ label, value, sub, icon: Icon, accent }) => (
        <div
          key={label}
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-slate-700"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {label}
            </span>
            <Icon className={`h-4 w-4 ${accent}`} aria-hidden="true" />
          </div>
          {loading && !summary ? (
            <div
              aria-hidden="true"
              className="mt-2 h-8 w-20 animate-pulse rounded-md bg-slate-800/80"
            />
          ) : (
            <div className="mt-2 text-2xl font-semibold tracking-tight text-slate-50">
              {value}
            </div>
          )}
          <p className="mt-1 text-xs text-slate-400">{sub}</p>
        </div>
      ))}
    </div>
  );
}

/** Accessible in-app confirmation dialog (replaces native window.confirm). */
function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  loadingLabel = 'Working...',
  danger = true,
  loading = false,
  onConfirm,
  onCancel,
}) {
  if (!isOpen) return null;

  return (
    <ConfirmDialogContent
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      loadingLabel={loadingLabel}
      danger={danger}
      loading={loading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

function ConfirmDialogContent({
  title,
  description,
  confirmLabel,
  cancelLabel,
  loadingLabel,
  danger,
  loading,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const cancelButtonRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const loadingRef = useRef(loading);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!loadingRef.current) onCancelRef.current();
        return;
      }

      if (e.key !== 'Tab' || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (
        previouslyFocused instanceof HTMLElement &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus();
      }
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-description"
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                danger
                  ? 'bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30'
                  : 'bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30'
              }`}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="confirm-dialog-title"
                className="text-sm font-semibold text-slate-100"
              >
                {title}
              </h2>
              <p
                id="confirm-dialog-description"
                className="mt-1.5 text-xs leading-relaxed text-slate-400"
              >
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold text-white focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${
              danger
                ? 'bg-rose-600 hover:bg-rose-500 focus:ring-rose-500'
                : 'bg-indigo-600 hover:bg-indigo-500 focus:ring-indigo-500'
            }`}
          >
            {loading ? loadingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Add/Edit monitor modal with unsaved-edit confirmation and keyboard focus trap. */
function EndpointFormModal({ isOpen, initialData, onClose, onSubmit }) {
  if (!isOpen) return null;

  return (
    <EndpointFormModalContent
      key={initialData?._id || 'new'}
      initialData={initialData}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  );
}

function EndpointFormModalContent({ initialData, onClose, onSubmit }) {
  const isEditing = Boolean(initialData);
  const [initialValues] = useState(() => getInitialForm(initialData));
  const [form, setForm] = useState(initialValues);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const dialogRef = useRef(null);
  const nameInputRef = useRef(null);
  const requestCloseRef = useRef(() => {});
  const confirmingDiscardRef = useRef(false);

  const isDirty =
    form.name.trim() !== initialValues.name.trim() ||
    form.url.trim() !== initialValues.url.trim() ||
    form.method !== initialValues.method ||
    Number(form.intervalSeconds) !== Number(initialValues.intervalSeconds) ||
    Number(form.timeoutMs) !== Number(initialValues.timeoutMs) ||
    Number(form.expectedStatus) !== Number(initialValues.expectedStatus);

  const requestClose = () => {
    if (submitting) return;
    if (isDirty) {
      setConfirmingDiscard(true);
      return;
    }
    onClose();
  };

  useEffect(() => {
    requestCloseRef.current = requestClose;
  });

  useEffect(() => {
    confirmingDiscardRef.current = confirmingDiscard;
  }, [confirmingDiscard]);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    nameInputRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmingDiscardRef.current) {
          setConfirmingDiscard(false);
          return;
        }
        requestCloseRef.current();
        return;
      }

      if (e.key !== 'Tab' || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (
        previouslyFocused instanceof HTMLElement &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus();
      }
    };
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (confirmingDiscard) setConfirmingDiscard(false);
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setConfirmingDiscard(false);
    setError('');

    try {
      await onSubmit({
        name: form.name.trim(),
        url: form.url.trim(),
        method: form.method,
        intervalSeconds: Number(form.intervalSeconds),
        timeoutMs: Number(form.timeoutMs),
        expectedStatus: Number(form.expectedStatus),
      });
      onClose();
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="endpoint-form-title"
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2
            id="endpoint-form-title"
            className="text-base font-semibold text-slate-100"
          >
            {isEditing ? 'Edit Monitor' : 'Add New Monitor'}
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={requestClose}
            aria-label="Close monitor form"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <fieldset disabled={submitting} className="space-y-4">
            <div>
              <label
                htmlFor="endpoint-name"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Monitor Name
              </label>
              <input
                ref={nameInputRef}
                id="endpoint-name"
                name="name"
                type="text"
                required
                maxLength={100}
                placeholder="e.g., Auth Service Health"
                value={form.name}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="endpoint-url"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Target URL (http / https)
              </label>
              <input
                id="endpoint-url"
                name="url"
                type="url"
                required
                placeholder="https://api.example.com/health"
                value={form.url}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="endpoint-method"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  HTTP Method
                </label>
                <select
                  id="endpoint-method"
                  name="method"
                  value={form.method}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                >
                  <option value="GET">GET</option>
                  <option value="HEAD">HEAD</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="endpoint-interval"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Check Interval
                </label>
                <select
                  id="endpoint-interval"
                  name="intervalSeconds"
                  value={form.intervalSeconds}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                >
                  <option value={30}>Every 30 seconds</option>
                  <option value={60}>Every 1 minute</option>
                  <option value={300}>Every 5 minutes</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="endpoint-expected-status"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Expected Status Code
                </label>
                <input
                  id="endpoint-expected-status"
                  name="expectedStatus"
                  type="number"
                  min={100}
                  max={599}
                  required
                  value={form.expectedStatus}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="endpoint-timeout"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Timeout (ms)
                </label>
                <input
                  id="endpoint-timeout"
                  name="timeoutMs"
                  type="number"
                  min={1000}
                  max={15000}
                  step={500}
                  required
                  value={form.timeoutMs}
                  onChange={handleChange}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </fieldset>

          {confirmingDiscard && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
            >
              <span>You have unsaved changes. Discard them?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingDiscard(false)}
                  className="rounded-md border border-slate-600 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Discard Changes
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={requestClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? 'Saving...'
                : isEditing
                  ? 'Save Changes'
                  : 'Create Monitor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Metrics & probe-history modal with Recharts area chart and request race guards. */
function EndpointDetailModal({ endpoint, onClose, onCheckNow, checkingId }) {
  if (!endpoint) return null;

  return (
    <EndpointDetailModalContent
      endpoint={endpoint}
      onClose={onClose}
      onCheckNow={onCheckNow}
      checkingId={checkingId}
    />
  );
}

function EndpointDetailModalContent({
  endpoint,
  onClose,
  onCheckNow,
  checkingId,
}) {
  const endpointId = endpoint._id;
  const lastCheckedAt = endpoint.lastCheckedAt;

  const [hours, setHours] = useState(24);
  const requestKey = `${endpointId}:${hours}`;

  // Key metrics & error by "endpointId:hours" so mismatched data is never shown
  const [metricsState, setMetricsState] = useState({ key: null, data: null });
  const [errorState, setErrorState] = useState({ key: null, message: '' });
  const [loading, setLoading] = useState(false);

  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab' || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (
        previouslyFocused instanceof HTMLElement &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus();
      }
    };
  }, []);

  // Fetch metrics only when primitive ID, time window, or lastCheckedAt changes
  useEffect(() => {
    const controller = new AbortController();
    let isActive = true;

    const load = async () => {
      setLoading(true);
      try {
        const data = await fetchEndpointMetrics(endpointId, hours, {
          signal: controller.signal,
        });
        if (!isActive || controller.signal.aborted) return;
        setMetricsState({ key: requestKey, data });
        setErrorState({ key: requestKey, message: '' });
      } catch (err) {
        if (!isActive || isCanceledError(err) || controller.signal.aborted) {
          return;
        }
        setErrorState({ key: requestKey, message: extractApiError(err) });
      } finally {
        if (isActive && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    load();

    return () => {
      isActive = false;
      controller.abort();
    };
  }, [endpointId, hours, lastCheckedAt, requestKey]);

  const metrics = metricsState.key === requestKey ? metricsState.data : null;
  const error = errorState.key === requestKey ? errorState.message : '';

  const chartData = (metrics?.timeline || []).map((log) => ({
    time: formatShortTime(log.checkedAt),
    fullTime: formatDateTime(log.checkedAt),
    latency: log.responseTimeMs,
    statusCode: log.statusCode ?? 'ERR',
    isUp: log.isUp,
  }));

  const summary = metrics?.summary;
  const recentLogsNewestFirst = [...(metrics?.timeline || [])].reverse();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="endpoint-detail-title"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="endpoint-detail-title"
                className="truncate text-lg font-semibold text-slate-50"
              >
                {endpoint.name}
              </h2>
              <StatusBadge
                status={endpoint.currentStatus}
                isActive={endpoint.isActive}
              />
            </div>
            <a
              href={endpoint.url}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
            >
              {endpoint.url}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onCheckNow(endpointId)}
              disabled={checkingId === endpointId}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3.5 w-3.5 ${
                  checkingId === endpointId ? 'animate-spin' : ''
                }`}
              />
              Check Now
            </button>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close metrics modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Performance Metrics
            </h3>
            <div
              role="group"
              aria-label="Metrics time window"
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1"
            >
              {METRICS_WINDOWS.map((w) => (
                <button
                  key={w.value}
                  type="button"
                  aria-pressed={hours === w.value}
                  onClick={() => setHours(w.value)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    hours === w.value
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          {/* Aggregated stat cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatBox
              label="Uptime"
              value={
                summary?.uptimePercent !== null &&
                summary?.uptimePercent !== undefined
                  ? `${summary.uptimePercent}%`
                  : '—'
              }
            />
            <StatBox
              label="Avg Latency"
              value={formatLatency(summary?.avgLatencyMs)}
            />
            <StatBox
              label="Min / Max"
              value={
                summary && summary.minLatencyMs !== null
                  ? `${summary.minLatencyMs} / ${summary.maxLatencyMs} ms`
                  : '—'
              }
            />
            <StatBox
              label="Checks (Up/Down)"
              value={
                summary
                  ? `${summary.totalChecks} (${summary.upChecks}/${summary.downChecks})`
                  : '—'
              }
            />
          </div>

          {/* Uptime status strip */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
              <span>Recent Check Strip (last {chartData.length} checks)</span>
              <span>Oldest → Newest</span>
            </div>
            <div className="flex h-8 w-full items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2">
              {loading && !metrics ? (
                <span className="text-xs text-slate-500">
                  Loading check history...
                </span>
              ) : chartData.length === 0 ? (
                <span className="text-xs text-slate-500">
                  No checks in this window.
                </span>
              ) : (
                chartData.map((bar, idx) => (
                  <div
                    key={`${bar.fullTime}-${idx}`}
                    title={`${bar.fullTime} • ${bar.isUp ? 'UP' : 'DOWN'} (${bar.statusCode}) • ${bar.latency}ms`}
                    className={`h-5 flex-1 rounded-sm transition hover:opacity-80 ${
                      bar.isUp ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                ))
              )}
            </div>
          </div>

          {/* Latency Chart */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h4 className="mb-3 text-xs font-medium text-slate-300">
              Response Time Trend (ms)
            </h4>
            {loading && !metrics ? (
              <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                Loading chart...
              </div>
            ) : chartData.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                No latency data yet. Click “Check Now” to capture a sample.
              </div>
            ) : (
              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient
                        id="latencyFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#6366f1"
                          stopOpacity={0.35}
                        />
                        <stop
                          offset="95%"
                          stopColor="#6366f1"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis
                      dataKey="time"
                      stroke="#64748b"
                      tick={{ fontSize: 11 }}
                    />
                    <YAxis
                      stroke="#64748b"
                      tick={{ fontSize: 11 }}
                      unit="ms"
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                        color: '#e2e8f0',
                      }}
                      labelFormatter={(_, payload) =>
                        payload?.[0]?.payload?.fullTime || ''
                      }
                      formatter={(value, _name, props) => [
                        `${value} ms (HTTP ${props?.payload?.statusCode ?? 'ERR'})`,
                        'Latency',
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="latency"
                      stroke="#818cf8"
                      strokeWidth={2}
                      fill="url(#latencyFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Recent Logs Table */}
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recent Probe Logs
            </h4>
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/80 text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Checked At</th>
                    <th className="px-3 py-2.5 font-medium">Result</th>
                    <th className="px-3 py-2.5 font-medium">HTTP</th>
                    <th className="px-3 py-2.5 font-medium">Latency</th>
                    <th className="px-3 py-2.5 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 bg-slate-900/40">
                  {loading && !metrics ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-6 text-center text-slate-500"
                      >
                        Loading probe logs...
                      </td>
                    </tr>
                  ) : recentLogsNewestFirst.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-6 text-center text-slate-500"
                      >
                        No logs recorded in this time window.
                      </td>
                    </tr>
                  ) : (
                    recentLogsNewestFirst.slice(0, 15).map((log) => (
                      <tr key={log._id} className="hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-3 py-2 text-slate-300">
                          {formatDateTime(log.checkedAt)}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`font-medium ${
                              log.isUp ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {log.isUp ? 'UP' : 'DOWN'}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-300">
                          {log.statusCode ?? 'ERR'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-300">
                          {formatLatency(log.responseTimeMs)}
                        </td>
                        <td className="px-3 py-2 text-slate-400">
                          {log.errorMessage || 'OK'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatBox({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
      <div className="text-[11px] uppercase tracking-wider text-slate-400">
        {label}
      </div>
      <div className="mt-1 text-base font-semibold text-slate-100">{value}</div>
    </div>
  );
}

/** Incident triage queue with status transitions and dirty/saved note indicators. */
function IncidentsView({
  incidents,
  statusFilter,
  loading,
  loadError,
  notesDraft,
  onDraftChange,
  onRevertDraft,
  onFilterChange,
  onUpdateIncident,
}) {
  const [savingId, setSavingId] = useState(null);

  const getDraftValue = (incident) =>
    Object.prototype.hasOwnProperty.call(notesDraft, incident._id)
      ? notesDraft[incident._id]
      : incident.rootCauseNotes || '';

  const handleSaveNotes = async (incident) => {
    setSavingId(incident._id);
    try {
      await onUpdateIncident(incident._id, {
        rootCauseNotes: getDraftValue(incident),
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleStatusTransition = async (incident, nextStatus) => {
    setSavingId(incident._id);
    try {
      await onUpdateIncident(incident._id, {
        status: nextStatus,
        rootCauseNotes: getDraftValue(incident),
      });
    } finally {
      setSavingId(null);
    }
  };

  const filters = ['all', 'open', 'investigating', 'resolved'];

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label="Filter incidents by status"
        className="flex flex-wrap items-center gap-2"
      >
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={statusFilter === f}
            onClick={() => onFilterChange(f)}
            className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
              statusFilter === f
                ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {loading ? (
        <div
          aria-busy="true"
          aria-label="Loading incidents"
          className="space-y-4"
        >
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <div className="h-4 w-48 animate-pulse rounded bg-slate-800" />
              <div className="mt-2 h-3 w-72 animate-pulse rounded bg-slate-800/70" />
              <div className="mt-4 h-14 w-full animate-pulse rounded-lg bg-slate-950/80" />
            </div>
          ))}
        </div>
      ) : loadError && incidents.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-500/30 bg-rose-500/5 px-6 py-14 text-center">
          <AlertTriangle
            className="h-7 w-7 text-rose-400"
            aria-hidden="true"
          />
          <h3 className="mt-3 text-sm font-semibold text-slate-200">
            Could not load incidents
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Check your connection to the backend API and try refreshing.
          </p>
        </div>
      ) : incidents.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-16 text-center">
          <CheckCircle2
            className="h-8 w-8 text-emerald-400"
            aria-hidden="true"
          />
          <h3 className="mt-3 text-sm font-semibold text-slate-200">
            {statusFilter === 'all'
              ? 'No incidents found'
              : `No ${statusFilter} incidents`}
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            {statusFilter === 'all'
              ? 'Incidents are automatically opened after 3 consecutive failed probes.'
              : 'Try switching back to All to inspect other incident records.'}
          </p>
          {statusFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onFilterChange('all')}
              className="mt-3 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Show all incidents
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {incidents.map((incident) => {
            const badgeStyle =
              INCIDENT_STATUS_META[incident.status] ||
              INCIDENT_STATUS_META.open;
            const isBusy = savingId === incident._id;
            const savedValue = incident.rootCauseNotes || '';
            const draftValue = getDraftValue(incident);
            const isDirty = draftValue !== savedValue;
            const textareaId = `incident-notes-${incident._id}`;

            return (
              <div
                key={incident._id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertOctagon
                        className="h-4 w-4 shrink-0 text-rose-400"
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-semibold text-slate-100">
                        {incident.endpointId?.name || 'Deleted Monitor'}
                      </h3>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${badgeStyle}`}
                      >
                        {incident.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {incident.endpointId?.url || '—'}
                    </p>
                    <p className="mt-2 rounded-lg bg-slate-950/70 px-3 py-2 text-xs text-rose-200">
                      {incident.failureReason}
                    </p>
                  </div>

                  <div className="text-right text-xs text-slate-400">
                    <div>Started {formatTimeAgo(incident.startedAt)}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {formatDateTime(incident.startedAt)}
                    </div>
                    {incident.resolvedAt && (
                      <div className="mt-1 text-[11px] text-emerald-400">
                        Resolved {formatTimeAgo(incident.resolvedAt)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor={textareaId}
                      className="text-xs font-medium text-slate-400"
                    >
                      Root Cause / Post-Mortem Notes
                    </label>
                    {isDirty ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                        Unsaved changes
                      </span>
                    ) : savedValue.trim() ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Saved
                      </span>
                    ) : null}
                  </div>
                  <textarea
                    id={textareaId}
                    rows={2}
                    placeholder="Document what caused this outage and how it was mitigated..."
                    value={draftValue}
                    onChange={(e) => onDraftChange(incident, e.target.value)}
                    className={`w-full rounded-lg border bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none ${
                      isDirty
                        ? 'border-amber-500/60 focus:border-amber-400'
                        : 'border-slate-700 focus:border-indigo-500'
                    }`}
                  />
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy || !isDirty}
                      onClick={() => handleSaveNotes(incident)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      {isBusy ? 'Saving...' : 'Save Notes'}
                    </button>
                    {isDirty && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRevertDraft(incident._id)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Revert
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {incident.status === 'open' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleStatusTransition(incident, 'investigating')
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        <Search className="h-3.5 w-3.5" aria-hidden="true" />
                        Mark Investigating
                      </button>
                    )}
                    {incident.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleStatusTransition(incident, 'resolved')
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Mark Resolved
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Main PulseWatch operational dashboard (/dashboard).
 * Handles live KPI summary, monitor CRUD & search/filtering,
 * durable status-change alert feed with opt-in browser notifications,
 * manual checks, metrics detail modal, incident triage with preserved
 * note drafts, and safe navigation back to Home (/).
 */
export default function DashboardPage({ onNavigate }) {
  // Active tab & fetched API state
  const [activeTab, setActiveTab] = useState('monitors');
  const [summary, setSummary] = useState(null);
  const [endpoints, setEndpoints] = useState([]);
  // Key incident rows by the filter that fetched them so stale rows never flash
  const [incidentsState, setIncidentsState] = useState({
    filter: null,
    data: [],
  });
  // Lifted incident note drafts so switching tabs never loses typed notes
  const [notesDraft, setNotesDraft] = useState({});

  // Durable alert feed & opt-in desktop notifications
  const [alerts, setAlerts] = useState([]);
  const [unreadAlertCount, setUnreadAlertCount] = useState(0);
  const [alertsReady, setAlertsReady] = useState(false);
  const [alertsError, setAlertsError] = useState('');
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [markingAlertId, setMarkingAlertId] = useState(null);
  const [desktopPermission, setDesktopPermission] = useState(
    getInitialNotificationPermission
  );
  const [desktopAlertsEnabled, setDesktopAlertsEnabled] = useState(() => {
    const initialPerm = getInitialNotificationPermission();
    return initialPerm === 'granted' && readStoredDesktopEnabled();
  });

  // Filters & refresh controls
  const [monitorFilter, setMonitorFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [incidentFilter, setIncidentFilter] = useState('all');
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Loading, error & toast feedback
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const [toast, setToast] = useState(null);

  // Interactive modal & action state
  const [checkingId, setCheckingId] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEndpoint, setEditingEndpoint] = useState(null);
  const [selectedEndpointId, setSelectedEndpointId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmLeaveHome, setConfirmLeaveHome] = useState(false);

  // Request-cancellation, sequence, and alert-deduplication refs
  const loadRequestIdRef = useRef(0);
  const activeAbortRef = useRef(null);
  const hasSeededAlertsRef = useRef(false);
  const notifiedIdsRef = useRef(null);
  const desktopEnabledRef = useRef(desktopAlertsEnabled);

  useEffect(() => {
    desktopEnabledRef.current = desktopAlertsEnabled;
  }, [desktopAlertsEnabled]);

  const unsavedDraftCount = Object.keys(notesDraft).length;

  /** Display a transient toast banner for action feedback. */
  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
  }, []);

  /** Auto-dismiss toast notifications after 3.5 seconds. */
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Warn before closing or reloading the browser tab with unsaved incident drafts. */
  useEffect(() => {
    if (unsavedDraftCount === 0) return;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [unsavedDraftCount]);

  /** Abort any in-flight dashboard request on unmount. */
  useEffect(() => {
    return () => activeAbortRef.current?.abort();
  }, []);

  /** Seed or emit deduplicated OS browser notifications for newly recorded alert events. */
  const processAlertsPayload = useCallback((alertsPayload) => {
    if (!alertsPayload) return;

    const incomingAlerts = alertsPayload.alerts;
    setAlerts(incomingAlerts);
    setUnreadAlertCount(alertsPayload.unreadCount);
    setAlertsReady(true);
    setAlertsError('');

    if (notifiedIdsRef.current === null) {
      notifiedIdsRef.current = readStoredNotifiedIds();
    }
    const seen = notifiedIdsRef.current;

    // Seed existing alerts on first load so refreshing never replays old notifications
    if (!hasSeededAlertsRef.current) {
      hasSeededAlertsRef.current = true;
      incomingAlerts.forEach((a) => seen.add(a._id));
      writeStoredNotifiedIds(seen);
      return;
    }

    const unseenUnread = incomingAlerts.filter(
      (a) => !a.isRead && !seen.has(a._id)
    );

    // Track all newly observed IDs right away so toggling desktop alerts later won't replay them
    if (unseenUnread.length > 0) {
      unseenUnread.forEach((a) => seen.add(a._id));
      writeStoredNotifiedIds(seen);
    }

    if (
      unseenUnread.length === 0 ||
      !desktopEnabledRef.current ||
      !isNotificationSupported() ||
      window.Notification.permission !== 'granted'
    ) {
      return;
    }

    try {
      if (unseenUnread.length > 3) {
        const note = new window.Notification(
          `PulseWatch: ${unseenUnread.length} new status changes`,
          {
            body: unseenUnread
              .slice(0, 3)
              .map((a) => `${a.endpointName}: ${a.title}`)
              .join('\n'),
            tag: 'pulsewatch-batch',
          }
        );
        note.onclick = () => {
          window.focus();
          setIsAlertsOpen(true);
          note.close();
        };
        return;
      }

      // Show oldest -> newest so notifications appear in chronological order
      [...unseenUnread].reverse().forEach((alert) => {
        const note = new window.Notification(
          `${alert.endpointName} — ${alert.title}`,
          {
            body: alert.message,
            tag: `pulsewatch-alert-${alert._id}`,
          }
        );
        note.onclick = () => {
          window.focus();
          setIsAlertsOpen(true);
          note.close();
        };
      });
    } catch {
      // Ignore Notification constructor failures on restricted browsers
    }
  }, []);

  /**
   * Fetch summary KPIs, all monitors, filtered incidents, and alerts in parallel.
   * Alert-feed failures stay isolated inside the bell popover so core monitoring still renders.
   */
  const fetchAlertsIsolated = useCallback(async (signal) => {
    try {
      const result = await fetchAlerts({ limit: 30, signal });
      return { ok: true, result };
    } catch (err) {
      if (isCanceledError(err) || signal?.aborted) {
        return { canceled: true };
      }
      return {
        ok: false,
        error:
          err?.response?.status === 404
            ? 'Finish adding /api/alerts from Step 5E to enable the feed.'
            : extractApiError(err),
      };
    }
  }, []);

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;
      const requestId = ++loadRequestIdRef.current;

      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const [summaryData, endpointsData, incidentsData, alertsOutcome] =
          await Promise.all([
            fetchSummary(24, { signal: controller.signal }),
            fetchEndpoints({ signal: controller.signal }),
            fetchIncidents(incidentFilter, { signal: controller.signal }),
            fetchAlertsIsolated(controller.signal),
          ]);

        if (requestId !== loadRequestIdRef.current || controller.signal.aborted) {
          return;
        }

        setSummary(summaryData);
        setEndpoints(endpointsData);
        setIncidentsState({ filter: incidentFilter, data: incidentsData });
        setErrorBanner('');

        if (alertsOutcome.ok) {
          processAlertsPayload(alertsOutcome.result);
        } else if (!alertsOutcome.canceled) {
          setAlertsError(alertsOutcome.error);
          setAlertsReady(true);
        }
      } catch (err) {
        if (
          isCanceledError(err) ||
          requestId !== loadRequestIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        setErrorBanner(
          `Unable to reach PulseWatch API: ${extractApiError(err)}. Make sure the backend server is running on port 5001.`
        );
      } finally {
        if (requestId === loadRequestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [incidentFilter, fetchAlertsIsolated, processAlertsPayload]
  );

  /**
   * Initial load and reload whenever incidentFilter changes.
   * Uses async-only state updates to comply with React 19's set-state-in-effect rule.
   */
  useEffect(() => {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    const requestId = ++loadRequestIdRef.current;

    const run = async () => {
      try {
        const [summaryData, endpointsData, incidentsData, alertsOutcome] =
          await Promise.all([
            fetchSummary(24, { signal: controller.signal }),
            fetchEndpoints({ signal: controller.signal }),
            fetchIncidents(incidentFilter, { signal: controller.signal }),
            fetchAlertsIsolated(controller.signal),
          ]);

        if (requestId !== loadRequestIdRef.current || controller.signal.aborted) {
          return;
        }

        setSummary(summaryData);
        setEndpoints(endpointsData);
        setIncidentsState({ filter: incidentFilter, data: incidentsData });
        setErrorBanner('');

        if (alertsOutcome.ok) {
          processAlertsPayload(alertsOutcome.result);
        } else if (!alertsOutcome.canceled) {
          setAlertsError(alertsOutcome.error);
          setAlertsReady(true);
        }
      } catch (err) {
        if (
          isCanceledError(err) ||
          requestId !== loadRequestIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        setErrorBanner(
          `Unable to reach PulseWatch API: ${extractApiError(err)}. Make sure the backend server is running on port 5001.`
        );
      } finally {
        if (requestId === loadRequestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };

    run();

    return () => controller.abort();
  }, [incidentFilter, fetchAlertsIsolated, processAlertsPayload]);

  /** Poll dashboard data silently every 15 seconds while auto-refresh is enabled. */
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => loadAll({ silent: true }), 15000);
    return () => clearInterval(interval);
  }, [autoRefresh, loadAll]);

  /** Enable or disable opt-in browser desktop notifications (per browser). */
  const handleToggleDesktopAlerts = async () => {
    if (!isNotificationSupported()) {
      setDesktopPermission('unsupported');
      return;
    }

    if (desktopAlertsEnabled) {
      setDesktopAlertsEnabled(false);
      writeStoredDesktopEnabled(false);
      showToast('Desktop alerts disabled for this browser');
      return;
    }

    let currentPermission = window.Notification.permission;
    if (currentPermission === 'default') {
      currentPermission = await window.Notification.requestPermission();
    }
    setDesktopPermission(currentPermission);

    if (currentPermission === 'granted') {
      // Mark currently visible alerts as seen so enabling doesn't replay old alerts
      if (notifiedIdsRef.current === null) {
        notifiedIdsRef.current = readStoredNotifiedIds();
      }
      alerts.forEach((a) => notifiedIdsRef.current.add(a._id));
      writeStoredNotifiedIds(notifiedIdsRef.current);

      setDesktopAlertsEnabled(true);
      writeStoredDesktopEnabled(true);
      showToast('Desktop alerts enabled for this browser');
    } else if (currentPermission === 'denied') {
      setDesktopAlertsEnabled(false);
      writeStoredDesktopEnabled(false);
      showToast('Notifications blocked in browser settings', 'error');
    }
  };

  /** Fire one safe test notification to confirm OS delivery settings. */
  const handleSendTestNotification = () => {
    if (
      !isNotificationSupported() ||
      window.Notification.permission !== 'granted'
    ) {
      showToast('Enable desktop alerts first', 'error');
      return;
    }

    try {
      const note = new window.Notification('PulseWatch — Test alert', {
        body: 'Desktop alerts are working in this browser while PulseWatch is open.',
        tag: 'pulsewatch-test',
      });
      note.onclick = () => {
        window.focus();
        note.close();
      };
      showToast('Test desktop notification sent');
    } catch {
      showToast('Could not display browser notification', 'error');
    }
  };

  /** Mark one alert event as read on the server. */
  const handleMarkAlertRead = async (alertId) => {
    setMarkingAlertId(alertId);
    try {
      const { alert, unreadCount } = await markAlertReadApi(alertId);
      setAlerts((prev) =>
        prev.map((item) =>
          item._id === alertId
            ? { ...item, isRead: true, readAt: alert?.readAt || new Date().toISOString() }
            : item
        )
      );
      setUnreadAlertCount(unreadCount);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setMarkingAlertId(null);
    }
  };

  /** Mark all unread alert events as read on the server. */
  const handleMarkAllAlertsRead = async () => {
    setMarkingAllRead(true);
    try {
      const { unreadCount } = await markAllAlertsReadApi();
      const nowIso = new Date().toISOString();
      setAlerts((prev) =>
        prev.map((item) =>
          item.isRead ? item : { ...item, isRead: true, readAt: nowIso }
        )
      );
      setUnreadAlertCount(unreadCount);
      showToast('All alerts marked as read');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setMarkingAllRead(false);
    }
  };

  /** Navigate back to / while protecting unsaved incident note drafts. */
  const handleHomeClick = (e) => {
    if (!shouldHandleLinkClick(e)) return;
    e.preventDefault();
    if (unsavedDraftCount > 0) {
      setConfirmLeaveHome(true);
      return;
    }
    onNavigate?.('/');
  };

  /** Change the incident status filter and show refresh state immediately. */
  const handleIncidentFilterChange = (nextFilter) => {
    if (nextFilter === incidentFilter) return;
    setErrorBanner('');
    setRefreshing(true);
    setIncidentFilter(nextFilter);
  };

  /** Track unsaved edits for a specific incident note, clearing entries that match saved text. */
  const handleDraftChange = useCallback((incident, value) => {
    const savedValue = incident.rootCauseNotes || '';
    setNotesDraft((prev) => {
      if (value === savedValue) {
        if (!(incident._id in prev)) return prev;
        const next = { ...prev };
        delete next[incident._id];
        return next;
      }
      return { ...prev, [incident._id]: value };
    });
  }, []);

  /** Discard an unsaved note draft and revert back to the last saved backend text. */
  const handleRevertDraft = useCallback((incidentId) => {
    setNotesDraft((prev) => {
      if (!(incidentId in prev)) return prev;
      const next = { ...prev };
      delete next[incidentId];
      return next;
    });
  }, []);

  // Fast endpoint lookup map for alert rows
  const endpointsById = useMemo(
    () => new Map(endpoints.map((ep) => [String(ep._id), ep])),
    [endpoints]
  );

  // Derive filtered monitor list from status filter + search query
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasActiveMonitorFilters =
    monitorFilter !== 'all' || normalizedQuery.length > 0;

  const filteredEndpoints = useMemo(() => {
    return endpoints.filter((ep) => {
      const matchesStatus =
        monitorFilter === 'all'
          ? true
          : monitorFilter === 'paused'
            ? !ep.isActive
            : ep.isActive && ep.currentStatus === monitorFilter;

      if (!matchesStatus) return false;
      if (!normalizedQuery) return true;

      return (
        ep.name.toLowerCase().includes(normalizedQuery) ||
        ep.url.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [endpoints, monitorFilter, normalizedQuery]);

  // Show loading skeletons while switching incident filters so stale rows don't flash
  const isIncidentsLoading =
    !errorBanner && (loading || incidentsState.filter !== incidentFilter);
  const visibleIncidents =
    incidentsState.filter === incidentFilter ? incidentsState.data : [];

  const selectedEndpoint = useMemo(
    () => endpoints.find((e) => e._id === selectedEndpointId) || null,
    [endpoints, selectedEndpointId]
  );

  /** Create a new monitor or save changes to an existing monitor. */
  const handleSaveEndpoint = async (payload) => {
    if (editingEndpoint) {
      await updateEndpoint(editingEndpoint._id, payload);
      showToast(`Updated "${payload.name}"`);
    } else {
      await createEndpoint(payload);
      showToast(`Created monitor "${payload.name}"`);
    }
    setEditingEndpoint(null);
    await loadAll({ silent: true });
  };

  /** Pause or resume background polling for a monitor. */
  const handleToggleActive = async (ep) => {
    try {
      await updateEndpoint(ep._id, { isActive: !ep.isActive });
      showToast(
        ep.isActive ? `Paused "${ep.name}"` : `Resumed "${ep.name}"`
      );
      await loadAll({ silent: true });
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  /** Permanently delete the confirmed monitor and clean up related local state. */
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);

    try {
      await deleteEndpoint(target._id);

      if (selectedEndpointId === target._id) setSelectedEndpointId(null);

      // Clear any unsaved note drafts belonging to the deleted monitor's incidents
      const deletedIncidentIds = new Set(
        incidentsState.data
          .filter((inc) => inc.endpointId?._id === target._id)
          .map((inc) => inc._id)
      );
      if (deletedIncidentIds.size > 0) {
        setNotesDraft((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const incId of deletedIncidentIds) {
            if (incId in next) {
              delete next[incId];
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }

      setDeleteTarget(null);
      showToast(`Deleted "${target.name}"`);
      await loadAll({ silent: true });
    } catch (err) {
      setDeleteTarget(null);
      showToast(extractApiError(err), 'error');
    } finally {
      setDeleting(false);
    }
  };

  /** Trigger an immediate live probe against an endpoint and refresh the dashboard. */
  const handleCheckNow = async (endpointId) => {
    setCheckingId(endpointId);
    try {
      const { endpoint, checkLog } = await checkEndpointNow(endpointId);
      const msg = checkLog.isUp
        ? `${endpoint.name} is UP (HTTP ${checkLog.statusCode} in ${checkLog.responseTimeMs}ms)`
        : `${endpoint.name} check FAILED (${checkLog.errorMessage})`;
      showToast(msg, checkLog.isUp ? 'success' : 'error');
      await loadAll({ silent: true });
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setCheckingId(null);
    }
  };

  /** Persist incident note edits or status transitions to the API. */
  const handleUpdateIncident = async (id, payload) => {
    const submittedNotes = payload.rootCauseNotes;
    try {
      await updateIncident(id, payload);
      if (submittedNotes !== undefined) {
        setNotesDraft((prev) => {
          if (!(id in prev) || prev[id] !== submittedNotes) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
      showToast(payload.status ? 'Incident updated' : 'Incident notes saved');
      await loadAll({ silent: true });
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const filterTabs = [
    { key: 'all', label: 'All', count: endpoints.length },
    {
      key: 'up',
      label: 'Operational',
      count: endpoints.filter((e) => e.isActive && e.currentStatus === 'up')
        .length,
    },
    {
      key: 'degraded',
      label: 'Degraded',
      count: endpoints.filter(
        (e) => e.isActive && e.currentStatus === 'degraded'
      ).length,
    },
    {
      key: 'down',
      label: 'Down',
      count: endpoints.filter((e) => e.isActive && e.currentStatus === 'down')
        .length,
    },
    {
      key: 'paused',
      label: 'Paused',
      count: endpoints.filter((e) => !e.isActive).length,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          {/* Brand & Home Navigation */}
          <div className="flex items-center gap-3">
            <a
              href="/"
              onClick={handleHomeClick}
              className="flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600/20 ring-1 ring-indigo-500/40">
                <Activity
                  className="h-5 w-5 text-indigo-400"
                  aria-hidden="true"
                />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-50">
                  PulseWatch
                </h1>
                <p className="text-[11px] text-slate-400">
                  API Health &amp; Incident Dashboard
                </p>
              </div>
            </a>

            <a
              href="/"
              onClick={handleHomeClick}
              className="hidden items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:inline-flex"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              Home
            </a>
          </div>

          {/* Primary Actions & Alerts Bell */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={autoRefresh}
              onClick={() => setAutoRefresh((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                autoRefresh
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              Auto-refresh: {autoRefresh ? 'ON (15s)' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => loadAll({ silent: true })}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>

            <AlertsBellMenu
              alerts={alerts}
              unreadCount={unreadAlertCount}
              alertsError={alertsError}
              alertsReady={alertsReady}
              markingAllRead={markingAllRead}
              markingAlertId={markingAlertId}
              desktopPermission={desktopPermission}
              desktopAlertsEnabled={desktopAlertsEnabled}
              endpointsById={endpointsById}
              isOpen={isAlertsOpen}
              onToggleOpen={() => setIsAlertsOpen((open) => !open)}
              onClose={() => setIsAlertsOpen(false)}
              onMarkRead={handleMarkAlertRead}
              onMarkAllRead={handleMarkAllAlertsRead}
              onToggleDesktopAlerts={handleToggleDesktopAlerts}
              onSendTestNotification={handleSendTestNotification}
              onOpenMonitorMetrics={(endpointId) => {
                setIsAlertsOpen(false);
                setSelectedEndpointId(endpointId);
              }}
            />

            <button
              type="button"
              onClick={() => {
                setEditingEndpoint(null);
                setIsFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Monitor
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {errorBanner && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorBanner}</span>
          </div>
        )}

        <KpiStrip summary={summary} loading={loading} />

        {/* View Switcher Tabs */}
        <div className="flex items-center justify-between border-b border-slate-800">
          <div
            role="tablist"
            aria-label="Dashboard views"
            className="flex gap-6"
          >
            <button
              id="tab-monitors"
              type="button"
              role="tab"
              aria-selected={activeTab === 'monitors'}
              aria-controls="panel-monitors"
              onClick={() => setActiveTab('monitors')}
              className={`border-b-2 pb-3 text-sm font-medium transition ${
                activeTab === 'monitors'
                  ? 'border-indigo-500 text-indigo-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Monitors ({endpoints.length})
            </button>
            <button
              id="tab-incidents"
              type="button"
              role="tab"
              aria-selected={activeTab === 'incidents'}
              aria-controls="panel-incidents"
              onClick={() => setActiveTab('incidents')}
              className={`inline-flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition ${
                activeTab === 'incidents'
                  ? 'border-indigo-500 text-indigo-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Incidents
              {summary?.openIncidents > 0 && (
                <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                  {summary.openIncidents}
                </span>
              )}
              {unsavedDraftCount > 0 && (
                <span
                  title={`${unsavedDraftCount} unsaved incident note ${unsavedDraftCount === 1 ? 'draft' : 'drafts'}`}
                  aria-label={`${unsavedDraftCount} unsaved incident note ${unsavedDraftCount === 1 ? 'draft' : 'drafts'}`}
                  className="h-2 w-2 rounded-full bg-amber-400"
                />
              )}
            </button>
          </div>
        </div>

        {/* Monitors View */}
        {activeTab === 'monitors' ? (
          <div
            id="panel-monitors"
            role="tabpanel"
            aria-labelledby="tab-monitors"
            className="space-y-4"
          >
            {/* Status Filter Pills + Search Input */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Filter monitors by status"
                className="flex flex-wrap items-center gap-2"
              >
                {filterTabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={monitorFilter === tab.key}
                    onClick={() => setMonitorFilter(tab.key)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      monitorFilter === tab.key
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name or URL..."
                  aria-label="Search monitors by name or URL"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 py-1.5 pl-8 pr-8 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear monitor search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {normalizedQuery && endpoints.length > 0 && (
              <p className="text-xs text-slate-400">
                Showing {filteredEndpoints.length} of {endpoints.length}{' '}
                monitors
              </p>
            )}

            {/* Monitor Grid States: Loading, Error, Empty, No Filter Match, Populated */}
            {loading && endpoints.length === 0 ? (
              <div
                aria-busy="true"
                aria-label="Loading monitors"
                className="grid grid-cols-1 gap-4 md:grid-cols-2"
              >
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"
                  >
                    <div className="h-4 w-40 animate-pulse rounded bg-slate-800" />
                    <div className="mt-2 h-3 w-56 animate-pulse rounded bg-slate-800/70" />
                    <div className="mt-4 h-12 w-full animate-pulse rounded-lg bg-slate-950/80" />
                  </div>
                ))}
              </div>
            ) : errorBanner && endpoints.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-rose-500/30 bg-rose-500/5 py-14 text-center">
                <AlertTriangle
                  className="mx-auto h-7 w-7 text-rose-400"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-slate-200">
                  Could not load monitors
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Verify the backend server is running and click Refresh.
                </p>
              </div>
            ) : endpoints.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 py-14 text-center">
                <p className="text-sm text-slate-300">
                  No monitors configured yet.
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Add an HTTP/HTTPS endpoint to start tracking uptime and latency.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingEndpoint(null);
                    setIsFormOpen(true);
                  }}
                  className="mt-3 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Add your first monitor
                </button>
              </div>
            ) : filteredEndpoints.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 py-14 text-center">
                <p className="text-sm text-slate-300">
                  No monitors match your current filter or search.
                </p>
                {hasActiveMonitorFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setMonitorFilter('all');
                      setSearchQuery('');
                    }}
                    className="mt-3 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredEndpoints.map((ep) => (
                  <div
                    key={ep._id}
                    className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-slate-700"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-slate-100">
                            {ep.name}
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-slate-400">
                            {ep.method} • {ep.url}
                          </p>
                        </div>
                        <StatusBadge
                          status={ep.currentStatus}
                          isActive={ep.isActive}
                        />
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-950/70 p-2.5 text-xs">
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Latency
                          </div>
                          <div className="mt-0.5 font-mono font-medium text-slate-200">
                            {formatLatency(ep.lastResponseTimeMs)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Interval
                          </div>
                          <div className="mt-0.5 font-medium text-slate-200">
                            {ep.intervalSeconds}s
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-500">
                            Last Check
                          </div>
                          <div className="mt-0.5 font-medium text-slate-200">
                            {formatTimeAgo(ep.lastCheckedAt)}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedEndpointId(ep._id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                        >
                          <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                          Metrics
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCheckNow(ep._id)}
                          disabled={checkingId === ep._id}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-50"
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 ${
                              checkingId === ep._id ? 'animate-spin' : ''
                            }`}
                          />
                          Check Now
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title={ep.isActive ? 'Pause monitor' : 'Resume monitor'}
                          aria-label={
                            ep.isActive
                              ? `Pause ${ep.name}`
                              : `Resume ${ep.name}`
                          }
                          onClick={() => handleToggleActive(ep)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                        >
                          {ep.isActive ? (
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          title="Edit monitor"
                          aria-label={`Edit ${ep.name}`}
                          onClick={() => {
                            setEditingEndpoint(ep);
                            setIsFormOpen(true);
                          }}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          title="Delete monitor"
                          aria-label={`Delete ${ep.name}`}
                          onClick={() => setDeleteTarget(ep)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div
            id="panel-incidents"
            role="tabpanel"
            aria-labelledby="tab-incidents"
          >
            <IncidentsView
              incidents={visibleIncidents}
              statusFilter={incidentFilter}
              loading={isIncidentsLoading}
              loadError={Boolean(errorBanner)}
              notesDraft={notesDraft}
              onDraftChange={handleDraftChange}
              onRevertDraft={handleRevertDraft}
              onFilterChange={handleIncidentFilterChange}
              onUpdateIncident={handleUpdateIncident}
            />
          </div>
        )}
      </main>

      {/* Modals & Confirmation Dialogs */}
      <EndpointFormModal
        isOpen={isFormOpen}
        initialData={editingEndpoint}
        onClose={() => {
          setIsFormOpen(false);
          setEditingEndpoint(null);
        }}
        onSubmit={handleSaveEndpoint}
      />

      <EndpointDetailModal
        endpoint={selectedEndpoint}
        onClose={() => setSelectedEndpointId(null)}
        onCheckNow={handleCheckNow}
        checkingId={checkingId}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete monitor?"
        description={
          deleteTarget
            ? `This will permanently delete "${deleteTarget.name}" along with all of its check logs and incident history. This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Monitor"
        loadingLabel="Deleting..."
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        isOpen={confirmLeaveHome}
        title="Leave dashboard with unsaved notes?"
        description={`You have ${unsavedDraftCount} unsaved incident note ${unsavedDraftCount === 1 ? 'draft' : 'drafts'}. Returning to the home page will discard ${unsavedDraftCount === 1 ? 'it' : 'them'}.`}
        confirmLabel="Leave Page"
        cancelLabel="Stay Here"
        danger={false}
        onConfirm={() => {
          setConfirmLeaveHome(false);
          onNavigate?.('/');
        }}
        onCancel={() => setConfirmLeaveHome(false)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.type === 'error'
              ? 'border-rose-500/40 bg-rose-950/95 text-rose-100'
              : 'border-emerald-500/40 bg-emerald-950/95 text-emerald-100'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="h-4 w-4 text-rose-400" aria-hidden="true" />
          ) : (
            <CheckCircle2
              className="h-4 w-4 text-emerald-400"
              aria-hidden="true"
            />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}