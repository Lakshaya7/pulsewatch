import cron from 'node-cron';
import Endpoint from '../models/Endpoint.js';
import CheckLog from '../models/CheckLog.js';
import Incident from '../models/Incident.js';
import AlertEvent from '../models/AlertEvent.js';
import { sendAlertWebhooks } from './webhookService.js';

const FAILURE_THRESHOLD = 3;
const DEGRADED_LATENCY_MS = 1500;
const INTERVAL_TOLERANCE_MS = 2000;
const FLAP_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes for up <-> degraded oscillations

const MAJOR_EVENT_TYPES = new Set([
  'down',
  'recovered',
  'recovered_degraded',
]);

let schedulerTask = null;
let isShuttingDown = false;
const inFlightChecks = new Set();

// Classify a status transition into a human-readable alert payload (or null to suppress)
const buildAlertPayload = ({
  endpoint,
  previousStatus,
  nextStatus,
  result,
  incidentOpened,
  incidentResolved,
}) => {
  if (previousStatus === nextStatus && !incidentOpened && !incidentResolved) {
    return null;
  }

  // Suppress initial baseline check from 'pending' unless it jumps straight to 'down'
  if (
    previousStatus === 'pending' &&
    nextStatus !== 'down' &&
    !incidentOpened &&
    !incidentResolved
  ) {
    return null;
  }

  if (nextStatus === 'down' && (previousStatus !== 'down' || incidentOpened)) {
    return {
      eventType: 'down',
      severity: 'critical',
      title: 'Endpoint is down',
      message: `${endpoint.consecutiveFailures} consecutive failures: ${result.errorMessage}`,
    };
  }

  if (
    (previousStatus === 'down' && nextStatus === 'degraded') ||
    (incidentResolved && nextStatus === 'degraded')
  ) {
    return {
      eventType: 'recovered_degraded',
      severity: 'warning',
      title: 'Probe recovered; still degraded',
      message: `HTTP ${result.statusCode} in ${result.responseTimeMs} ms. Open incident auto-resolved, though response time is still >= ${DEGRADED_LATENCY_MS} ms.`,
    };
  }

  if (
    (previousStatus === 'down' && nextStatus === 'up') ||
    (incidentResolved && nextStatus === 'up')
  ) {
    return {
      eventType: 'recovered',
      severity: 'recovery',
      title: 'Recovered — back operational',
      message: `HTTP ${result.statusCode} in ${result.responseTimeMs} ms. Endpoint is healthy again.`,
    };
  }

  if (previousStatus === 'up' && nextStatus === 'degraded') {
    return {
      eventType: 'degraded',
      severity: 'warning',
      title: 'Endpoint degraded',
      message: result.isUp
        ? `Slow response: HTTP ${result.statusCode} in ${result.responseTimeMs} ms (threshold ${DEGRADED_LATENCY_MS} ms).`
        : `Check failed (${endpoint.consecutiveFailures}/${FAILURE_THRESHOLD} before down): ${result.errorMessage}`,
    };
  }

  if (previousStatus === 'degraded' && nextStatus === 'up') {
    return {
      eventType: 'up_from_degraded',
      severity: 'recovery',
      title: 'Back to operational',
      message: `HTTP ${result.statusCode} in ${result.responseTimeMs} ms (below ${DEGRADED_LATENCY_MS} ms threshold).`,
    };
  }

  return null;
};

// Persist a status-change AlertEvent with flap cooldown on non-major oscillations
const recordStatusTransitionAlert = async (context) => {
  const payload = buildAlertPayload(context);
  if (!payload) return null;

  const { endpoint, previousStatus, nextStatus } = context;
  const isMajor = MAJOR_EVENT_TYPES.has(payload.eventType);

  if (!isMajor) {
    const cooldownSince = new Date(Date.now() - FLAP_COOLDOWN_MS);
    const recentAlerts = await AlertEvent.find({
      endpointId: endpoint._id,
      createdAt: { $gte: cooldownSince },
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    // Any major event (down / recovered / recovered_degraded) resets flap suppression
    const alertsSinceLastMajor = [];
    for (const alert of recentAlerts) {
      if (MAJOR_EVENT_TYPES.has(alert.eventType)) break;
      alertsSinceLastMajor.push(alert);
    }

    const priorSameType = alertsSinceLastMajor.find(
      (alert) => alert.eventType === payload.eventType
    );

    if (priorSameType) {
      await AlertEvent.findByIdAndUpdate(priorSameType._id, {
        $inc: { suppressedFlapCount: 1 },
      });
      return null;
    }
  }

  const createdAlert = await AlertEvent.create({
    endpointId: endpoint._id,
    endpointName: endpoint.name,
    endpointUrl: endpoint.url,
    previousStatus,
    nextStatus,
    ...payload,
  });

  // Fire-and-forget so slow/failing webhook services never delay the poller
  void sendAlertWebhooks(createdAlert).catch((err) => {
    console.error('[Webhook] Unexpected dispatch error:', err.message);
  });

  return createdAlert;

};

// Send one HTTP probe with strict timeout handling
export const probeEndpoint = async (endpoint) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), endpoint.timeoutMs);
  const startTime = performance.now();

  try {
    const response = await fetch(endpoint.url, {
      method: endpoint.method,
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'PulseWatch/1.0',
      },
    });

    const responseTimeMs = Math.round(performance.now() - startTime);
    // Release the socket without buffering large response bodies into memory
    await response.body?.cancel().catch(() => {});

    const isUp = response.status === endpoint.expectedStatus;
    const errorMessage = isUp
      ? null
      : `Expected HTTP ${endpoint.expectedStatus} but received ${response.status}`;

    return {
      statusCode: response.status,
      responseTimeMs,
      isUp,
      errorMessage,
      checkedAt: new Date(),
    };
  } catch (error) {
    const responseTimeMs = Math.round(performance.now() - startTime);
    const isTimeout = error.name === 'AbortError';

    return {
      statusCode: null,
      responseTimeMs,
      isUp: false,
      errorMessage: isTimeout
        ? `Request timed out after ${endpoint.timeoutMs}ms`
        : error.cause?.message || error.message || 'Network error',
      checkedAt: new Date(),
    };
  } finally {
    clearTimeout(timeoutId);
  }
};

// Probe a single endpoint, store CheckLog, update status, manage incidents, and record alert event
export const checkEndpointById = async (endpointId) => {
  const idStr = String(endpointId);

  if (inFlightChecks.has(idStr)) {
    const error = new Error('A check is already in progress for this endpoint');
    error.statusCode = 409;
    throw error;
  }

  inFlightChecks.add(idStr);

  try {
    const endpoint = await Endpoint.findById(endpointId);
    if (!endpoint) {
      return null;
    }

    const previousStatus = endpoint.currentStatus;
    const result = await probeEndpoint(endpoint);

    const checkLog = await CheckLog.create({
      endpointId: endpoint._id,
      statusCode: result.statusCode,
      responseTimeMs: result.responseTimeMs,
      isUp: result.isUp,
      errorMessage: result.errorMessage,
      checkedAt: result.checkedAt,
    });

    endpoint.lastCheckedAt = result.checkedAt;
    endpoint.lastResponseTimeMs = result.responseTimeMs;

    let nextStatus = previousStatus;
    let incidentOpened = false;
    let incidentResolved = false;

    if (result.isUp) {
      endpoint.consecutiveFailures = 0;
      nextStatus =
        result.responseTimeMs >= DEGRADED_LATENCY_MS ? 'degraded' : 'up';
      endpoint.currentStatus = nextStatus;

      // Auto-resolve any open or investigating incidents on recovery
      const resolvedResult = await Incident.updateMany(
        {
          endpointId: endpoint._id,
          status: { $in: ['open', 'investigating'] },
        },
        {
          $set: {
            status: 'resolved',
            resolvedAt: result.checkedAt,
          },
        }
      );
      incidentResolved = (resolvedResult?.modifiedCount || 0) > 0;
    } else {
      endpoint.consecutiveFailures += 1;
      nextStatus =
        endpoint.consecutiveFailures >= FAILURE_THRESHOLD ? 'down' : 'degraded';
      endpoint.currentStatus = nextStatus;

      // Auto-open an incident only after 3 consecutive failures (and avoid duplicates)
      if (endpoint.consecutiveFailures >= FAILURE_THRESHOLD) {
        const activeIncident = await Incident.exists({
          endpointId: endpoint._id,
          status: { $in: ['open', 'investigating'] },
        });

        if (!activeIncident) {
          await Incident.create({
            endpointId: endpoint._id,
            status: 'open',
            startedAt: result.checkedAt,
            failureReason: `${endpoint.consecutiveFailures} consecutive failures: ${result.errorMessage}`,
          });
          incidentOpened = true;
        }
      }
    }

    await endpoint.save();

    // Non-blocking alert persistence so a notification error never hides a real probe result
    let alertEvent = null;
    try {
      alertEvent = await recordStatusTransitionAlert({
        endpoint,
        previousStatus,
        nextStatus,
        result,
        incidentOpened,
        incidentResolved,
      });
    } catch (alertErr) {
      console.error(
        `[Alerts] Failed to record transition alert for ${endpoint.name}:`,
        alertErr.message
      );
    }

    return { endpoint, checkLog, alertEvent };
  } finally {
    inFlightChecks.delete(idStr);
  }
};

// Check all active endpoints whose interval has elapsed
export const runScheduledChecks = async () => {
  if (isShuttingDown) return;

  try {
    const activeEndpoints = await Endpoint.find({ isActive: true }).lean();
    const now = Date.now();

    const dueEndpoints = activeEndpoints.filter((ep) => {
      if (inFlightChecks.has(String(ep._id))) return false;
      if (!ep.lastCheckedAt) return true;
      const elapsedMs = now - new Date(ep.lastCheckedAt).getTime();
      return elapsedMs >= ep.intervalSeconds * 1000 - INTERVAL_TOLERANCE_MS;
    });

    if (dueEndpoints.length === 0) return;

    const outcomes = await Promise.allSettled(
      dueEndpoints.map((ep) => checkEndpointById(ep._id))
    );

    const failedRuns = outcomes.filter((o) => o.status === 'rejected');
    if (failedRuns.length > 0) {
      console.error(
        `[Poller] ${failedRuns.length}/${dueEndpoints.length} checks failed unexpectedly`
      );
    }
  } catch (error) {
    console.error('[Poller] Scheduler tick failed:', error.message);
  }
};

export const startScheduler = () => {
  if (schedulerTask) return;

  isShuttingDown = false;
  schedulerTask = cron.schedule('*/30 * * * * *', runScheduledChecks, {
    name: 'pulsewatch-poller',
    noOverlap: true,
  });

  console.log('[Poller] Background monitor started (30s tick interval)');
};

export const stopScheduler = () => {
  isShuttingDown = true;
  if (schedulerTask) {
    schedulerTask.stop();
    schedulerTask.destroy();
    schedulerTask = null;
    console.log('[Poller] Background monitor stopped');
  }
};