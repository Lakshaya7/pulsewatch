import { Router } from 'express';
import {
  getAlerts,
  markAlertRead,
  markAllAlertsRead,
} from '../controllers/alertController.js';
import { validateObjectId } from '../middleware/validate.js';

const router = Router();

router.get('/', getAlerts);
router.patch('/read-all', markAllAlertsRead);
router.patch('/:id/read', validateObjectId('id'), markAlertRead);

export default router;