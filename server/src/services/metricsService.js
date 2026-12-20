import mongoose from 'mongoose';
import Endpoint from '../models/Endpoint.js';
import CheckLog from '../models/CheckLog.js';
import Incident from '../models/Incident.js';

export const getEndpointMetrics = async (endpointId, hours = 24) => {
  const objectId = new mongoose.Types.ObjectId(String(endpointId));
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);

  const [statsResult, recentLogs] = await Promise.all([
    CheckLog.aggregate([
      {
        $match: {
          endpointId: objectId,
          checkedAt: { $gte: since },
        },
      },
      {
        $group: {
          _id: null,
          totalChecks: { $sum: 1 },
          upChecks: { $sum: { $cond: ['$isUp', 1, 0] } },
          avgLatencyMs: { $avg: '$responseTimeMs' },
          minLatencyMs: { $min: '$responseTimeMs' },
          maxLatencyMs: { $max: '$responseTimeMs' },
        },
      },
    ]),
    CheckLog.find({ endpointId: objectId, checkedAt: { $gte: since } })
      .sort({ checkedAt: -1 })
      .limit(50)
      .select('statusCode responseTimeMs isUp errorMessage checkedAt')
      .lean(),
  ]);

  const raw = statsResult[0] || {
    totalChecks: 0,
    upChecks: 0,
    avgLatencyMs: null,
    minLatencyMs: null,
    maxLatencyMs: null,
  };

  const downChecks = raw.totalChecks - raw.upChecks;
  const uptimePercent =
    raw.totalChecks > 0
      ? Number(((raw.upChecks / raw.totalChecks) * 100).toFixed(2))
      : null;

  return {
    windowHours: hours,
    summary: {
      totalChecks: raw.totalChecks,
      upChecks: raw.upChecks,
      downChecks,
      uptimePercent,
      avgLatencyMs: raw.avgLatencyMs !== null ? Math.round(raw.avgLatencyMs) : null,
      minLatencyMs: raw.minLatencyMs,
      maxLatencyMs: raw.maxLatencyMs,
    },
    // Chronological order (oldest -> newest) so charts draw cleanly left-to-right
    timeline: recentLogs.reverse(),
  };
};

export const getDashboardSummary = async (hours = 24) => {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);

  const [endpoints, openIncidents, overallStats] = await Promise.all([
    Endpoint.find().select('isActive currentStatus').lean(),
    Incident.countDocuments({ status: { $in: ['open', 'investigating'] } }),
    CheckLog.aggregate([
      { $match: { checkedAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          totalChecks: { $sum: 1 },
          upChecks: { $sum: { $cond: ['$isUp', 1, 0] } },
          avgLatencyMs: { $avg: '$responseTimeMs' },
        },
      },
    ]),
  ]);

  const counts = endpoints.reduce(
    (acc, ep) => {
      if (!ep.isActive) {
        acc.paused += 1;
      } else {
        acc[ep.currentStatus] = (acc[ep.currentStatus] || 0) + 1;
      }
      return acc;
    },
    { up: 0, degraded: 0, down: 0, pending: 0, paused: 0 }
  );

  const stats = overallStats[0] || {
    totalChecks: 0,
    upChecks: 0,
    avgLatencyMs: null,
  };

  return {
    windowHours: hours,
    totalEndpoints: endpoints.length,
    ...counts,
    openIncidents,
    overallUptimePercent:
      stats.totalChecks > 0
        ? Number(((stats.upChecks / stats.totalChecks) * 100).toFixed(2))
        : null,
    avgLatencyMs: stats.avgLatencyMs !== null ? Math.round(stats.avgLatencyMs) : null,
  };
};
