import { useState } from 'react';
import { X } from 'lucide-react';
import { extractApiError } from '../api/client';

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

export default function EndpointFormModal({
  isOpen,
  initialData,
  onClose,
  onSubmit,
}) {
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
  const [form, setForm] = useState(() => getInitialForm(initialData));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-100">
            {isEditing ? 'Edit Monitor' : 'Add New Monitor'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close monitor form"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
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

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Monitor Name
            </label>
            <input
              name="name"
              type="text"
              required
              maxLength={100}
              placeholder="e.g., Auth Service Health"
              value={form.name}
              onChange={handleChange}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Target URL (http / https)
            </label>
            <input
              name="url"
              type="url"
              required
              placeholder="https://api.example.com/health"
              value={form.url}
              onChange={handleChange}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                HTTP Method
              </label>
              <select
                name="method"
                value={form.method}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="GET">GET</option>
                <option value="HEAD">HEAD</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Check Interval
              </label>
              <select
                name="intervalSeconds"
                value={form.intervalSeconds}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value={30}>Every 30 seconds</option>
                <option value={60}>Every 1 minute</option>
                <option value={300}>Every 5 minutes</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Expected Status Code
              </label>
              <input
                name="expectedStatus"
                type="number"
                min={100}
                max={599}
                required
                value={form.expectedStatus}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Timeout (ms)
              </label>
              <input
                name="timeoutMs"
                type="number"
                min={1000}
                max={15000}
                step={500}
                required
                value={form.timeoutMs}
                onChange={handleChange}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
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