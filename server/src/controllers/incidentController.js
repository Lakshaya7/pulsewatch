import Incident from '../models/Incident.js';

const VALID_INCIDENT_STATUSES = ['open', 'investigating', 'resolved'];

const ALLOWED_TRANSITIONS = {
  open: ['investigating', 'resolved'],
  investigating: ['resolved'],
  resolved: [],
};

// GET /api/incidents?status=open|investigating|resolved
export const getIncidents = async (req, res, next) => {
  try {
    const filter = {};
    const { status } = req.query;

    if (status !== undefined) {
      if (!VALID_INCIDENT_STATUSES.includes(status)) {
        return res.status(400).json({
          error: `Invalid status filter. Use one of: ${VALID_INCIDENT_STATUSES.join(', ')}`,
        });
      }
      filter.status = status;
    }

    const incidents = await Incident.find(filter)
      .populate('endpointId', 'name url currentStatus')
      .sort({ startedAt: -1 })
      .lean();

    res.status(200).json({ count: incidents.length, data: incidents });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/incidents/:id
export const updateIncident = async (req, res, next) => {
  try {
    const { status, rootCauseNotes } = req.body;
    const incident = await Incident.findById(req.params.id);

    if (!incident) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    if (status !== undefined && status !== incident.status) {
      const allowed = ALLOWED_TRANSITIONS[incident.status] || [];
      if (!allowed.includes(status)) {
        return res.status(409).json({
          error: `Cannot transition incident from '${incident.status}' to '${status}'`,
        });
      }

      incident.status = status;
      if (status === 'resolved') {
        incident.resolvedAt = new Date();
      }
    }

    if (rootCauseNotes !== undefined) {
      incident.rootCauseNotes = rootCauseNotes;
    }

    await incident.save();
    await incident.populate('endpointId', 'name url currentStatus');

    res.status(200).json({ data: incident });
  } catch (error) {
    next(error);
  }
};