/**
 * ReLooka Explainable Quality Scoring & Three-State Fail-Closed Decision Engine
 *
 * Design principles:
 *  - Separate sub-scores for Image Quality, Clothing Visibility, Physical Condition,
 *    Defect Severity, and Overall Listing Suitability (0-100).
 *  - Separate confidence & uncertainty fields (never conflated with quality score).
 *  - Critical defects apply a HARD CAP so a high average can never hide severe damage.
 *  - Three strict automated outcomes:
 *      APPROVED       -> Auto-publish listing (no manual admin step needed)
 *      REJECTED       -> Never publish; explain detected defects / non-clothing item
 *      NEEDS_REUPLOAD -> Never publish; ask for clearer or additional images (fail-closed)
 *
 * NOTE: Thresholds below are provisional engineering defaults until calibrated against
 * an independently labelled ReLooka evaluation dataset.
 */

const MODEL_VERSION = 'relooka-cv-v2.0.0';

const DEFAULT_THRESHOLDS = {
  minImageQualityScore: 52,
  minVisibilityScore: 45,
  minPhysicalConditionScore: 68,
  minOverallScore: 65,
  maxColorHistogramDivergence: 0.42, // cosine similarity below this => likely different garments
  duplicateDHashDistance: 4, // Hamming distance <= 4 => near-duplicate photo
  calibrationStatus: 'provisional_uncalibrated'
};

function computeScoresAndDecision({
  imageAnalyses,
  multiImageStats,
  visionResult,
  pilotGateContext = null
}) {
  const validAnalyses = imageAnalyses.filter((a) => a.valid);
  const invalidAnalyses = imageAnalyses.filter((a) => !a.valid);
  const cvAnalyses = validAnalyses.filter((a) => a.localCvAvailable);

  // 0. Hard reject when no valid image files exist or corrupted / spoofed non-images
  if (imageAnalyses.length === 0) {
    return buildResult({
      decision: 'NEEDS_REUPLOAD',
      scores: zeroScores(),
      confidence: { defectConfidence: 0, modelConfidence: 0, uncertaintyLevel: 'high' },
      defects: [],
      uncertainObservations: [],
      reason: 'No photos were supplied for verification. Please upload at least one clear photo of the garment.',
      recommendations: ['Upload 1 to 6 well-lit JPEG or PNG photographs of the garment.'],
      decisionBasis: ['no_images_provided']
    });
  }

  if (invalidAnalyses.length > 0 && validAnalyses.length === 0) {
    return buildResult({
      decision: 'REJECTED',
      scores: zeroScores(),
      confidence: { defectConfidence: 0, modelConfidence: 0.99, uncertaintyLevel: 'low' },
      defects: [],
      uncertainObservations: [],
      reason: `Rejected: ${invalidAnalyses[0].error}`,
      recommendations: ['Upload valid, uncorrupted JPEG, PNG, or WebP garment photographs.'],
      decisionBasis: ['invalid_or_spoofed_image_payload']
    });
  }

  // 1. Image Quality Score (from real pixel sharpness, exposure, contrast, resolution)
  let imageQualityScore = 50;
  let clothingVisibilityScore = 50;
  const qualityIssues = new Set();

  if (cvAnalyses.length > 0) {
    const perImgQuality = cvAnalyses.map((a) => {
      let s = 100;
      if (a.qualityIssues.includes('LOW_RESOLUTION')) s -= 35;
      if (a.qualityIssues.includes('BLURRY')) s -= 38;
      if (a.qualityIssues.includes('UNDEREXPOSED')) s -= 42;
      if (a.qualityIssues.includes('OVEREXPOSED')) s -= 40;
      if (a.qualityIssues.includes('VERY_LOW_CONTRAST')) s -= 45;
      if (a.qualityIssues.includes('HEAVY_COMPRESSION_ARTIFACTS')) s -= 15;
      if (a.lighting?.exposureVerdict === 'DIM') s -= 10;
      if (a.lighting?.exposureVerdict === 'BRIGHT') s -= 8;
      if (a.lighting?.colorCastDetected) s -= 6;
      return clampScore(s);
    });
    imageQualityScore = Math.round(avg(perImgQuality));

    const perImgVisibility = cvAnalyses.map((a) => {
      let v = Math.min(100, a.coveragePct * 1.45);
      if (a.centerCoveragePct > 40) v = Math.max(v, 70);
      if (a.qualityIssues.includes('LOW_GARMENT_VISIBILITY')) v = Math.min(v, 35);
      if (a.qualityIssues.includes('VERY_LOW_CONTRAST')) v = Math.min(v, 25);
      return clampScore(v);
    });
    clothingVisibilityScore = Math.round(avg(perImgVisibility));

    cvAnalyses.forEach((a) => a.qualityIssues.forEach((q) => qualityIssues.add(q)));
  }

  // 2. Collect & deduplicate defects across all images (CV + optional Gemini Vision)
  const rawCvDefects = [];
  for (const a of cvAnalyses) {
    for (const d of a.anomalies || []) {
      rawCvDefects.push({ ...d, imageIndex: a.index });
    }
  }

  const visionData = visionResult?.status === 'ok' ? visionResult.data : null;
  const rawVisionDefects = visionData ? visionData.defects || [] : [];

  const allCandidates = [...rawVisionDefects, ...rawCvDefects];
  const confirmedDefects = [];
  const likelyDefects = [];
  const uncertainObservations = [];

  for (const d of allCandidates) {
    if (d.certainty === 'confirmed') confirmedDefects.push(d);
    else if (d.certainty === 'likely') likelyDefects.push(d);
    else uncertainObservations.push(d);
  }

  const dedupedConfirmed = deduplicateDefects(confirmedDefects);
  const dedupedLikely = deduplicateDefects(likelyDefects);
  const activeDefects = [...dedupedConfirmed, ...dedupedLikely];

  // 3. Defect Severity & Physical Condition Scores (critical defects hard-cap!)
  let severityPenalty = 0;
  let criticalCount = 0;
  let moderateCount = 0;
  let minorCount = 0;

  for (const d of dedupedConfirmed) {
    if (d.severity === 'critical') {
      severityPenalty += 48;
      criticalCount++;
    } else if (d.severity === 'moderate') {
      severityPenalty += 22;
      moderateCount++;
    } else {
      severityPenalty += 8;
      minorCount++;
    }
  }
  for (const d of dedupedLikely) {
    if (d.severity === 'critical') {
      severityPenalty += 34;
      criticalCount++;
    } else if (d.severity === 'moderate') {
      severityPenalty += 14;
      moderateCount++;
    } else {
      severityPenalty += 5;
      minorCount++;
    }
  }

  const defectSeverityScore = clampScore(severityPenalty);
  let physicalConditionScore = clampScore(100 - severityPenalty);
  if (criticalCount > 0) {
    physicalConditionScore = Math.min(physicalConditionScore, 45);
  }

  // 4. Overall Listing Suitability Score (explicit weighted formula + hard-cap)
  let overallScore = Math.round(
    imageQualityScore * 0.25 +
      clothingVisibilityScore * 0.2 +
      physicalConditionScore * 0.55
  );
  if (criticalCount > 0) {
    overallScore = Math.min(overallScore, 45);
  } else if (moderateCount >= 2) {
    overallScore = Math.min(overallScore, 64);
  }
  overallScore = clampScore(overallScore);

  // 5. Confidence & Uncertainty (strictly separate from quality score)
  const defectConfValues = activeDefects.map((d) => Number(d.confidence || 0.5));
  const defectConfidence = defectConfValues.length ? round3(avg(defectConfValues)) : 0;

  const hasVision = Boolean(visionData);
  const modelConfidence = hasVision
    ? round3(visionData.modelConfidence * 0.7 + (cvAnalyses.length > 0 ? 0.22 : 0))
    : cvAnalyses.length > 0
      ? round3(0.62 - (qualityIssues.size * 0.08) - (uncertainObservations.length * 0.05))
      : 0.2;

  const clampedModelConf = Math.max(0.05, Math.min(0.95, modelConfidence));
  const uncertaintyLevel =
    qualityIssues.size >= 2 ||
    visionData?.insufficientEvidence ||
    uncertainObservations.length >= 2 ||
    multiImageStats.hasGarmentMismatch ||
    visionResult?.status === 'failed'
      ? 'high'
      : qualityIssues.size === 1 || uncertainObservations.length === 1 || !hasVision
        ? 'medium'
        : 'low';

  // 6. Strict Three-State Fail-Closed Decision Rules
  const decisionBasis = [];
  const recommendations = [];

  // Rule A0: Severe image-quality failure (pitch dark, completely overexposed, or blank low contrast)
  // takes precedence over non-clothing rejection so users get asked for a clearer retake
  // rather than being falsely told their garment isn't clothing.
  const hasSevereVisibilityFailure =
    cvAnalyses.length > 0 &&
    (qualityIssues.has('UNDEREXPOSED') ||
      qualityIssues.has('OVEREXPOSED') ||
      qualityIssues.has('VERY_LOW_CONTRAST')) &&
    imageQualityScore < 35;

  if (hasSevereVisibilityFailure && visionData && visionData.isClothing === false) {
    decisionBasis.push('severe_image_quality_failure_needs_reupload');
    const recs = [];
    if (qualityIssues.has('UNDEREXPOSED')) recs.push('Retake photos in brighter, even daylight.');
    if (qualityIssues.has('OVEREXPOSED')) recs.push('Avoid direct harsh flash or bright backlight.');
    if (qualityIssues.has('VERY_LOW_CONTRAST')) recs.push('Ensure the garment is clearly visible against a contrasting background.');
    return buildResult({
      decision: 'NEEDS_REUPLOAD',
      autoPublishAllowed: false,
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel: 'high' },
      defects: activeDefects,
      uncertainObservations,
      reason: `Image is too dark, overexposed, or low-contrast to verify reliably (image quality ${imageQualityScore}/100).`,
      recommendations: recs.length ? recs : ['Upload a clearer, well-lit photograph showing the garment.'],
      decisionBasis
    });
  }

  // Rule A: Non-clothing content detected by Vision model
  if (visionData && visionData.isClothing === false) {
    decisionBasis.push('vision_non_clothing_rejected');
    return buildResult({
      decision: 'REJECTED',
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel: 'low' },
      defects: activeDefects,
      uncertainObservations,
      reason: 'Rejected: Uploaded image does not appear to contain wearable clothing.',
      recommendations: ['Upload clear photographs showing the clothing item itself.'],
      decisionBasis
    });
  }

  // Rule B: STRICT SEMANTIC AI FAIL-CLOSED GATE
  // Pixel-level anomaly detection alone must NEVER authorize automatic approval.
  if (!visionData) {
    const isNotConfigured = visionResult?.status === 'not_configured';
    decisionBasis.push(
      isNotConfigured
        ? 'semantic_vision_not_configured_fail_closed'
        : 'semantic_vision_api_failure_fail_closed'
    );
    return buildResult({
      decision: 'NEEDS_REUPLOAD',
      autoPublishAllowed: false,
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: 0.15, uncertaintyLevel: 'high' },
      defects: activeDefects,
      uncertainObservations,
      reason: isNotConfigured
        ? 'Semantic AI vision verification is not configured on this server. Automatic listing approval is disabled (fail-closed).'
        : 'Automated semantic vision verification could not be completed due to an AI service error or invalid response. Listing held for re-verification.',
      recommendations: isNotConfigured
        ? ['Configure GEMINI_API_KEY and verify model performance before enabling automated listing publication.']
        : ['Retry submitting your photos shortly for automatic re-verification.'],
      decisionBasis
    });
  }

  // Rule C: Critical/disqualifying defects confirmed
  if (criticalCount > 0 && dedupedConfirmed.some((d) => d.severity === 'critical')) {
    decisionBasis.push('confirmed_critical_defect');
    const summaryLocs = dedupedConfirmed
      .filter((d) => d.severity === 'critical')
      .map((d) => `${d.type.replace(/_/g, ' ')} (${d.location})`)
      .join(', ');
    return buildResult({
      decision: 'REJECTED',
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
      defects: activeDefects,
      uncertainObservations,
      reason: `Rejected: Critical visible defect(s) detected: ${summaryLocs}.`,
      recommendations: [
        'Listings with critical stains, tears, or damage cannot be published.',
        'If this is a lighting shadow or pattern, retake the photo in even daylight against a plain background.'
      ],
      decisionBasis
    });
  }

  // Rule D: Insufficient image quality or garment visibility => NEEDS_REUPLOAD (NOT rejected!)
  if (
    cvAnalyses.length === 0 && !visionData ||
    imageQualityScore < DEFAULT_THRESHOLDS.minImageQualityScore ||
    clothingVisibilityScore < DEFAULT_THRESHOLDS.minVisibilityScore ||
    visionData?.insufficientEvidence ||
    visionData?.garmentVisible === false
  ) {
    decisionBasis.push('insufficient_image_quality_or_visibility');
    if (qualityIssues.has('BLURRY')) recommendations.push('Hold the camera steady and tap to focus so the fabric weave is sharp.');
    if (qualityIssues.has('UNDEREXPOSED')) recommendations.push('Retake photos in brighter, even daylight.');
    if (qualityIssues.has('OVEREXPOSED')) recommendations.push('Avoid direct harsh flash or bright backlight.');
    if (qualityIssues.has('LOW_RESOLUTION')) recommendations.push('Upload higher-resolution photographs (at least 160x160px, ideally 720p+).');
    if (qualityIssues.has('LOW_GARMENT_VISIBILITY')) recommendations.push('Ensure the full garment is clearly visible and centered.');
    if (visionData?.missingViews?.length) recommendations.push(`Add missing view(s): ${visionData.missingViews.join(', ')}.`);
    if (!recommendations.length) recommendations.push('Upload clearer, well-lit photographs showing the full garment.');

    return buildResult({
      decision: 'NEEDS_REUPLOAD',
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel: 'high' },
      defects: activeDefects,
      uncertainObservations,
      reason: `More evidence needed: Image quality (${imageQualityScore}/100) or visibility (${clothingVisibilityScore}/100) is insufficient for reliable automated verification.`,
      recommendations,
      decisionBasis
    });
  }

  // Rule E: Multi-image inconsistency (different garments uploaded together)
  if (multiImageStats.hasGarmentMismatch || (visionData && visionData.consistentGarmentAcrossImages === false)) {
    decisionBasis.push('multi_image_garment_mismatch');
    return buildResult({
      decision: 'NEEDS_REUPLOAD',
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel: 'high' },
      defects: activeDefects,
      uncertainObservations,
      reason: 'Uploaded photos appear visually inconsistent (possibly different garments or extreme lighting shifts across views).',
      recommendations: [
        'Ensure every photo in the listing shows the exact same clothing item.',
        'Capture all angles under consistent lighting.'
      ],
      decisionBasis
    });
  }

  // Rule F: Unconfirmed critical/likely defects or too many moderate defects
  if (physicalConditionScore < DEFAULT_THRESHOLDS.minPhysicalConditionScore || overallScore < DEFAULT_THRESHOLDS.minOverallScore) {
    decisionBasis.push('below_quality_threshold');
    const isRejected = dedupedConfirmed.length > 0 || moderateCount >= 2;
    return buildResult({
      decision: isRejected ? 'REJECTED' : 'NEEDS_REUPLOAD',
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
      defects: activeDefects,
      uncertainObservations,
      reason: isRejected
        ? `Rejected: Physical condition (${physicalConditionScore}/100) or overall score (${overallScore}/100) is below listing standards.`
        : `Needs re-upload: Potential defect(s) require clearer close-up verification before publication.`,
      recommendations: isRejected
        ? ['Items with multiple visible defects do not meet ReLooka quality standards.']
        : ['Upload clearer close-up photos of the flagged area(s) in even natural light.'],
      decisionBasis
    });
  }

  // Rule G: Passed all automated checks — check controlled AI launch mode & safety gates
  const launch = getLaunchPolicy();
  const gate = pilotGateContext || {};

  // Global emergency rollback (env flag OR persisted auto-suspend/admin rollback)
  if (gate.isEmergencyRollbackEnv || gate.emergencySuspended) {
    decisionBasis.push('emergency_rollback_active');
    return buildResult({
      decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
      autoPublishAllowed: false,
      launchMode: launch.mode,
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
      defects: activeDefects,
      uncertainObservations,
      reason: `Verification passed (${overallScore}/100), but automatic publication is suspended due to emergency rollback (${gate.suspendedReason || 'AI_EMERGENCY_ROLLBACK=true'}). Your photos do NOT need to be re-uploaded.`,
      recommendations: [],
      decisionBasis
    });
  }

  if (!launch.autoPublishEnabled) {
    decisionBasis.push('passed_checks_auto_publish_disabled');
    return buildResult({
      decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
      autoPublishAllowed: false,
      launchMode: launch.mode,
      scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
      confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
      defects: activeDefects,
      uncertainObservations,
      reason: `Verification passed (${overallScore}/100). Your photos are acceptable and do NOT need to be re-uploaded; automatic publication is currently disabled (${launch.mode}).`,
      recommendations: [],
      decisionBasis
    });
  }

  // Controlled-pilot mode safety gates:
  // NOTE: pilotMinConfidence (0.75) is an OPERATIONAL gate only — NOT proof of calibrated real-world accuracy.
  if (launch.mode === 'pilot') {
    if (gate.allowlistConfigured && !gate.userAllowlisted) {
      decisionBasis.push('pilot_user_not_allowlisted');
      return buildResult({
        decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
        autoPublishAllowed: false,
        launchMode: launch.mode,
        scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
        confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
        defects: activeDefects,
        uncertainObservations,
        reason: `Verification passed (${overallScore}/100). Account is not in the current pilot auto-publication cohort; photos do NOT need to be re-uploaded.`,
        recommendations: [],
        decisionBasis
      });
    }
    if (gate.dailyLimitReached) {
      decisionBasis.push('pilot_daily_limit_reached');
      return buildResult({
        decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
        autoPublishAllowed: false,
        launchMode: launch.mode,
        scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
        confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
        defects: activeDefects,
        uncertainObservations,
        reason: `Verification passed (${overallScore}/100), but the daily pilot auto-publication limit (${gate.dailyLimit}) has been reached. Photos do NOT need to be re-uploaded.`,
        recommendations: [],
        decisionBasis
      });
    }
    if (uncertaintyLevel === 'high' || clampedModelConf < launch.pilotMinConfidence) {
      decisionBasis.push('pilot_mode_confidence_gate_held');
      return buildResult({
        decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
        autoPublishAllowed: false,
        launchMode: launch.mode,
        scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
        confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
        defects: activeDefects,
        uncertainObservations,
        reason: `Verification passed (${overallScore}/100) but was held under operational pilot gate (confidence ${clampedModelConf}, uncertainty ${uncertaintyLevel}).`,
        recommendations: [],
        decisionBasis
      });
    }
  }

  decisionBasis.push(launch.mode === 'pilot' ? 'passed_all_checks_pilot_mode' : 'passed_all_automated_checks');
  return buildResult({
    decision: 'APPROVED',
    autoPublishAllowed: true,
    launchMode: launch.mode,
    scores: { imageQualityScore, clothingVisibilityScore, physicalConditionScore, defectSeverityScore, overallScore },
    confidence: { defectConfidence, modelConfidence: clampedModelConf, uncertaintyLevel },
    defects: activeDefects,
    uncertainObservations,
    reason: activeDefects.length === 0
      ? 'Approved: Uploaded images passed pixel quality, visibility, and semantic AI defect checks.'
      : `Approved with minor notes: ${activeDefects.length} minor observation(s) logged; meets listing standards (${overallScore}/100).`,
    recommendations: [],
    decisionBasis
  });
}

function getLaunchPolicy() {
  const mode = String(process.env.AI_LAUNCH_MODE || '').toLowerCase().trim();
  const flagTrue = process.env.AI_AUTO_PUBLISH_ENABLED === 'true';
  const flagFalse = process.env.AI_AUTO_PUBLISH_ENABLED === 'false';

  if (flagFalse || mode === 'disabled') {
    return { mode: 'disabled', autoPublishEnabled: false, pilotMinConfidence: 0.75 };
  }
  if (mode === 'pilot' && flagTrue) {
    return { mode: 'pilot', autoPublishEnabled: true, pilotMinConfidence: 0.75 };
  }
  if (flagTrue) {
    return { mode: mode === 'pilot' ? 'pilot' : 'enabled', autoPublishEnabled: true, pilotMinConfidence: 0.75 };
  }
  // Safe production default: disabled until explicitly enabled
  const autoPublishEnabled = process.env.NODE_ENV !== 'production';
  return { mode: autoPublishEnabled ? 'enabled' : 'disabled', autoPublishEnabled, pilotMinConfidence: 0.75 };
}

function deduplicateDefects(defects) {
  const seen = new Set();
  const out = [];
  for (const d of defects) {
    const key = `${d.type}|${d.severity}|${d.location}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

function zeroScores() {
  return {
    imageQualityScore: 0,
    clothingVisibilityScore: 0,
    physicalConditionScore: 0,
    defectSeverityScore: 0,
    overallScore: 0
  };
}

function buildResult({
  decision,
  autoPublishAllowed = false,
  launchMode = 'disabled',
  scores,
  confidence,
  defects,
  uncertainObservations,
  reason,
  recommendations,
  decisionBasis
}) {
  const grade =
    decision === 'REJECTED'
      ? scores.overallScore >= 50 ? 'C' : 'D'
      : scores.overallScore >= 88
        ? 'A'
        : scores.overallScore >= 72
          ? 'B'
          : 'C';

  const summary = {
    total_defects: defects.length,
    critical_defects: defects.filter((d) => d.severity === 'critical').length,
    moderate_defects: defects.filter((d) => d.severity === 'moderate').length,
    minor_defects: defects.filter((d) => d.severity === 'minor').length,
    uncertain_observations: uncertainObservations.length,
    stains_count: defects.filter((d) => String(d.type).includes('stain') || String(d.type).includes('dark_spot')).length,
    tears_and_holes_count: defects.filter((d) => ['tear', 'hole', 'frayed_fabric'].some((t) => String(d.type).includes(t))).length,
    wear_and_pilling_count: defects.filter((d) => ['wear', 'pilling', 'fading'].some((t) => String(d.type).includes(t))).length
  };

  return {
    decision,
    passed: decision === 'APPROVED' && Boolean(autoPublishAllowed),
    autoPublishAllowed: decision === 'APPROVED' && Boolean(autoPublishAllowed),
    launchMode,
    validationStatus: 'unvalidated_not_benchmarked',
    is_selected_for_rental: decision === 'APPROVED' && Boolean(autoPublishAllowed),
    grade,
    quality_score: scores.overallScore,
    confidenceScore: confidence.modelConfidence,
    scores,
    confidence,
    summary,
    defects: {
      stainDetected: summary.stains_count > 0,
      tearDetected: summary.tears_and_holes_count > 0,
      wearLevel: summary.wear_and_pilling_count > 0 ? 'moderate' : 'none',
      items: defects
    },
    uncertainObservations,
    reason,
    recommendations,
    decisionBasis,
    thresholds: DEFAULT_THRESHOLDS,
    modelVersion: MODEL_VERSION,
    verifiedAt: new Date().toISOString()
  };
}

function clampScore(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function avg(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

module.exports = {
  MODEL_VERSION,
  DEFAULT_THRESHOLDS,
  computeScoresAndDecision
};
