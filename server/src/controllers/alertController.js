import AlertEvent from '../models/AlertEvent.js';
import {
  getConfiguredWebhookChannels,
  sendAlertWebhooks,
} from '../services/webhookService.js';

// GET /api/alerts?limit=30&unreadOnly=true|false
export const getAlerts = async (req, res, next) => {
  try {
    const rawLimit = req.query.limit;
    const limit = rawLimit !== undefined ? Number(rawLimit) : 30;

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({
        error: 'limit must be a whole number between 1 and 100',
      });
    }

    const filter = {};
    if (req.query.unreadOnly !== undefined) {
      if (req.query.unreadOnly !== 'true' && req.query.unreadOnly !== 'false') {
        return res.status(400).json({
          error: "Invalid unreadOnly filter. Use 'true' or 'false'",
        });
      }
      if (req.query.unreadOnly === 'true') {
        filter.isRead = false;
      }
    }

    const [alerts, unreadCount] = await Promise.all([
      AlertEvent.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      AlertEvent.countDocuments({ isRead: false }),
    ]);

    res.status(200).json({
      count: alerts.length,
      unreadCount,
      data: alerts,
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/alerts/:id/read
export const markAlertRead = async (req, res, next) => {
  try {
    const existing = await AlertEvent.findById(req.params.id);

    if (!existing) {
      return res.status(404).json({ error: 'Alert event not found' });
    }

    if (!existing.isRead) {
      existing.isRead = true;
      existing.readAt = new Date();
      await existing.save();
    }

    const unreadCount = await AlertEvent.countDocuments({ isRead: false });

    res.status(200).json({
      data: existing,
      unreadCount,
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/alerts/read-all
export const markAllAlertsRead = async (req, res, next) => {
  try {
    const result = await AlertEvent.updateMany(
      { isRead: false },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      }
    );

    res.status(200).json({
      updatedCount: result.modifiedCount || 0,
      unreadCount: 0,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/alerts/test-webhook
export const sendTestWebhook = async (req, res, next) => {
  try {
    const channels = getConfiguredWebhookChannels();

    if (channels.length === 0) {
      return res.status(400).json({
        error:
          'No webhook channel configured. Set ALERT_WEBHOOK_URL or NTFY_TOPIC_URL in server/.env and restart the server.',
      });
    }

    const testAlert = {
      _id: 'test-webhook',
      endpointId: 'test-endpoint',
      endpointName: 'PulseWatch Test Monitor',
      endpointUrl: 'https://example.com/health',
      eventType: 'recovered',
      severity: 'recovery',
      previousStatus: 'down',
      nextStatus: 'up',
      title: 'Test webhook alert',
      message:
        'Your away-from-dashboard webhook integration is configured and working.',
      createdAt: new Date(),
    };

    const results = await sendAlertWebhooks(testAlert);
    const allSucceeded = results.length > 0 && results.every((r) => r.ok);

    res.status(allSucceeded ? 200 : 502).json({
      ok: allSucceeded,
      channels,
      results,
    });
  } catch (error) {
    next(error);
  }
};