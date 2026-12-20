import { Activity, ShieldCheck, Gauge, AlertTriangle } from 'lucide-react';
import { formatLatency } from '../utils/format';

export default function KpiStrip({ summary, loading }) {
  const cards = [
    {
      label: 'Total Monitors',
      value: summary ? summary.totalEndpoints : '—',
      sub: summary
        ? `${summary.up} up • ${summary.degraded} degraded • ${summary.down} down`
        : 'Loading monitors...',
      icon: Activity,
      accent: 'text-indigo-400',
    },
    {
      label: '24h Uptime',
      value:
        summary && summary.overallUptimePercent !== null
          ? `${summary.overallUptimePercent}%`
          : '—',
      sub: summary?.paused ? `${summary.paused} paused` : 'Across all checks',
      icon: ShieldCheck,
      accent: 'text-emerald-400',
    },
    {
      label: 'Avg Response Time',
      value: summary ? formatLatency(summary.avgLatencyMs) : '—',
      sub: `Last ${summary?.windowHours || 24}h window`,
      icon: Gauge,
      accent: 'text-sky-400',
    },
    {
      label: 'Open Incidents',
      value: summary ? summary.openIncidents : '—',
      sub:
        summary?.openIncidents > 0
          ? 'Needs investigation'
          : 'All systems healthy',
      icon: AlertTriangle,
      accent: summary?.openIncidents > 0 ? 'text-rose-400' : 'text-emerald-400',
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
            <Icon className={`h-4 w-4 ${accent}`} />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight text-slate-50">
            {loading && !summary ? '...' : value}
          </div>
          <p className="mt-1 text-xs text-slate-400">{sub}</p>
        </div>
      ))}
    </div>
  );
}
