import { Router } from 'express';
import {
  getIncidents,
  updateIncident,
} from '../controllers/incidentController.js';
import { validateBody, validateObjectId } from '../middleware/validate.js';
import { updateIncidentSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', getIncidents);
router.patch(
  '/:id',
  validateObjectId('id'),
  validateBody(updateIncidentSchema),
  updateIncident
);

export default router;