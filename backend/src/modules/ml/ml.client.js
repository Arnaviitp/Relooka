/**
 * ReLooka Production AI Clothing Verification Orchestrator
 *
 * Replaces the previous fake `len % 2 === 0` stub completely with:
 *  1. Real pixel-level Computer Vision analysis (imageAnalysis.js)
 *  2. Multi-image consistency checks (dHash duplicate detection & color histogram similarity)
 *  3. Optional live Gemini Multimodal Vision semantic inspection (geminiVision.js)
 *  4. Transparent, fail-closed scoring & three-state decision engine (scoringEngine.js)
 */

const {
  analyzeSingleImage,
  hammingDistance,
  cosineSimilarity
} = require('./imageAnalysis');
const { inspectWithGeminiVision } = require('./geminiVision');
const {
  MODEL_VERSION,
  DEFAULT_THRESHOLDS,
  computeScoresAndDecision
} = require('./scoringEngine');
const mlMetrics = require('./ml.metrics');

class MLClient {
  constructor() {
    this.modelVersion = MODEL_VERSION;
  }

  /**
   * Verify one or more garment image Buffers end-to-end.
   * @param {Buffer[]} buffers
   * @param {Object} options
   */
  async verifyListingImages(buffers, options = {}) {
    const startMs = Date.now();
    const list = Array.isArray(buffers) ? buffers : [buffers].filter(Boolean);

    // 1. Analyze every image independently using real pixel metrics
    const imageAnalyses = list.map((buf, idx) => analyzeSingleImage(buf, idx));

    // 2. Multi-image consistency & duplicate detection
    const multiImageStats = this._evaluateMultiImageConsistency(imageAnalyses);

    // 3. Optional live Gemini Vision semantic check (when GEMINI_API_KEY is set)
    const validForVision = imageAnalyses
      .filter((a) => a.valid && list[a.index])
      .slice(0, 4)
      .map((a) => ({ buffer: list[a.index], format: a.format }));

    const visionResult =
      validForVision.length > 0
        ? await inspectWithGeminiVision(validForVision)
        : { status: 'not_configured', provider: 'gemini', model: null, promptVersion: null, error: 'No valid images for semantic inspection.', data: null };

    // 4. Compute transparent scores & fail-closed decision with pilot safety gates
    const pilotGateContext = await mlMetrics.getPilotGateContext(options.userId || null);
    let result = computeScoresAndDecision({
      imageAnalyses,
      multiImageStats,
      visionResult,
      pilotGateContext
    });

    // 4b. Atomic slot reservation + in-flight emergency rollback check immediately before auto-publication
    let reservedPilotSlot = false;
    if (result.decision === 'APPROVED' && result.autoPublishAllowed === true) {
      if (result.launchMode === 'pilot') {
        const slot = await mlMetrics.tryConsumePilotSlot(pilotGateContext.dailyLimit);
        if (!slot.granted) {
          result = {
            ...result,
            decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
            passed: false,
            autoPublishAllowed: false,
            is_selected_for_rental: false,
            decisionBasis: [...(result.decisionBasis || []), slot.reason || 'pilot_slot_denied'],
            reason:
              slot.reason === 'emergency_rollback_active'
                ? 'Verification passed, but automatic publication was halted by an active emergency rollback. Photos do NOT need to be re-uploaded.'
                : `Verification passed, but the daily pilot auto-publication limit (${pilotGateContext.dailyLimit}) has been reached. Photos do NOT need to be re-uploaded.`
          };
        } else {
          reservedPilotSlot = true;
        }
      } else if (pilotGateContext.isEmergencyRollbackEnv || pilotGateContext.emergencySuspended) {
        result = {
          ...result,
          decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
          passed: false,
          autoPublishAllowed: false,
          is_selected_for_rental: false,
          decisionBasis: [...(result.decisionBasis || []), 'emergency_rollback_active']
        };
      }
    }

    // 5. Build extracted product attributes (ONLY when reliably observed)
    const extractedAttributes = visionResult?.data
      ? {
          category: visionResult.data.category,
          color: visionResult.data.color,
          brand: visionResult.data.brand,
          material: visionResult.data.material,
          styleDescription: visionResult.data.styleDescription,
          source: 'gemini_vision'
        }
      : {
          category: null,
          color: null,
          brand: null,
          material: null,
          styleDescription: null,
          source: 'not_available_without_vision_model'
        };

    const latencyMs = Date.now() - startMs;

    // 6. Attach full auditable telemetry & record operational metrics
    const finalReport = {
      ...result,
      engine: visionResult?.status === 'ok' ? `${MODEL_VERSION}+${visionResult.model}` : MODEL_VERSION,
      latencyMs,
      imageCount: list.length,
      perImageAnalysis: imageAnalyses.map((a) => ({
        index: a.index,
        valid: a.valid,
        format: a.format || null,
        width: a.width || 0,
        height: a.height || 0,
        sharpnessScore: a.sharpnessScore ?? null,
        coveragePct: a.coveragePct ?? null,
        colorUniformityScore: a.colorUniformityScore ?? null,
        isHighlyPatterned: Boolean(a.isHighlyPatterned),
        lighting: a.lighting || null,
        qualityIssues: a.qualityIssues || [],
        anomaliesCount: (a.anomalies || []).length,
        compressionBlockiness: a.compressionBlockiness ?? null,
        errorCode: a.errorCode || null,
        error: a.error || null
      })),
      multiImageConsistency: multiImageStats,
      visionProvider: {
        status: visionResult?.status || 'not_configured',
        provider: visionResult?.provider || 'none',
        model: visionResult?.model || null,
        promptVersion: visionResult?.promptVersion || null,
        error: visionResult?.error || null
      },
      extractedAttributes
    };
    const auditRequired = finalReport.decision === 'APPROVED' && finalReport.autoPublishAllowed === true;
    const auditResult = await mlMetrics.recordVerification(finalReport, {
      listingId: options.listingId || null,
      userId: options.userId || null,
      auditRequired
    });

    // Fail closed if mandatory audit record could not be persisted on auto-publication
    if (auditRequired && !auditResult.persisted) {
      if (reservedPilotSlot) await mlMetrics.releasePilotSlot();
      return {
        ...finalReport,
        decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
        passed: false,
        autoPublishAllowed: false,
        is_selected_for_rental: false,
        decisionBasis: [...(finalReport.decisionBasis || []), 'audit_persistence_failed_fail_closed'],
        reason: 'Verification passed, but publication was held because the audit record could not be persisted safely.'
      };
    }

    return finalReport;
  }

  /**
   * Backward-compatible single-image inspection from Buffer.
   */
  async inspectImageBuffer(buffer, options = {}) {
    return this.verifyListingImages([buffer], options);
  }

  /**
   * Backward-compatible single-image inspection by URL/path (used by ml.worker.js).
   * Always fails closed when the file cannot be read locally.
   */
  async inspectImage({ imageUrl, listingId } = {}) {
    const fs = require('fs');
    const path = require('path');
    const env = require('../../core/config/env');

    const str = String(imageUrl || '').trim();
    if (str.startsWith('/uploads/')) {
      const uploadRoot = path.resolve(env.UPLOAD_DIR);
      const resolved = path.resolve(uploadRoot, str.slice('/uploads/'.length));
      if (resolved.startsWith(uploadRoot + path.sep) && fs.existsSync(resolved)) {
        const buffer = fs.readFileSync(resolved);
        return this.verifyListingImages([buffer], { listingId });
      }
    }
    return this.verifyListingImages([], { listingId });
  }

  /**
   * Backward-compatible single-image inspection from base64 string.
   */
  async inspectImageBase64(base64Str, options = {}) {
    const cleanB64 = String(base64Str || '').includes(',')
      ? String(base64Str).split(',')[1]
      : String(base64Str || '');
    const buffer = cleanB64 ? Buffer.from(cleanB64, 'base64') : Buffer.alloc(0);
    return this.verifyListingImages(buffer.length ? [buffer] : [], options);
  }

  /**
   * Analyze duplicate pairs and color histogram divergence across uploaded views.
   */
  _evaluateMultiImageConsistency(analyses) {
    const cvValid = analyses.filter((a) => a.valid && a.localCvAvailable);
    const duplicatePairs = [];
    const similarities = [];

    for (let i = 0; i < cvValid.length; i++) {
      for (let j = i + 1; j < cvValid.length; j++) {
        const a = cvValid[i];
        const b = cvValid[j];

        const dHashDist = hammingDistance(a.dHash, b.dHash);
        if (dHashDist <= DEFAULT_THRESHOLDS.duplicateDHashDistance) {
          duplicatePairs.push({ imageA: a.index, imageB: b.index, hammingDistance: dHashDist });
        }

        const sim = cosineSimilarity(a.colorHistogram, b.colorHistogram);
        similarities.push(sim);
      }
    }

    const minSimilarity = similarities.length ? Math.min(...similarities) : 1;
    const avgSimilarity = similarities.length
      ? Math.round((similarities.reduce((s, v) => s + v, 0) / similarities.length) * 10000) / 10000
      : 1;

    const hasGarmentMismatch =
      similarities.length > 0 && minSimilarity < DEFAULT_THRESHOLDS.maxColorHistogramDivergence;

    return {
      imagesCompared: cvValid.length,
      duplicatePairs,
      hasDuplicates: duplicatePairs.length > 0,
      minColorSimilarity: minSimilarity,
      avgColorSimilarity: avgSimilarity,
      hasGarmentMismatch
    };
  }
}

module.exports = new MLClient();
