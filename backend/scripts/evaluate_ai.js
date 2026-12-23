#!/usr/bin/env node
/**
 * ReLooka Reproducible AI Clothing Verification Evaluation Pipeline
 *
 * Usage:
 *   node scripts/evaluate_ai.js --manifest ./eval/manifest.json [--split test] [--out ./eval/report.json]
 *
 * Guarantees:
 *  - Refuses to run or fabricate metrics if manifest or image files are missing.
 *  - Detects & ABORTS on dataset split leakage (same garmentId OR identical image SHA-256 across splits).
 *  - Tracks unique garmentId count separately from total image count (never double-counts views).
 *  - Reports precision, recall, F1, 3x3 confusion matrix, FAR, FRR, critical-defect miss rate,
 *    latency p50/p95/max, per-category/per-damageType/per-lighting breakdowns, and systematic FP/FN lists.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mlClient = require('../src/modules/ml/ml.client');
const { analyzeSingleImage, hammingDistance } = require('../src/modules/ml/imageAnalysis');

const CLASSES = ['APPROVED', 'REJECTED', 'NEEDS_REUPLOAD'];
const NEAR_DUP_DHASH_THRESHOLD = 4;

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--manifest' && argv[i + 1]) args.manifest = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (argv[i] === '--split' && argv[i + 1]) args.split = argv[++i];
  }
  return args;
}

function emptyMatrix() {
  const m = {};
  for (const actual of CLASSES) {
    m[actual] = {};
    for (const pred of CLASSES) m[actual][pred] = 0;
  }
  return m;
}

function safeDiv(num, den) {
  return den === 0 ? null : Math.round((num / den) * 10000) / 10000;
}

/**
 * Wilson score 95% confidence interval for a binomial proportion (z = 1.959964).
 * Accurate for small sample sizes and proportions near 0 or 1.
 */
function wilsonCI(successes, n, z = 1.959964) {
  if (n <= 0) return null;
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return {
    lower: Math.max(0, Math.round((center - margin) * 10000) / 10000),
    upper: Math.min(1, Math.round((center + margin) * 10000) / 10000)
  };
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function checkLeakageAndLoad(samples, manifestDir) {
  const garmentSplits = new Map();
  const hashSplits = new Map();
  const dHashesBySplit = []; // { split, dHash, relImg, sampleId }
  const loaded = [];

  for (const sample of samples) {
    const garmentId = sample.garmentId || sample.id;
    const split = sample.split || 'unspecified';
    const expected = String(sample.expectedDecision || '').toUpperCase();
    if (!CLASSES.includes(expected)) {
      throw new Error(`Sample ${sample.id} has invalid expectedDecision "${expected}"`);
    }

    if (garmentSplits.has(garmentId) && garmentSplits.get(garmentId) !== split) {
      throw new Error(
        `DATA_LEAKAGE_DETECTED: garmentId "${garmentId}" appears in multiple splits ("${garmentSplits.get(garmentId)}" and "${split}")`
      );
    }
    garmentSplits.set(garmentId, split);

    const buffers = [];
    for (const relImg of sample.images || []) {
      const fullImg = path.resolve(manifestDir, relImg);
      if (!fs.existsSync(fullImg)) {
        throw new Error(`Missing image file for sample ${sample.id}: ${fullImg}`);
      }
      const buf = fs.readFileSync(fullImg);
      const h = sha256(buf);
      if (hashSplits.has(h) && hashSplits.get(h) !== split) {
        throw new Error(
          `DATA_LEAKAGE_DETECTED: identical image (${relImg}) appears in multiple splits ("${hashSplits.get(h)}" and "${split}")`
        );
      }
      hashSplits.set(h, split);

      // Perceptual near-duplicate check (dHash) across splits
      const analysis = analyzeSingleImage(buf, 0);
      if (analysis.valid && analysis.localCvAvailable && analysis.dHash) {
        for (const prev of dHashesBySplit) {
          if (prev.split !== split) {
            const dist = hammingDistance(analysis.dHash, prev.dHash);
            if (dist <= NEAR_DUP_DHASH_THRESHOLD) {
              throw new Error(
                `NEAR_DUPLICATE_LEAKAGE_DETECTED: "${relImg}" (${split}) matches "${prev.relImg}" (${prev.split}) with dHash distance ${dist}`
              );
            }
          }
        }
        dHashesBySplit.push({ split, dHash: analysis.dHash, relImg, sampleId: sample.id });
      }

      buffers.push(buf);
    }

    loaded.push({ ...sample, garmentId, split, expected, buffers });
  }

  return loaded;
}

function recordGroup(map, key, isCorrect) {
  const k = key || 'unspecified';
  if (!map[k]) map[k] = { total: 0, correct: 0 };
  map[k].total++;
  if (isCorrect) map[k].correct++;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.manifest) {
    console.error('ERROR: Missing --manifest <path-to-manifest.json>');
    process.exit(2);
  }

  const manifestPath = path.resolve(args.manifest);
  if (!fs.existsSync(manifestPath)) {
    console.error(`ERROR: Manifest not found at ${manifestPath}`);
    console.error('No evaluation metrics were generated. Provide an independently labelled dataset manifest.');
    process.exit(2);
  }

  const manifestDir = path.dirname(manifestPath);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const allSamples = Array.isArray(manifest.samples) ? manifest.samples : [];
  if (allSamples.length === 0) {
    console.error('ERROR: Manifest contains 0 samples.');
    process.exit(2);
  }

  // Always check leakage across the ENTIRE manifest before filtering by --split
  let loadedAll;
  try {
    loadedAll = checkLeakageAndLoad(allSamples, manifestDir);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(2);
  }

  const targetSamples = args.split
    ? loadedAll.filter((s) => s.split === args.split)
    : loadedAll;

  if (targetSamples.length === 0) {
    console.error(`ERROR: No samples match split "${args.split}".`);
    process.exit(2);
  }

  const matrix = emptyMatrix();
  const latencies = [];
  const results = [];
  const byCategory = {};
  const byDamageType = {};
  const byLighting = {};
  const falsePositives = [];
  const falseNegatives = [];
  const uniqueGarments = new Set();
  let totalImagesEvaluated = 0;
  let apiFailures = 0;
  let criticalTotal = 0;
  let criticalApproved = 0;
  let negativeTotal = 0;
  let falseAccepts = 0;
  let positiveTotal = 0;
  let falseRejects = 0;

  for (const sample of targetSamples) {
    uniqueGarments.add(sample.garmentId);
    totalImagesEvaluated += sample.buffers.length;

    const out = await mlClient.verifyListingImages(sample.buffers, { outfitName: sample.id });
    // Treat VERIFICATION_PASSED_NOT_PUBLISHED as APPROVED for model accuracy scoring
    // so the AI_AUTO_PUBLISH_ENABLED safety flag doesn't distort precision/recall.
    const rawDecision = out.decision;
    const predicted =
      rawDecision === 'VERIFICATION_PASSED_NOT_PUBLISHED'
        ? 'APPROVED'
        : CLASSES.includes(rawDecision)
          ? rawDecision
          : 'NEEDS_REUPLOAD';

    latencies.push(out.latencyMs || 0);
    if (out.visionProvider?.status === 'failed') apiFailures++;

    const isCorrect = predicted === sample.expected;
    matrix[sample.expected][predicted] += 1;

    if (sample.expected === 'APPROVED') {
      positiveTotal++;
      if (predicted !== 'APPROVED') {
        falseRejects++;
        falseNegatives.push({
          id: sample.id,
          garmentId: sample.garmentId,
          expected: sample.expected,
          predicted,
          damageType: sample.damageType || 'none',
          category: sample.category || 'unspecified',
          scores: out.scores,
          confidence: out.confidence,
          decisionBasis: out.decisionBasis,
          reason: out.reason
        });
      }
    } else {
      negativeTotal++;
      if (predicted === 'APPROVED') {
        falseAccepts++;
        falsePositives.push({
          id: sample.id,
          garmentId: sample.garmentId,
          expected: sample.expected,
          predicted,
          hasCriticalDefect: Boolean(sample.hasCriticalDefect),
          damageType: sample.damageType || 'unknown',
          category: sample.category || 'unspecified',
          scores: out.scores,
          confidence: out.confidence,
          decisionBasis: out.decisionBasis,
          reason: out.reason
        });
      }
    }

    if (sample.hasCriticalDefect) {
      criticalTotal++;
      if (predicted === 'APPROVED') criticalApproved++;
    }

    recordGroup(byCategory, sample.category, isCorrect);
    recordGroup(byDamageType, sample.damageType, isCorrect);
    recordGroup(byLighting, sample.lighting, isCorrect);

    results.push({
      id: sample.id,
      garmentId: sample.garmentId,
      split: sample.split,
      imageCount: sample.buffers.length,
      expected: sample.expected,
      predicted,
      rawDecision,
      correct: isCorrect,
      hasCriticalDefect: Boolean(sample.hasCriticalDefect),
      category: sample.category || 'unspecified',
      damageType: sample.damageType || 'unknown',
      lighting: sample.lighting || 'unknown',
      scores: out.scores,
      confidence: out.confidence,
      visionStatus: out.visionProvider?.status || 'unknown',
      decisionBasis: out.decisionBasis,
      latencyMs: out.latencyMs
    });
  }

  const perClass = {};
  for (const c of CLASSES) {
    const tp = matrix[c][c];
    const fp = CLASSES.filter((a) => a !== c).reduce((s, a) => s + matrix[a][c], 0);
    const fn = CLASSES.filter((p) => p !== c).reduce((s, p) => s + matrix[c][p], 0);
    const precision = safeDiv(tp, tp + fp);
    const recall = safeDiv(tp, tp + fn);
    const f1 =
      precision !== null && recall !== null && precision + recall > 0
        ? Math.round(((2 * precision * recall) / (precision + recall)) * 10000) / 10000
        : null;
    perClass[c] = { tp, fp, fn, precision, recall, f1 };
  }

  const totalCorrect = CLASSES.reduce((s, c) => s + matrix[c][c], 0);
  const actualRejectedTotal = CLASSES.reduce((s, p) => s + matrix.REJECTED[p], 0);
  const rejectedCorrectlyCount = matrix.REJECTED.REJECTED;
  const approvedMisroutedToRejected = matrix.APPROVED.REJECTED;
  const approvedHeldAsNeedsReupload = matrix.APPROVED.NEEDS_REUPLOAD;
  const multiImageGarmentCount = targetSamples.filter((s) => s.buffers.length > 1).length;
  latencies.sort((a, b) => a - b);

  const finalizeGroup = (m) =>
    Object.fromEntries(
      Object.entries(m).map(([k, v]) => [k, { ...v, accuracy: safeDiv(v.correct, v.total) }])
    );

  const report = {
    datasetVersion: manifest.datasetVersion || 'unnamed',
    evaluatedSplit: args.split || 'all',
    testSetIntegrityNote:
      args.split === 'test'
        ? 'FINAL_TEST_SPLIT: Do NOT tune prompts, thresholds, or scoring rules based on these results. Tune on val only.'
        : 'Tune prompts/thresholds on val split only; reserve test split for final unbiased measurement.',
    leakageCheckPassed: true,
    leakageChecks: ['garmentId_cross_split', 'sha256_cross_split', 'dhash_near_duplicate_cross_split'],
    modelVersion: mlClient.modelVersion,
    evaluatedAt: new Date().toISOString(),
    sampleCount: targetSamples.length,
    uniqueGarmentCount: uniqueGarments.size,
    multiImageGarmentCount,
    totalImagesEvaluated,
    overallAccuracy: safeDiv(totalCorrect, targetSamples.length),
    overallAccuracyCI95: wilsonCI(totalCorrect, targetSamples.length),
    falseAcceptanceRate: safeDiv(falseAccepts, negativeTotal),
    falseAcceptanceRateCI95: wilsonCI(falseAccepts, negativeTotal),
    falseRejectionRate: safeDiv(falseRejects, positiveTotal),
    falseRejectionRateCI95: wilsonCI(falseRejects, positiveTotal),
    falseRejectionBreakdown: {
      approvedMisroutedToRejected,
      approvedHeldAsNeedsReupload
    },
    defectRejectionRate: safeDiv(rejectedCorrectlyCount, actualRejectedTotal),
    defectRejectionRateCI95: wilsonCI(rejectedCorrectlyCount, actualRejectedTotal),
    criticalDefectMissRate: safeDiv(criticalApproved, criticalTotal),
    criticalDefectMissRateCI95: wilsonCI(criticalApproved, criticalTotal),
    apiFailureRate: safeDiv(apiFailures, targetSamples.length),
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      max: latencies.length ? latencies[latencies.length - 1] : null
    },
    confusionMatrix: matrix,
    perClassMetrics: perClass,
    byCategory: finalizeGroup(byCategory),
    byDamageType: finalizeGroup(byDamageType),
    byLighting: finalizeGroup(byLighting),
    falsePositives,
    falseNegatives,
    samples: results
  };

  console.log(JSON.stringify(report, null, 2));
  if (args.out) {
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  }
}

main().catch((err) => {
  console.error('Evaluation failed:', err.message);
  process.exit(1);
});
