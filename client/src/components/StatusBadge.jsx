import { STATUS_META } from '../utils/format';

export default function StatusBadge({ status, isActive = true }) {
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