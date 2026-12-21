import { Router } from 'express';
import {
  getAlerts,
  markAlertRead,
  markAllAlertsRead,
  sendTestWebhook,
} from '../controllers/alertController.js';
import { validateObjectId } from '../middleware/validate.js';

const router = Router();

router.get('/', getAlerts);

// Keep GET side-effect free while giving a clear hint if opened in a browser
router.get('/test-webhook', (req, res) => {
  res
    .status(405)
    .set('Allow', 'POST')
    .json({
      error:
        'Method Not Allowed: /api/alerts/test-webhook only accepts POST requests.',
      hint: 'Run this in your terminal: curl -X POST http://localhost:5001/api/alerts/test-webhook',
    });
});

router.post('/test-webhook', sendTestWebhook);
router.patch('/read-all', markAllAlertsRead);
router.patch('/:id/read', validateObjectId('id'), markAlertRead);

export default router;