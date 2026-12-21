import Endpoint from '../models/Endpoint.js';
import CheckLog from '../models/CheckLog.js';
import Incident from '../models/Incident.js';
import AlertEvent from '../models/AlertEvent.js';

import { checkEndpointById } from '../services/monitorService.js';
import {
  getEndpointMetrics,
  getDashboardSummary,
} from '../services/metricsService.js';

const VALID_STATUSES = ['up', 'down', 'degraded', 'pending'];

// GET /api/endpoints?status=up|down|degraded|pending&active=true|false
export const getEndpoints = async (req, res, next) => {
  try {
    const filter = {};
    const { status, active } = req.query;

    if (status !== undefined) {
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({
          error: `Invalid status filter. Use one of: ${VALID_STATUSES.join(', ')}`,
        });
      }
      filter.currentStatus = status;
    }

    if (active !== undefined) {
      if (active !== 'true' && active !== 'false') {
        return res.status(400).json({
          error: "Invalid active filter. Use 'true' or 'false'",
        });
      }
      filter.isActive = active === 'true';
    }

    const endpoints = await Endpoint.find(filter).sort({ createdAt: -1 }).lean();
    res.status(200).json({ count: endpoints.length, data: endpoints });
  } catch (error) {
    next(error);
  }
};

// GET /api/endpoints/:id
export const getEndpointById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const endpoint = await Endpoint.findById(id).lean();

    if (!endpoint) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }

    const recentLogs = await CheckLog.find({ endpointId: id })
      .sort({ checkedAt: -1 })
      .limit(20)
      .lean();

    res.status(200).json({ data: { ...endpoint, recentLogs } });
  } catch (error) {
    next(error);
  }
};

// POST /api/endpoints
export const createEndpoint = async (req, res, next) => {
  try {
    const endpoint = await Endpoint.create(req.body);
    res.status(201).json({ data: endpoint });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/endpoints/:id
export const updateEndpoint = async (req, res, next) => {
  try {
    const endpoint = await Endpoint.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { returnDocument: 'after', runValidators: true }
    );

    if (!endpoint) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }

    res.status(200).json({ data: endpoint });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/endpoints/:id
export const deleteEndpoint = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await Endpoint.findById(id).select('_id').lean();

    if (!existing) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }

    // Cascade delete all check logs and incidents belonging to this monitor
    await Promise.all([
      CheckLog.deleteMany({ endpointId: id }),
      Incident.deleteMany({ endpointId: id }),
      AlertEvent.deleteMany({ endpointId: id }),
      Endpoint.findByIdAndDelete(id),
    ]);

    res.status(200).json({
      message: 'Endpoint and related history deleted',
      deletedId: id,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/endpoints/summary?hours=24
export const getSummary = async (req, res, next) => {
  try {
    const rawHours = req.query.hours;
    const hours = rawHours !== undefined ? Number(rawHours) : 24;

    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
      return res.status(400).json({
        error: 'hours must be a whole number between 1 and 168 (7 days)',
      });
    }

    const summary = await getDashboardSummary(hours);
    res.status(200).json({ data: summary });
  } catch (error) {
    next(error);
  }
};

// POST /api/endpoints/:id/check
export const triggerManualCheck = async (req, res, next) => {
  try {
    const result = await checkEndpointById(req.params.id);

    if (!result) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }

    res.status(200).json({ data: result });
  } catch (error) {
    next(error);
  }
};

// GET /api/endpoints/:id/metrics?hours=24
export const getEndpointMetricsHandler = async (req, res, next) => {
  try {
    const { id } = req.params;
    const rawHours = req.query.hours;
    const hours = rawHours !== undefined ? Number(rawHours) : 24;

    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
      return res.status(400).json({
        error: 'hours must be a whole number between 1 and 168 (7 days)',
      });
    }

    const exists = await Endpoint.findById(id).select('_id').lean();
    if (!exists) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }

    const metrics = await getEndpointMetrics(id, hours);
    res.status(200).json({ data: metrics });
  } catch (error) {
    next(error);
  }
};