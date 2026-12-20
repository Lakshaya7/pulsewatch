import { useEffect, useState, useRef } from 'react';
import { X, RefreshCw, ExternalLink } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  fetchEndpointMetrics,
  extractApiError,
  isCanceledError,
} from '../api/client';
import {
  formatShortTime,
  formatDateTime,
  formatLatency,
} from '../utils/format';
import StatusBadge from './StatusBadge';

const WINDOWS = [
  { label: '1h', value: 1 },
  { label: '6h', value: 6 },
  { label: '24h', value: 24 },
  { label: '7d', value: 168 },
];

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function EndpointDetailModal({
  endpoint,
  onClose,
  onCheckNow,
  checkingId,
}) {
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

  // Dialog keyboard handling (Escape to close, Tab trap, initial & restored focus)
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
      if (previouslyFocused instanceof HTMLElement) {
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
          {/* Time window pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Performance Metrics
            </h3>
            <div
              role="group"
              aria-label="Metrics time window"
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1"
            >
              {WINDOWS.map((w) => (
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
                        `${value} ms (HTTP ${props.payload.statusCode})`,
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