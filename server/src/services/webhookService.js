import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

// Default background webhook timeout (generous enough for cold TLS handshakes)
const DEFAULT_WEBHOOK_TIMEOUT_MS = 8000;
const MIN_WEBHOOK_TIMEOUT_MS = 1000;
const MAX_WEBHOOK_TIMEOUT_MS = 15000;

/**
 * Reads an optional WEBHOOK_TIMEOUT_MS override at call time (safe under ESM
 * hoisting before dotenv.config()) and clamps it between 1s and 15s.
 *
 * @returns {number} Timeout duration in milliseconds.
 */
const getWebhookTimeoutMs = () => {
  const raw = Number(process.env.WEBHOOK_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) {
    return DEFAULT_WEBHOOK_TIMEOUT_MS;
  }
  return Math.min(
    MAX_WEBHOOK_TIMEOUT_MS,
    Math.max(MIN_WEBHOOK_TIMEOUT_MS, Math.round(raw))
  );
};

// Alert accent colors for Discord embeds (decimal) and Slack attachments (hex)
const SEVERITY_COLORS = {
  critical: { hex: '#f43f5e', decimal: 0xf43f5e }, // rose-500
  warning: { hex: '#f59e0b', decimal: 0xf59e0b }, // amber-500
  recovery: { hex: '#10b981', decimal: 0x10b981 }, // emerald-500
};

// Push priority and emoji tag presets for ntfy.sh alerts
const NTFY_META = {
  critical: { priority: 'urgent', tags: 'rotating_light,red_circle' },
  warning: { priority: 'default', tags: 'warning,yellow_circle' },
  recovery: { priority: 'default', tags: 'white_check_mark,green_circle' },
};

/**
 * Safely truncates a string to fit provider field length limits.
 *
 * @param {unknown} value - Input value to stringify and truncate.
 * @param {number} maxLength - Maximum allowed character count.
 * @returns {string} Truncated string.
 */
const truncate = (value, maxLength) => {
  const str = String(value ?? '');
  return str.length <= maxLength ? str : `${str.slice(0, maxLength - 3)}...`;
};

/**
 * Converts arbitrary text into a printable ASCII header value to prevent
 * invalid-header errors on ntfy.sh requests (strips CR/LF and non-ASCII chars).
 *
 * @param {unknown} value - Raw header text.
 * @param {string} [fallback='PulseWatch Alert'] - Fallback when sanitized text is empty.
 * @returns {string} Sanitized header string.
 */
const toSafeHeaderValue = (value, fallback = 'PulseWatch Alert') => {
  const cleaned = String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, 200);

  return cleaned || fallback;
};

/**
 * Validates that an environment variable holds a well-formed http:// or https:// URL.
 *
 * @param {string | undefined} raw - Candidate URL string.
 * @returns {URL | null} Parsed URL object, or null if blank/invalid.
 */
const parseValidHttpUrl = (raw) => {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

/**
 * Detects whether a generic ALERT_WEBHOOK_URL points to Discord, Slack, or a custom receiver.
 *
 * @param {URL} parsedUrl - Validated webhook destination URL.
 * @returns {'discord' | 'slack' | 'webhook'} Detected provider channel.
 */
const detectWebhookChannel = (parsedUrl) => {
  const host = parsedUrl.hostname.toLowerCase();
  const path = parsedUrl.pathname.toLowerCase();

  const isDiscordHost =
    host === 'discord.com' ||
    host === 'discordapp.com' ||
    host.endsWith('.discord.com') ||
    host.endsWith('.discordapp.com');

  if (isDiscordHost && path.includes('/api/webhooks/')) {
    return 'discord';
  }

  if (host === 'hooks.slack.com') {
    return 'slack';
  }

  return 'webhook';
};

/**
 * Reads configured webhook destinations at call time so ES Module import
 * hoisting before dotenv.config() never misses values loaded from server/.env.
 *
 * @returns {Array<{ channel: 'discord' | 'slack' | 'webhook' | 'ntfy', url: string }>} Active targets.
 */
const getWebhookTargets = () => {
  const targets = [];

  const rawWebhook = process.env.ALERT_WEBHOOK_URL?.trim();
  if (rawWebhook) {
    const parsed = parseValidHttpUrl(rawWebhook);
    if (parsed) {
      targets.push({
        channel: detectWebhookChannel(parsed),
        url: parsed.toString(),
      });
    } else {
      console.warn(
        '[Webhook] Ignoring invalid ALERT_WEBHOOK_URL (must be http:// or https://)'
      );
    }
  }

  const rawNtfy = process.env.NTFY_TOPIC_URL?.trim();
  if (rawNtfy) {
    const parsed = parseValidHttpUrl(rawNtfy);
    if (parsed) {
      targets.push({
        channel: 'ntfy',
        url: parsed.toString(),
      });
    } else {
      console.warn(
        '[Webhook] Ignoring invalid NTFY_TOPIC_URL (must be http:// or https://)'
      );
    }
  }

  return targets;
};

/**
 * Returns only the names of configured channels (safe for startup logs and
 * API responses—never exposes secret URLs or private ntfy topic names).
 *
 * @returns {Array<'discord' | 'slack' | 'webhook' | 'ntfy'>} Configured channel labels.
 */
export const getConfiguredWebhookChannels = () =>
  getWebhookTargets().map((t) => t.channel);

/**
 * Normalizes a Mongoose AlertEvent document or plain object into a predictable shape.
 *
 * @param {object} alertEvent - Alert event document or plain object.
 * @returns {object} Normalized alert payload.
 */
const normalizeAlert = (alertEvent) => {
  const raw =
    typeof alertEvent?.toObject === 'function'
      ? alertEvent.toObject()
      : alertEvent || {};

  return {
    id: raw._id ? String(raw._id) : null,
    endpointId: raw.endpointId ? String(raw.endpointId) : null,
    endpointName: raw.endpointName || 'Unknown Monitor',
    endpointUrl: raw.endpointUrl || '',
    eventType: raw.eventType || 'degraded',
    severity: raw.severity || 'warning',
    previousStatus: raw.previousStatus || 'pending',
    nextStatus: raw.nextStatus || 'degraded',
    title: raw.title || 'Status changed',
    message: raw.message || '',
    createdAt: raw.createdAt
      ? new Date(raw.createdAt).toISOString()
      : new Date().toISOString(),
  };
};

/**
 * Builds provider-specific HTTP headers and body payload for one alert event.
 *
 * @param {'discord' | 'slack' | 'webhook' | 'ntfy'} channel - Target channel type.
 * @param {object} alert - Normalized alert payload.
 * @returns {{ headers: Record<string, string>, body: string }} Request headers and serialized body.
 */
const buildRequestForTarget = (channel, alert) => {
  const color = SEVERITY_COLORS[alert.severity] || SEVERITY_COLORS.warning;

  if (channel === 'discord') {
    return {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'PulseWatch',
        // Prevent monitor names or error text from triggering @everyone/@here pings
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: truncate(`${alert.endpointName} — ${alert.title}`, 256),
            description: truncate(alert.message, 4096),
            color: color.decimal,
            fields: [
              {
                name: 'Transition',
                value: `${alert.previousStatus} → ${alert.nextStatus}`,
                inline: true,
              },
              {
                name: 'Severity',
                value: alert.severity.toUpperCase(),
                inline: true,
              },
              {
                name: 'Endpoint',
                value: truncate(alert.endpointUrl || '—', 1024),
                inline: false,
              },
            ],
            footer: { text: 'PulseWatch Alert' },
            timestamp: alert.createdAt,
          },
        ],
      }),
    };
  }

  if (channel === 'slack') {
    return {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `[PulseWatch] ${alert.endpointName}: ${alert.title}`,
        attachments: [
          {
            color: color.hex,
            title: `${alert.endpointName} — ${alert.title}`,
            text: alert.message,
            fields: [
              {
                title: 'Transition',
                value: `${alert.previousStatus} → ${alert.nextStatus}`,
                short: true,
              },
              {
                title: 'Severity',
                value: alert.severity.toUpperCase(),
                short: true,
              },
              {
                title: 'Endpoint',
                value: alert.endpointUrl || '—',
                short: false,
              },
            ],
            footer: 'PulseWatch',
            ts: Math.floor(new Date(alert.createdAt).getTime() / 1000),
          },
        ],
      }),
    };
  }

  if (channel === 'ntfy') {
    const meta = NTFY_META[alert.severity] || NTFY_META.warning;
    const body = [
      alert.message,
      `Transition: ${alert.previousStatus} -> ${alert.nextStatus}`,
      alert.endpointUrl ? `URL: ${alert.endpointUrl}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        Title: toSafeHeaderValue(`${alert.endpointName}: ${alert.title}`),
        Priority: meta.priority,
        Tags: meta.tags,
      },
      body,
    };
  }

  // Generic JSON webhook (custom receiver, Make, Zapier, webhook.site, etc.)
  return {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'pulsewatch',
      alertId: alert.id,
      endpointId: alert.endpointId,
      endpointName: alert.endpointName,
      endpointUrl: alert.endpointUrl,
      eventType: alert.eventType,
      severity: alert.severity,
      previousStatus: alert.previousStatus,
      nextStatus: alert.nextStatus,
      title: alert.title,
      message: alert.message,
      createdAt: alert.createdAt,
    }),
  };
};

/**
 * Extracts optional Basic Auth credentials from a webhook URL (useful for
 * self-hosted authenticated ntfy or custom endpoints) without throwing on malformed escapes.
 *
 * @param {URL} parsedUrl - Validated destination URL.
 * @returns {string | undefined} HTTP basic auth string ("user:pass") or undefined.
 */
const buildAuthOption = (parsedUrl) => {
  if (!parsedUrl.username && !parsedUrl.password) return undefined;
  try {
    return `${decodeURIComponent(parsedUrl.username)}:${decodeURIComponent(parsedUrl.password)}`;
  } catch {
    return `${parsedUrl.username}:${parsedUrl.password}`;
  }
};

/**
 * Sends an HTTP/HTTPS POST request using Node's native transport with explicit
 * IPv4 selection for hostnames so broken IPv6 routes never stall delivery under
 * Undici/fetch Happy Eyeballs. Preserves IPv6 only for IPv6 URL literals.
 *
 * @param {string} urlString - Validated http:// or https:// destination URL.
 * @param {{ headers: Record<string, string>, body: string, timeoutMs: number }} options - Request options.
 * @returns {Promise<{ statusCode: number }>} Resolves with the HTTP response status code.
 */
const postWithTimeout = (urlString, { headers, body, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const parsedUrl = new URL(urlString);
    const transport = parsedUrl.protocol === 'https:' ? https : http;
    const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, '');
    const family = isIP(hostname) === 6 ? 6 : 4;
    const payload = Buffer.from(String(body ?? ''), 'utf8');

    let settled = false;
    let timeoutId = null;

    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      fn(value);
    };

    const req = transport.request(
      {
        hostname,
        port: parsedUrl.port || undefined,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: 'POST',
        auth: buildAuthOption(parsedUrl),
        headers: {
          ...headers,
          'Content-Length': payload.length,
        },
        family,
        // Avoid lingering keep-alive sockets across nodemon restarts or shutdowns
        agent: false,
      },
      (res) => {
        // Ignore socket errors while draining the unused response body
        res.on('error', () => {});
        res.resume();
        done(resolve, { statusCode: res.statusCode ?? 0 });
      }
    );

    // Total wall-clock deadline covering DNS, TCP, TLS, and response headers
    timeoutId = setTimeout(() => {
      const timeoutError = new Error(`Timed out after ${timeoutMs}ms`);
      timeoutError.name = 'TimeoutError';
      req.destroy(timeoutError);
    }, timeoutMs);

    req.on('error', (err) => done(reject, err));
    req.end(payload);
  });

/**
 * Delivers a normalized alert payload to one configured webhook target.
 * Logs only channel names, timings, and safe error codes (never secret URLs).
 *
 * @param {{ channel: string, url: string }} target - Target channel metadata and URL.
 * @param {object} alert - Normalized alert payload.
 * @returns {Promise<{ channel: string, ok: boolean, statusCode: number | null, error?: string }>} Delivery outcome.
 */
const sendToSingleTarget = async (target, alert) => {
  const timeoutMs = getWebhookTimeoutMs();
  const startTime = performance.now();

  try {
    const { headers, body } = buildRequestForTarget(target.channel, alert);

    const { statusCode } = await postWithTimeout(target.url, {
      headers,
      body,
      timeoutMs,
    });

    if (statusCode < 200 || statusCode >= 300) {
      const error = `HTTP ${statusCode}`;
      const elapsedMs = Math.round(performance.now() - startTime);
      console.error(
        `[Webhook] ${target.channel} delivery failed (${error} in ${elapsedMs}ms) for "${alert.endpointName}"`
      );
      return {
        channel: target.channel,
        ok: false,
        statusCode,
        error,
      };
    }

    return {
      channel: target.channel,
      ok: true,
      statusCode,
    };
  } catch (error) {
    const elapsedMs = Math.round(performance.now() - startTime);
    const isTimeout =
      error?.name === 'AbortError' || error?.name === 'TimeoutError';
    // Native node:http/https errors expose network codes directly on error.code
    const causeCode = error?.cause?.code || error?.code;
    const safeError = isTimeout
      ? `Timed out after ${timeoutMs}ms`
      : `${causeCode || error?.name || 'Network error'} in ${elapsedMs}ms`;

    console.error(
      `[Webhook] ${target.channel} delivery failed (${safeError}) for "${alert.endpointName}"`
    );
    return {
      channel: target.channel,
      ok: false,
      statusCode: null,
      error: safeError,
    };
  }
};

/**
 * Dispatches an AlertEvent to all configured channels in parallel.
 * Never throws and never exposes configured webhook URLs or ntfy topic names.
 *
 * @param {object} alertEvent - Newly persisted AlertEvent document or plain object.
 * @returns {Promise<Array<{ channel: string, ok: boolean, statusCode: number | null, error?: string }>>} Per-channel results.
 */
export const sendAlertWebhooks = async (alertEvent) => {
  const targets = getWebhookTargets();
  if (targets.length === 0) return [];

  const alert = normalizeAlert(alertEvent);
  const settled = await Promise.allSettled(
    targets.map((target) => sendToSingleTarget(target, alert))
  );

  return settled.map((outcome, idx) =>
    outcome.status === 'fulfilled'
      ? outcome.value
      : {
          channel: targets[idx].channel,
          ok: false,
          statusCode: null,
          error: 'Unexpected dispatch error',
        }
  );
};