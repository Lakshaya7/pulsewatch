import cron from 'node-cron';
import Endpoint from '../models/Endpoint.js';
import CheckLog from '../models/CheckLog.js';
import Incident from '../models/Incident.js';

const FAILURE_THRESHOLD = 3;
const DEGRADED_LATENCY_MS = 1500;
const INTERVAL_TOLERANCE_MS = 2000;

let schedulerTask = null;
let isShuttingDown = false;
const inFlightChecks = new Set();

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

// Probe a single endpoint, store its CheckLog, update status, and manage incidents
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

    if (result.isUp) {
      endpoint.consecutiveFailures = 0;
      endpoint.currentStatus =
        result.responseTimeMs >= DEGRADED_LATENCY_MS ? 'degraded' : 'up';

      // Auto-resolve any open or investigating incidents on recovery
      await Incident.updateMany(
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
    } else {
      endpoint.consecutiveFailures += 1;
      endpoint.currentStatus =
        endpoint.consecutiveFailures >= FAILURE_THRESHOLD ? 'down' : 'degraded';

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
        }
      }
    }

    await endpoint.save();
    return { endpoint, checkLog };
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
  // Runs every 30 seconds; node-cron v4 prevents overlapping ticks natively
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
