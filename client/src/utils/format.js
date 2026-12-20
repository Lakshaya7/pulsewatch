export const formatTimeAgo = (isoDate) => {
  if (!isoDate) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
};

export const formatShortTime = (isoDate) => {
  if (!isoDate) return '—';
  return new Date(isoDate).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const formatDateTime = (isoDate) => {
  if (!isoDate) return '—';
  return new Date(isoDate).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

export const formatLatency = (ms) => {
  if (ms === null || ms === undefined) return '—';
  return `${ms} ms`;
};

export const STATUS_META = {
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

export const INCIDENT_STATUS_META = {
  open: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  investigating: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  resolved: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
};