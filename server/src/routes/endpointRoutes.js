import { Router } from 'express';
import {
  getEndpoints,
  getEndpointById,
  createEndpoint,
  updateEndpoint,
  deleteEndpoint,
  getSummary,
  triggerManualCheck,
  getEndpointMetricsHandler,
} from '../controllers/endpointController.js';
import { validateBody, validateObjectId } from '../middleware/validate.js';
import {
  createEndpointSchema,
  updateEndpointSchema,
} from '../validators/schemas.js';

const router = Router();

router.get('/summary', getSummary);
router.get('/', getEndpoints);
router.get('/:id', validateObjectId('id'), getEndpointById);
router.get('/:id/metrics', validateObjectId('id'), getEndpointMetricsHandler);
router.post('/', validateBody(createEndpointSchema), createEndpoint);
router.post('/:id/check', validateObjectId('id'), triggerManualCheck);
router.patch(
  '/:id',
  validateObjectId('id'),
  validateBody(updateEndpointSchema),
  updateEndpoint
);
router.delete('/:id', validateObjectId('id'), deleteEndpoint);

export default router;