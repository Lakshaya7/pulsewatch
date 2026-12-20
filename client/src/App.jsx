import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Activity,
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
} from 'lucide-react';
import {
  fetchSummary,
  fetchEndpoints,
  createEndpoint,
  updateEndpoint,
  deleteEndpoint,
  checkEndpointNow,
  fetchIncidents,
  updateIncident,
  extractApiError,
} from './api/client';
import { formatLatency, formatTimeAgo } from './utils/format';
import KpiStrip from './components/KpiStrip';
import StatusBadge from './components/StatusBadge';
import EndpointFormModal from './components/EndpointFormModal';
import EndpointDetailModal from './components/EndpointDetailModal';
import IncidentsView from './components/IncidentsView';

export default function App() {
  const [activeTab, setActiveTab] = useState('monitors');
  const [summary, setSummary] = useState(null);
  const [endpoints, setEndpoints] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [monitorFilter, setMonitorFilter] = useState('all');
  const [incidentFilter, setIncidentFilter] = useState('all');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const [toast, setToast] = useState(null);

  const [checkingId, setCheckingId] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEndpoint, setEditingEndpoint] = useState(null);
  const [selectedEndpointId, setSelectedEndpointId] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const [summaryData, endpointsData, incidentsData] = await Promise.all([
          fetchSummary(24),
          fetchEndpoints(),
          fetchIncidents(incidentFilter),
        ]);
        setSummary(summaryData);
        setEndpoints(endpointsData);
        setIncidents(incidentsData);
        setErrorBanner('');
      } catch (err) {
        setErrorBanner(
          `Unable to reach PulseWatch API: ${extractApiError(err)}. Make sure the backend server is running on port 5001.`
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [incidentFilter]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Auto-refresh dashboard every 15 seconds while enabled
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => loadAll({ silent: true }), 15000);
    return () => clearInterval(interval);
  }, [autoRefresh, loadAll]);

  const filteredEndpoints = useMemo(() => {
    if (monitorFilter === 'all') return endpoints;
    if (monitorFilter === 'paused') return endpoints.filter((e) => !e.isActive);
    return endpoints.filter(
      (e) => e.isActive && e.currentStatus === monitorFilter
    );
  }, [endpoints, monitorFilter]);

  const selectedEndpoint = useMemo(
    () => endpoints.find((e) => e._id === selectedEndpointId) || null,
    [endpoints, selectedEndpointId]
  );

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

  const handleDelete = async (ep) => {
    const confirmed = window.confirm(
      `Delete "${ep.name}" and all of its check logs & incidents?`
    );
    if (!confirmed) return;

    try {
      await deleteEndpoint(ep._id);
      if (selectedEndpointId === ep._id) setSelectedEndpointId(null);
      showToast(`Deleted "${ep.name}"`);
      await loadAll({ silent: true });
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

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

  const handleUpdateIncident = async (id, payload) => {
    try {
      await updateIncident(id, payload);
      showToast('Incident updated');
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
      count: endpoints.filter((e) => e.isActive && e.currentStatus === 'up').length,
    },
    {
      key: 'degraded',
      label: 'Degraded',
      count: endpoints.filter((e) => e.isActive && e.currentStatus === 'degraded').length,
    },
    {
      key: 'down',
      label: 'Down',
      count: endpoints.filter((e) => e.isActive && e.currentStatus === 'down').length,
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
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600/20 ring-1 ring-indigo-500/40">
              <Activity className="h-5 w-5 text-indigo-400" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-50">
                PulseWatch
              </h1>
              <p className="text-[11px] text-slate-400">
                API Health & Incident Dashboard
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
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
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingEndpoint(null);
                setIsFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Monitor
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {errorBanner && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}

        <KpiStrip summary={summary} loading={loading} />

        {/* View switcher */}
        <div className="flex items-center justify-between border-b border-slate-800">
          <nav className="flex gap-6">
            <button
              type="button"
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
              type="button"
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
            </button>
          </nav>
        </div>

        {/* Monitors View */}
        {activeTab === 'monitors' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {filterTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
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

            {loading && endpoints.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 py-14 text-center text-sm text-slate-400">
                Loading monitors...
              </div>
            ) : filteredEndpoints.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 py-14 text-center">
                <p className="text-sm text-slate-300">No monitors match this filter.</p>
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
                          <BarChart3 className="h-3.5 w-3.5" />
                          Metrics
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCheckNow(ep._id)}
                          disabled={checkingId === ep._id}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-50"
                        >
                          <RefreshCw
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
                          onClick={() => handleToggleActive(ep)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                        >
                          {ep.isActive ? (
                            <Pause className="h-3.5 w-3.5" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          title="Edit monitor"
                          onClick={() => {
                            setEditingEndpoint(ep);
                            setIsFormOpen(true);
                          }}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete monitor"
                          onClick={() => handleDelete(ep)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <IncidentsView
            incidents={incidents}
            statusFilter={incidentFilter}
            onFilterChange={setIncidentFilter}
            onUpdateIncident={handleUpdateIncident}
          />
        )}
      </main>

      {/* Modals */}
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

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.type === 'error'
              ? 'border-rose-500/40 bg-rose-950/95 text-rose-100'
              : 'border-emerald-500/40 bg-emerald-950/95 text-emerald-100'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="h-4 w-4 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}