import mongoose from 'mongoose';

const alertEventSchema = new mongoose.Schema(
  {
    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
    },
    endpointName: {
      type: String,
      required: true,
      trim: true,
    },
    endpointUrl: {
      type: String,
      required: true,
      trim: true,
    },
    eventType: {
      type: String,
      enum: [
        'down',
        'degraded',
        'recovered',
        'recovered_degraded',
        'up_from_degraded',
      ],
      required: true,
    },
    severity: {
      type: String,
      enum: ['critical', 'warning', 'recovery'],
      required: true,
    },
    previousStatus: {
      type: String,
      enum: ['up', 'down', 'degraded', 'pending'],
      required: true,
    },
    nextStatus: {
      type: String,
      enum: ['up', 'down', 'degraded', 'pending'],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    suppressedFlapCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// Fast unread badge counts and unread-only feed filtering
alertEventSchema.index({ isRead: 1, createdAt: -1 });

// Fast per-endpoint cooldown lookups and cascade deletion
alertEventSchema.index({ endpointId: 1, createdAt: -1 });

// Single-field TTL index: auto-delete alert events older than 30 days
// (MongoDB can scan this backward for chronological feed sorting too)
alertEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2592000 });

export default mongoose.model('AlertEvent', alertEventSchema);