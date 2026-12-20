import { useEffect, useRef, useState } from 'react';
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

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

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

  // Dialog keyboard handling (Escape, Tab trap, initial & restored focus)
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
