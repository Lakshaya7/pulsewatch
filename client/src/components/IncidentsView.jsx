import { useState } from 'react';
import {
  CheckCircle2,
  Search,
  AlertOctagon,
  Save,
  RotateCcw,
  Check,
  AlertTriangle,
} from 'lucide-react';
import {
  INCIDENT_STATUS_META,
  formatDateTime,
  formatTimeAgo,
} from '../utils/format';

export default function IncidentsView({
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
      {/* Filter pills */}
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

                {/* Root cause notes editor */}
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
