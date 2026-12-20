import mongoose from 'mongoose';

const incidentSchema = new mongoose.Schema(
  {
    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
    },
    status: {
      type: String,
      enum: ['open', 'investigating', 'resolved'],
      default: 'open',
    },
    startedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      required: true,
      trim: true,
    },
    rootCauseNotes: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

incidentSchema.index({ endpointId: 1, status: 1 });

export default mongoose.model('Incident', incidentSchema);
