const mongoose = require('mongoose');

const mlAuditLogSchema = new mongoose.Schema(
  {
    listingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', default: null, index: true },
    userRefHash: { type: String, default: null }, // hashed ID — no raw PII
    decision: {
      type: String,
      enum: ['APPROVED', 'VERIFICATION_PASSED_NOT_PUBLISHED', 'REJECTED', 'NEEDS_REUPLOAD'],
      required: true,
      index: true
    },
    autoPublished: { type: Boolean, default: false, index: true },
    launchMode: { type: String, default: 'disabled' },
    modelVersion: { type: String, default: null },
    promptVersion: { type: String, default: null },
    scoringVersion: { type: String, default: null },
    imageCount: { type: Number, default: 0 },
    latencyMs: { type: Number, default: 0 },
    visionStatus: { type: String, default: 'unknown' },
    uncertainCount: { type: Number, default: 0 },
    decisionBasis: { type: [String], default: [] },
    scores: { type: mongoose.Schema.Types.Mixed, default: {} },
    confidence: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: true }
);

const mlRuntimeStateSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'global' },
    emergencySuspended: { type: Boolean, default: false },
    suspendedReason: { type: String, default: null },
    suspendedAt: { type: Date, default: null },
    dailyAutoPublishedDate: { type: String, default: null }, // YYYY-MM-DD (UTC)
    dailyAutoPublishedCount: { type: Number, default: 0 },
    duplicateSubmissionsSkipped: { type: Number, default: 0 },
    lastLaunchMode: { type: String, default: 'disabled' },
    launchModeHistory: {
      type: [
        {
          mode: String,
          changedAt: Date,
          note: String
        }
      ],
      default: []
    },
    userReportedIssues: {
      type: [
        {
          listingId: String,
          reason: String,
          notes: String,
          reportedAt: Date
        }
      ],
      default: []
    }
  },
  { timestamps: true }
);

const MLAuditLog = mongoose.models.MLAuditLog || mongoose.model('MLAuditLog', mlAuditLogSchema);
const MLRuntimeState =
  mongoose.models.MLRuntimeState || mongoose.model('MLRuntimeState', mlRuntimeStateSchema);

module.exports = { MLAuditLog, MLRuntimeState };
