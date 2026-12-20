import mongoose from 'mongoose';

const endpointSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    url: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    method: {
      type: String,
      enum: ['GET', 'HEAD'],
      default: 'GET',
    },
    intervalSeconds: {
      type: Number,
      enum: [30, 60, 300],
      default: 60,
    },
    timeoutMs: {
      type: Number,
      default: 5000,
      min: 1000,
      max: 15000,
    },
    expectedStatus: {
      type: Number,
      default: 200,
      min: 100,
      max: 599,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    currentStatus: {
      type: String,
      enum: ['up', 'down', 'degraded', 'pending'],
      default: 'pending',
    },
    consecutiveFailures: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastCheckedAt: {
      type: Date,
      default: null,
    },
    lastResponseTimeMs: {
      type: Number,
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Endpoint', endpointSchema);
