/**
 * ReLooka Persistent AI Operational Monitoring & Atomic Pilot Safety Engine
 *
 * Hardening guarantees:
 *  - Atomic MongoDB slot reservation (`tryConsumePilotSlot`) enforces AI_PILOT_DAILY_LIMIT
 *    AND checks `emergencySuspended` atomically across concurrent requests & instances.
 *  - HMAC-SHA256 user reference pseudonymization (keyed by ENCRYPTION_KEY).
 *  - Fail-closed audit persistence: auto-publication is aborted if MLAuditLog write fails.
 *
 * IMPORTANT: Operational metrics only — NOT independently validated AI accuracy.
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const env = require('../../core/config/env');
const { MLAuditLog, MLRuntimeState } = require('./mlAudit.model');

const MAX_LATENCY_SAMPLES = 500;
const RECENT_WINDOW_SIZE = 20;

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function hmacUserId(userId) {
  if (!userId) return null;
  const secret = process.env.AUDIT_HMAC_SECRET || env.ENCRYPTION_KEY || 'relooka-default-audit-hmac';
  return crypto.createHmac('sha256', String(secret)).update(String(userId)).digest('hex').slice(0, 16);
}

function dbReady() {
  return mongoose.connection && mongoose.connection.readyState === 1;
}

class MLMetrics {
  constructor() {
    this.reset();
  }

  reset() {
    this.startedAt = new Date().toISOString();
    this.totalVerifications = 0;
    this.totalImagesAnalyzed = 0;
    this.duplicateSubmissionsSkipped = 0;
    this.visionApiFailures = 0;
    this.visionNotConfigured = 0;
    this.uncertainObservationEvents = 0;
    this.decisionCounts = {
      APPROVED: 0,
      VERIFICATION_PASSED_NOT_PUBLISHED: 0,
      REJECTED: 0,
      NEEDS_REUPLOAD: 0
    };
    this.latencies = [];
    this.recentVisionStatuses = [];
    this.userReportedIssues = [];
    this.lastModelVersion = null;
    this.lastPromptVersion = null;
  }

  /**
   * Read current pilot safety context (non-mutating pre-check).
   */
  async getPilotGateContext(userId = null) {
    const isEmergencyRollbackEnv = process.env.AI_EMERGENCY_ROLLBACK === 'true';
    const dailyLimit = Math.max(0, Number(process.env.AI_PILOT_DAILY_LIMIT || 25));
    const allowlistRaw = String(process.env.AI_PILOT_ALLOWLIST_USER_IDS || '').trim();
    const allowlist = allowlistRaw
      ? allowlistRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const userAllowlisted =
      allowlist.length === 0 ? true : Boolean(userId && allowlist.includes(String(userId)));

    let emergencySuspended = false;
    let suspendedReason = null;
    let dailyAutoPublishedCount = 0;

    if (dbReady()) {
      const state = await MLRuntimeState.findById('global').lean();
      if (state) {
        emergencySuspended = Boolean(state.emergencySuspended);
        suspendedReason = state.suspendedReason || null;
        dailyAutoPublishedCount =
          state.dailyAutoPublishedDate === todayUtc()
            ? Number(state.dailyAutoPublishedCount || 0)
            : 0;
      }
    }

    return {
      isEmergencyRollbackEnv,
      emergencySuspended,
      suspendedReason,
      dailyLimit,
      dailyAutoPublishedCount,
      dailyLimitReached: dailyLimit > 0 && dailyAutoPublishedCount >= dailyLimit,
      userAllowlisted,
      allowlistConfigured: allowlist.length > 0
    };
  }

  /**
   * ATOMIC MongoDB slot reservation immediately before listing publication.
   * Simultaneously enforces:
   *  1. emergencySuspended !== true (multi-instance rollback guard)
   *  2. dailyAutoPublishedCount < dailyLimit (resets automatically on new UTC day)
   * Returns { granted: boolean, reason?: string }.
   */
  async tryConsumePilotSlot(dailyLimit) {
    if (process.env.AI_EMERGENCY_ROLLBACK === 'true') {
      return { granted: false, reason: 'emergency_rollback_active' };
    }
    if (!dbReady()) {
      // Fail closed when MongoDB is unavailable — never silently auto-publish
      return { granted: false, reason: 'db_unavailable_fail_closed' };
    }

    const today = todayUtc();
    const limit = Math.max(0, Number(dailyLimit || 25));

    // Ensure singleton document exists atomically
    await MLRuntimeState.findByIdAndUpdate(
      'global',
      { $setOnInsert: { _id: 'global', emergencySuspended: false, dailyAutoPublishedDate: today, dailyAutoPublishedCount: 0 } },
      { upsert: true }
    );

    // Atomic conditional increment using update pipeline (resets count if UTC day rolled over)
    const updated = await MLRuntimeState.findOneAndUpdate(
      {
        _id: 'global',
        emergencySuspended: { $ne: true },
        $or: [
          { dailyAutoPublishedDate: { $ne: today } },
          { dailyAutoPublishedCount: { $lt: limit } }
        ]
      },
      [
        {
          $set: {
            dailyAutoPublishedCount: {
              $cond: [
                { $eq: ['$dailyAutoPublishedDate', today] },
                { $add: ['$dailyAutoPublishedCount', 1] },
                1
              ]
            },
            dailyAutoPublishedDate: today
          }
        }
      ],
      { new: true }
    ).lean();

    if (updated) {
      return { granted: true, count: updated.dailyAutoPublishedCount };
    }

    // Determine exact reason why atomic reservation did not match
    const current = await MLRuntimeState.findById('global').lean();
    if (current?.emergencySuspended) {
      return { granted: false, reason: 'emergency_rollback_active' };
    }
    return { granted: false, reason: 'pilot_daily_limit_reached' };
  }

  async isEmergencyRollbackActive() {
    if (process.env.AI_EMERGENCY_ROLLBACK === 'true') return true;
    if (!dbReady()) return false;
    const state = await MLRuntimeState.findById('global').lean();
    return Boolean(state?.emergencySuspended);
  }

  /**
   * Release a previously reserved daily slot if a subsequent step fails before publication.
   */
  async releasePilotSlot() {
    if (!dbReady()) return;
    const today = todayUtc();
    try {
      await MLRuntimeState.findOneAndUpdate(
        { _id: 'global', dailyAutoPublishedDate: today, dailyAutoPublishedCount: { $gt: 0 } },
        { $inc: { dailyAutoPublishedCount: -1 } }
      );
    } catch (_) {}
  }

  /**
   * Persist audit log & operational metrics.
   * Returns { persisted: boolean } so callers can FAIL CLOSED if audit persistence
   * fails on an auto-publication path.
   */
  async recordVerification(result, { listingId = null, userId = null, auditRequired = false } = {}) {
    if (!result || typeof result !== 'object') return { persisted: false };
    this.totalVerifications += 1;
    this.totalImagesAnalyzed += Number(result.imageCount || 0);

    const decision = result.decision || 'NEEDS_REUPLOAD';
    if (this.decisionCounts[decision] !== undefined) {
      this.decisionCounts[decision] += 1;
    }

    const visionStatus = result.visionProvider?.status || 'unknown';
    if (visionStatus === 'failed') this.visionApiFailures += 1;
    if (visionStatus === 'not_configured') this.visionNotConfigured += 1;
    if ((result.uncertainObservations || []).length > 0) this.uncertainObservationEvents += 1;

    this.recentVisionStatuses.push(visionStatus);
    if (this.recentVisionStatuses.length > RECENT_WINDOW_SIZE) this.recentVisionStatuses.shift();

    if (typeof result.latencyMs === 'number' && Number.isFinite(result.latencyMs)) {
      this.latencies.push(result.latencyMs);
      if (this.latencies.length > MAX_LATENCY_SAMPLES) this.latencies.shift();
    }

    if (result.modelVersion) this.lastModelVersion = result.modelVersion;
    if (result.visionProvider?.promptVersion) this.lastPromptVersion = result.visionProvider.promptVersion;

    if (!dbReady()) {
      return { persisted: false, error: 'db_unavailable' };
    }

    try {
      await MLAuditLog.create({
        listingId: listingId || null,
        userRefHash: hmacUserId(userId),
        decision,
        autoPublished: decision === 'APPROVED' && result.autoPublishAllowed === true,
        launchMode: result.launchMode || 'disabled',
        modelVersion: result.modelVersion || null,
        promptVersion: result.visionProvider?.promptVersion || null,
        scoringVersion: result.modelVersion || null,
        imageCount: Number(result.imageCount || 0),
        latencyMs: Number(result.latencyMs || 0),
        visionStatus,
        uncertainCount: (result.uncertainObservations || []).length,
        decisionBasis: Array.isArray(result.decisionBasis) ? result.decisionBasis : [],
        scores: result.scores || {},
        confidence: result.confidence || {}
      });

      const currentMode = result.launchMode || 'disabled';
      const state = await MLRuntimeState.findByIdAndUpdate(
        'global',
        { $setOnInsert: { _id: 'global', lastLaunchMode: currentMode } },
        { upsert: true, new: true }
      );

      let dirty = false;
      if (state.lastLaunchMode !== currentMode) {
        state.lastLaunchMode = currentMode;
        state.launchModeHistory.push({
          mode: currentMode,
          changedAt: new Date(),
          note: 'Observed launch mode change during verification'
        });
        if (state.launchModeHistory.length > 50) state.launchModeHistory.shift();
        dirty = true;
      }

      const minSamples = Math.max(2, Number(process.env.AI_AUTO_SUSPEND_MIN_SAMPLES || 5));
      const maxFailureRate = Math.min(1, Math.max(0.1, Number(process.env.AI_AUTO_SUSPEND_FAILURE_RATE || 0.5)));
      if (this.recentVisionStatuses.length >= minSamples && !state.emergencySuspended) {
        const recentFailures = this.recentVisionStatuses.filter((s) => s === 'failed').length;
        const rate = recentFailures / this.recentVisionStatuses.length;
        if (rate >= maxFailureRate) {
          state.emergencySuspended = true;
          state.suspendedReason = `Auto-suspended: Gemini API failure rate ${(rate * 100).toFixed(0)}% over last ${this.recentVisionStatuses.length} checks`;
          state.suspendedAt = new Date();
          dirty = true;
        }
      }

      if (dirty) await state.save();
      return { persisted: true };
    } catch (err) {
      if (auditRequired) {
        return { persisted: false, error: err?.message || 'audit_write_failed' };
      }
      return { persisted: false, error: err?.message || 'audit_write_failed' };
    }
  }

  async setEmergencyRollback({ suspended, reason = 'Manual admin emergency rollback' }) {
    if (!dbReady()) return { emergencySuspended: Boolean(suspended), persisted: false };
    const state = await MLRuntimeState.findByIdAndUpdate(
      'global',
      {
        $set: {
          emergencySuspended: Boolean(suspended),
          suspendedReason: suspended ? String(reason).slice(0, 300) : null,
          suspendedAt: suspended ? new Date() : null
        }
      },
      { upsert: true, new: true }
    ).lean();
    return {
      emergencySuspended: state.emergencySuspended,
      suspendedReason: state.suspendedReason,
      suspendedAt: state.suspendedAt,
      persisted: true
    };
  }

  async recordDuplicateSubmission() {
    this.duplicateSubmissionsSkipped += 1;
    if (!dbReady()) return;
    try {
      await MLRuntimeState.findByIdAndUpdate(
        'global',
        { $inc: { duplicateSubmissionsSkipped: 1 } },
        { upsert: true }
      );
    } catch (_) {}
  }

  async recordUserIssue({ listingId, reason, notes = '' }) {
    const entry = {
      listingId: String(listingId),
      reason: String(reason).slice(0, 80),
      notes: String(notes).slice(0, 400),
      reportedAt: new Date()
    };
    this.userReportedIssues.push(entry);
    if (this.userReportedIssues.length > 200) this.userReportedIssues.shift();

    if (dbReady()) {
      try {
        await MLRuntimeState.findByIdAndUpdate(
          'global',
          { $push: { userReportedIssues: { $each: [entry], $slice: -200 } } },
          { upsert: true }
        );
      } catch (_) {}
    }
    return entry;
  }

  async getPersistentSnapshot() {
    const sorted = this.latencies.slice().sort((a, b) => a - b);
    const avg = sorted.length
      ? Math.round(sorted.reduce((s, v) => s + v, 0) / sorted.length)
      : null;
    const p95 = sorted.length
      ? sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))]
      : null;
    const max = sorted.length ? sorted[sorted.length - 1] : null;

    let persistent = null;
    if (dbReady()) {
      try {
        const [totalAudit, decisionAgg, imgAgg, state] = await Promise.all([
          MLAuditLog.countDocuments({}),
          MLAuditLog.aggregate([{ $group: { _id: '$decision', count: { $sum: 1 } } }]),
          MLAuditLog.aggregate([
            {
              $group: {
                _id: null,
                images: { $sum: '$imageCount' },
                apiErrors: { $sum: { $cond: [{ $eq: ['$visionStatus', 'failed'] }, 1, 0] } },
                uncertainEvents: { $sum: { $cond: [{ $gt: ['$uncertainCount', 0] }, 1, 0] } }
              }
            }
          ]),
          MLRuntimeState.findById('global').lean()
        ]);

        const persistentDecisions = {
          APPROVED: 0,
          VERIFICATION_PASSED_NOT_PUBLISHED: 0,
          REJECTED: 0,
          NEEDS_REUPLOAD: 0
        };
        for (const row of decisionAgg) {
          if (persistentDecisions[row._id] !== undefined) persistentDecisions[row._id] = row.count;
        }

        persistent = {
          totalVerifications: totalAudit,
          totalImagesAnalyzed: imgAgg[0]?.images || 0,
          visionApiFailures: imgAgg[0]?.apiErrors || 0,
          uncertainObservationEvents: imgAgg[0]?.uncertainEvents || 0,
          decisionCounts: persistentDecisions,
          duplicateSubmissionsSkipped: state?.duplicateSubmissionsSkipped || 0,
          dailyAutoPublishedDate: state?.dailyAutoPublishedDate || null,
          dailyAutoPublishedCount: state?.dailyAutoPublishedCount || 0,
          emergencySuspended: Boolean(state?.emergencySuspended),
          suspendedReason: state?.suspendedReason || null,
          userReportedIssuesCount: (state?.userReportedIssues || []).length,
          recentUserReportedIssues: (state?.userReportedIssues || []).slice(-10),
          launchModeHistory: (state?.launchModeHistory || []).slice(-10)
        };
      } catch (_) {
        persistent = null;
      }
    }

    return {
      disclaimer: 'Operational metrics only — NOT independently validated AI accuracy.',
      startedAt: this.startedAt,
      inMemory: {
        totalVerifications: this.totalVerifications,
        totalImagesAnalyzed: this.totalImagesAnalyzed,
        duplicateSubmissionsSkipped: this.duplicateSubmissionsSkipped,
        decisionCounts: { ...this.decisionCounts },
        visionApiFailures: this.visionApiFailures,
        visionNotConfigured: this.visionNotConfigured,
        uncertainObservationEvents: this.uncertainObservationEvents,
        latencyMs: { count: sorted.length, avg, p95, max },
        userReportedIssuesCount: this.userReportedIssues.length
      },
      persistent,
      activeModelVersion: this.lastModelVersion,
      activePromptVersion: this.lastPromptVersion,
      currentLaunchMode:
        process.env.AI_LAUNCH_MODE ||
        (process.env.AI_AUTO_PUBLISH_ENABLED === 'true' ? 'enabled' : 'disabled'),
      autoPublishEnabled: process.env.AI_AUTO_PUBLISH_ENABLED === 'true',
      emergencyRollbackEnv: process.env.AI_EMERGENCY_ROLLBACK === 'true'
    };
  }

  snapshot() {
    return {
      disclaimer: 'Operational metrics only — NOT independently validated AI accuracy.',
      totalVerifications: this.totalVerifications,
      totalImagesAnalyzed: this.totalImagesAnalyzed,
      decisionCounts: { ...this.decisionCounts },
      visionApiFailures: this.visionApiFailures
    };
  }
}

module.exports = new MLMetrics();
