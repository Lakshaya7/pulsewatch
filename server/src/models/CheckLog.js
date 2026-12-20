import mongoose from 'mongoose';

const checkLogSchema = new mongoose.Schema({
  endpointId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Endpoint',
    required: true,
  },
  statusCode: {
    type: Number,
    default: null,
  },
  responseTimeMs: {
    type: Number,
    required: true,
    min: 0,
  },
  isUp: {
    type: Boolean,
    required: true,
  },
  errorMessage: {
    type: String,
    default: null,
  },
  checkedAt: {
    type: Date,
    default: Date.now,
  },
});


// Fast queries for an endpoint's recent check history & latency charts
checkLogSchema.index({ endpointId: 1, checkedAt: -1 });

// Single-field TTL index: MongoDB automatically deletes logs older than 7 days
checkLogSchema.index({ checkedAt: 1 }, { expireAfterSeconds: 604800 });

export default mongoose.model('CheckLog', checkLogSchema);