/**
 * ReLooka Real Pixel-Level Computer Vision & Image Quality Analyzer
 * Zero-native-dependency implementation using jpeg-js and pngjs so it runs
 * identically on Windows dev machines and node:20-alpine production containers.
 *
 * Measures REAL image statistics from decoded RGBA pixels:
 *  - Magic-byte format verification (prevents spoofed non-image uploads)
 *  - Resolution & aspect ratio validation
 *  - Sharpness / blur detection via Laplacian variance
 *  - Exposure & lighting analysis (mean luminance, clipping ratios, contrast std, color cast)
 *  - Foreground garment coverage estimation via border-referenced color distance
 *  - Local anomaly candidate detection (dark/stain/tear clusters) with normalized
 *    bounding boxes and approximate quadrant locations (never fabricated)
 *  - 64-bit perceptual difference hash (dHash) for duplicate detection
 *  - Normalized RGB histogram for multi-image garment consistency checking
 */

const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');

const DEFAULT_LIMITS = {
  maxBytes: 15 * 1024 * 1024,
  minWidth: 160,
  minHeight: 160,
  analysisMaxDim: 320, // Downscale target for fast, consistent spatial metrics
  minLaplacianVariance: 32, // Below => blurry / out of focus
  minMeanLuminance: 32, // Below => underexposed / too dark
  maxMeanLuminance: 232, // Above => overexposed / washed out
  maxUnderexposedRatio: 0.55,
  maxOverexposedRatio: 0.55,
  minCoveragePct: 14, // Below => garment barely visible or missing
  minContrastStd: 10 // Below => flat / blank / solid image
};

/**
 * Validate image magic bytes (never trust Content-Type or file extension alone).
 */
function detectImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/**
 * Decode JPEG or PNG buffer into { width, height, data: Uint8Array RGBA }.
 */
function decodeImage(buffer, format) {
  if (format === 'jpeg') {
    const decoded = jpeg.decode(buffer, { useTArray: true, maxMemoryUsageInMB: 128 });
    if (!decoded || !decoded.width || !decoded.height) {
      throw new Error('Failed to decode JPEG pixel data');
    }
    return { width: decoded.width, height: decoded.height, data: decoded.data };
  }
  if (format === 'png') {
    const decoded = PNG.sync.read(buffer);
    if (!decoded || !decoded.width || !decoded.height) {
      throw new Error('Failed to decode PNG pixel data');
    }
    return { width: decoded.width, height: decoded.height, data: decoded.data };
  }
  if (format === 'webp') {
    // WebP binary cannot be decoded by jpeg-js/pngjs; report explicitly so caller
    // can route to Gemini Vision or ask for JPEG/PNG rather than faking pixels.
    return { width: 0, height: 0, data: null, webpUnsupportedForLocalCv: true };
  }
  throw new Error(`Unsupported image format: ${format}`);
}

/**
 * Nearest-neighbor downsample for fast, deterministic CV analysis.
 */
function downsample(img, maxDim) {
  const { width, height, data } = img;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const outW = Math.max(16, Math.round(width * scale));
  const outH = Math.max(16, Math.round(height * scale));
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(height - 1, Math.floor((y / outH) * height));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(width - 1, Math.floor((x / outW) * width));
      const si = (sy * width + sx) * 4;
      const di = (y * outW + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = data[si + 3];
    }
  }
  return { width: outW, height: outH, data: out };
}

function lumaAt(data, idx) {
  return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
}

/**
 * Build grayscale Float32Array luminance buffer.
 */
function toGrayscale(img) {
  const { width, height, data } = img;
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    gray[i] = lumaAt(data, i * 4);
  }
  return gray;
}

/**
 * Compute Laplacian variance (standard focus/blur metric).
 * Higher values = sharper edges; very low values = blur or flat image.
 */
function computeLaplacianVariance(gray, width, height) {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

/**
 * Compute lighting, exposure, dynamic range, and color cast metrics.
 */
function computeLightingMetrics(img, gray) {
  const total = gray.length;
  let sum = 0;
  let sumSq = 0;
  let under = 0;
  let over = 0;
  let minL = 255;
  let maxL = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let i = 0; i < total; i++) {
    const g = gray[i];
    sum += g;
    sumSq += g * g;
    if (g < 25) under++;
    if (g > 240) over++;
    if (g < minL) minL = g;
    if (g > maxL) maxL = g;

    const p = i * 4;
    sumR += img.data[p];
    sumG += img.data[p + 1];
    sumB += img.data[p + 2];
  }

  const meanLuminance = sum / total;
  const contrastStd = Math.sqrt(Math.max(0, sumSq / total - meanLuminance * meanLuminance));
  const underexposedRatio = under / total;
  const overexposedRatio = over / total;
  const dynamicRange = maxL - minL;

  const avgR = sumR / total;
  const avgG = sumG / total;
  const avgB = sumB / total;
  const maxChan = Math.max(avgR, avgG, avgB);
  const minChan = Math.min(avgR, avgG, avgB);
  const colorCastSpread = maxChan - minChan;

  let exposureVerdict = 'OPTIMAL';
  if (meanLuminance < DEFAULT_LIMITS.minMeanLuminance || underexposedRatio > DEFAULT_LIMITS.maxUnderexposedRatio) {
    exposureVerdict = 'UNDEREXPOSED';
  } else if (meanLuminance > DEFAULT_LIMITS.maxMeanLuminance || overexposedRatio > DEFAULT_LIMITS.maxOverexposedRatio) {
    exposureVerdict = 'OVEREXPOSED';
  } else if (meanLuminance < 55) {
    exposureVerdict = 'DIM';
  } else if (meanLuminance > 215) {
    exposureVerdict = 'BRIGHT';
  }

  let contrastVerdict = 'GOOD';
  if (contrastStd < DEFAULT_LIMITS.minContrastStd) contrastVerdict = 'VERY_LOW';
  else if (contrastStd < 22) contrastVerdict = 'LOW';

  return {
    meanLuminance: round2(meanLuminance),
    contrastStd: round2(contrastStd),
    dynamicRange: round2(dynamicRange),
    underexposedRatio: round3(underexposedRatio),
    overexposedRatio: round3(overexposedRatio),
    exposureVerdict,
    contrastVerdict,
    colorCastDetected: colorCastSpread > 75 && meanLuminance > 40 && meanLuminance < 220,
    colorCastSpread: round2(colorCastSpread),
    dominantColorRgb: [Math.round(avgR), Math.round(avgG), Math.round(avgB)]
  };
}

/**
 * Estimate foreground garment coverage using border pixels as background reference.
 * Returns foreground mask (Uint8Array 0/1) and coverage percentage + center-weighted stats.
 */
function estimateForegroundMask(img) {
  const { width, height, data } = img;
  const border = Math.max(2, Math.round(Math.min(width, height) * 0.06));

  let br = 0;
  let bg = 0;
  let bb = 0;
  let bCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y < border || y >= height - border || x < border || x >= width - border) {
        const i = (y * width + x) * 4;
        br += data[i];
        bg += data[i + 1];
        bb += data[i + 2];
        bCount++;
      }
    }
  }
  const refR = bCount ? br / bCount : 240;
  const refG = bCount ? bg / bCount : 240;
  const refB = bCount ? bb / bCount : 240;

  // Estimate border color variance to detect uniform vs cluttered background
  let borderVar = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y < border || y >= height - border || x < border || x >= width - border) {
        const i = (y * width + x) * 4;
        const dr = data[i] - refR;
        const dg = data[i + 1] - refG;
        const db = data[i + 2] - refB;
        borderVar += Math.sqrt(dr * dr + dg * dg + db * db);
      }
    }
  }
  const meanBorderDist = bCount ? borderVar / bCount : 0;
  const distThreshold = Math.max(24, Math.min(58, meanBorderDist * 1.45 + 22));

  const mask = new Uint8Array(width * height);
  let fgCount = 0;
  let fgSumR = 0;
  let fgSumG = 0;
  let fgSumB = 0;
  let centerFg = 0;
  let centerTotal = 0;

  const cx0 = Math.floor(width * 0.2);
  const cx1 = Math.floor(width * 0.8);
  const cy0 = Math.floor(height * 0.15);
  const cy1 = Math.floor(height * 0.85);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const i = idx * 4;
      const dr = data[i] - refR;
      const dg = data[i + 1] - refG;
      const db = data[i + 2] - refB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);

      const isCenter = x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1;
      if (isCenter) centerTotal++;

      if (dist > distThreshold) {
        mask[idx] = 1;
        fgCount++;
        fgSumR += data[i];
        fgSumG += data[i + 1];
        fgSumB += data[i + 2];
        if (isCenter) centerFg++;
      }
    }
  }

  const coveragePct = (fgCount / (width * height)) * 100;
  const centerCoveragePct = centerTotal ? (centerFg / centerTotal) * 100 : 0;
  const fgDominantRgb = fgCount
    ? [Math.round(fgSumR / fgCount), Math.round(fgSumG / fgCount), Math.round(fgSumB / fgCount)]
    : [Math.round(refR), Math.round(refG), Math.round(refB)];

  return {
    mask,
    coveragePct: round2(coveragePct),
    centerCoveragePct: round2(centerCoveragePct),
    uniformBackground: meanBorderDist < 22,
    backgroundRefRgb: [Math.round(refR), Math.round(refG), Math.round(refB)],
    foregroundDominantRgb: fgDominantRgb
  };
}

/**
 * Compute 64-bit perceptual difference hash (dHash) as a 16-char hex string.
 * Robust to minor resizing, compression, and slight exposure shifts.
 */
function computeDHash(img) {
  const w = 9;
  const h = 8;
  const bits = [];
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y / h) * img.height));
    let prev = null;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x / w) * img.width));
      const l = lumaAt(img.data, (sy * img.width + sx) * 4);
      if (prev !== null) {
        bits.push(l > prev ? 1 : 0);
      }
      prev = l;
    }
  }
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    const nibble = (bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3];
    hex += nibble.toString(16);
  }
  return hex;
}

/**
 * Hamming distance between two 16-char hex dHashes (0 = identical, 64 = opposite).
 */
function hammingDistance(h1, h2) {
  if (!h1 || !h2 || h1.length !== h2.length) return 64;
  let dist = 0;
  for (let i = 0; i < h1.length; i++) {
    let x = parseInt(h1[i], 16) ^ parseInt(h2[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/**
 * Compute normalized foreground-weighted 24-bin RGB color histogram (8 bins/channel)
 * for multi-image garment color consistency checks.
 */
function computeColorHistogram(img, mask) {
  const bins = new Float64Array(24);
  let total = 0;
  const useMask = mask && mask.length === img.width * img.height;
  let maskCount = 0;
  if (useMask) {
    for (let i = 0; i < mask.length; i++) maskCount += mask[i];
  }
  const applyMask = useMask && maskCount > img.width * img.height * 0.08;

  for (let i = 0; i < img.width * img.height; i++) {
    if (applyMask && mask[i] === 0) continue;
    const p = i * 4;
    bins[Math.min(7, img.data[p] >> 5)] += 1;
    bins[8 + Math.min(7, img.data[p + 1] >> 5)] += 1;
    bins[16 + Math.min(7, img.data[p + 2] >> 5)] += 1;
    total += 1;
  }
  if (total === 0) return Array.from(bins);
  return Array.from(bins, (v) => round4(v / total));
}

/**
 * Cosine similarity between two equal-length histograms (0 to 1).
 */
function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return round4(dot / (Math.sqrt(magA) * Math.sqrt(magB)));
}

/**
 * Convert normalized bounding box center to a readable garment zone label.
 */
function describeLocation(bbox) {
  const cx = (bbox[0] + bbox[2]) / 2;
  const cy = (bbox[1] + bbox[3]) / 2;
  const vert = cy < 0.35 ? 'upper' : cy > 0.65 ? 'lower' : 'center';
  const horiz = cx < 0.35 ? 'left' : cx > 0.65 ? 'right' : 'middle';
  if (vert === 'center' && horiz === 'middle') return 'center front area';
  return `${vert} ${horiz} area`;
}

/**
 * Detect localized visual anomalies inside the foreground region by dividing into
 * a spatial grid and identifying coherent high-deviation cells (e.g., strong dark
 * patches / stains / tears / holes) relative to the garment's median color.
 *
 * IMPORTANT: Classical CV alone cannot prove semantic defect type (e.g. printed motif
 * vs stain). Therefore anomalies found solely by this detector are labeled carefully
 * as visual anomaly candidates with severity and certainty level, and only extreme
 * high-deviation contiguous patches trigger disqualifying flags without vision confirmation.
 */
function detectLocalizedAnomalies(img, fgInfo) {
  const { width, height, data } = img;
  const { mask, coveragePct, foregroundDominantRgb } = fgInfo;
  if (coveragePct < DEFAULT_LIMITS.minCoveragePct) return { anomalies: [], colorUniformityScore: 0 };

  const fgCount = mask.reduce((acc, v) => acc + v, 0);
  if (fgCount < 100) return { anomalies: [], colorUniformityScore: 0 };

  // Use ROBUST per-channel MEDIAN color + MAD (median absolute deviation) so that
  // a large stain/tear/hole (even 20-35% of the garment!) cannot corrupt the baseline
  // color or inflate variance and hide itself.
  const sampleStep = Math.max(1, Math.floor(fgCount / 4000));
  const rSamples = [];
  const gSamples = [];
  const bSamples = [];
  let seen = 0;
  for (let i = 0; i < width * height; i++) {
    if (!mask[i]) continue;
    if (seen++ % sampleStep !== 0) continue;
    const p = i * 4;
    rSamples.push(data[p]);
    gSamples.push(data[p + 1]);
    bSamples.push(data[p + 2]);
  }
  const domR = median(rSamples);
  const domG = median(gSamples);
  const domB = median(bSamples);
  const domLuma = 0.299 * domR + 0.587 * domG + 0.114 * domB;

  const distSamples = [];
  let distSum = 0;
  seen = 0;
  for (let i = 0; i < width * height; i++) {
    if (!mask[i]) continue;
    const p = i * 4;
    const d = Math.sqrt(
      (data[p] - domR) ** 2 + (data[p + 1] - domG) ** 2 + (data[p + 2] - domB) ** 2
    );
    distSum += d;
    if (seen++ % sampleStep === 0) distSamples.push(d);
  }
  const meanDist = distSum / fgCount;
  const medDist = median(distSamples);
  const madDist = median(distSamples.map((d) => Math.abs(d - medDist)));
  const robustStd = madDist * 1.4826;
  const colorUniformityScore = round2(Math.max(0, Math.min(100, 100 - meanDist * 0.65)));

  // If fabric is heavily multi-colored/patterned (very high median deviation across
  // the majority of the garment), avoid flagging prints as confirmed defects.
  const isHighlyPatterned = medDist > 58 && robustStd > 30;

  const gridCols = 10;
  const gridRows = 10;
  const cellW = width / gridCols;
  const cellH = height / gridRows;
  const anomalyGrid = Array.from({ length: gridRows }, () => Array(gridCols).fill(null));

  // Robust deviation threshold unaffected by large outliers (tears/stains/holes)
  const colorDeltaThresh = Math.max(85, Math.min(155, medDist + Math.max(robustStd * 3.0, 45)));
  const minCellFgRatio = 0.55;

  for (let gy = 0; gy < gridRows; gy++) {
    for (let gx = 0; gx < gridCols; gx++) {
      const x0 = Math.floor(gx * cellW);
      const y0 = Math.floor(gy * cellH);
      const x1 = Math.min(width, Math.floor((gx + 1) * cellW));
      const y1 = Math.min(height, Math.floor((gy + 1) * cellH));

      let total = 0;
      let fg = 0;
      let strongDelta = 0;
      let darkCount = 0;
      let cr = 0;
      let cg = 0;
      let cb = 0;

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          total++;
          const idx = y * width + x;
          if (!mask[idx]) continue;
          fg++;
          const p = idx * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          cr += r;
          cg += g;
          cb += b;
          const d = Math.sqrt((r - domR) ** 2 + (g - domG) ** 2 + (b - domB) ** 2);
          if (d > colorDeltaThresh) strongDelta++;
          const l = 0.299 * r + 0.587 * g + 0.114 * b;
          if (domLuma - l > 65) darkCount++;
        }
      }

      if (total === 0 || fg / total < minCellFgRatio) continue;
      const outlierRatio = strongDelta / fg;
      const darkRatio = darkCount / fg;
      const cellMeanDist = Math.sqrt(
        (cr / fg - domR) ** 2 + (cg / fg - domG) ** 2 + (cb / fg - domB) ** 2
      );

      if (outlierRatio > 0.45 && cellMeanDist > colorDeltaThresh * 0.9) {
        anomalyGrid[gy][gx] = {
          outlierRatio,
          darkRatio,
          cellMeanDist
        };
      }
    }
  }

  // Group contiguous anomalous grid cells into bounding boxes via BFS
  const visited = Array.from({ length: gridRows }, () => Array(gridCols).fill(false));
  const anomalies = [];

  for (let gy = 0; gy < gridRows; gy++) {
    for (let gx = 0; gx < gridCols; gx++) {
      if (!anomalyGrid[gy][gx] || visited[gy][gx]) continue;
      const queue = [[gy, gx]];
      visited[gy][gx] = true;
      let minX = gx;
      let maxX = gx;
      let minY = gy;
      let maxY = gy;
      let cells = 0;
      let maxDelta = 0;
      let avgDark = 0;

      while (queue.length) {
        const [cy, cx] = queue.shift();
        const info = anomalyGrid[cy][cx];
        cells++;
        if (info.cellMeanDist > maxDelta) maxDelta = info.cellMeanDist;
        avgDark += info.darkRatio;
        minX = Math.min(minX, cx);
        maxX = Math.max(maxX, cx);
        minY = Math.min(minY, cy);
        maxY = Math.max(maxY, cy);

        for (const [dy, dx] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1]
        ]) {
          const ny = cy + dy;
          const nx = cx + dx;
          if (ny >= 0 && ny < gridRows && nx >= 0 && nx < gridCols && !visited[ny][nx] && anomalyGrid[ny][nx]) {
            visited[ny][nx] = true;
            queue.push([ny, nx]);
          }
        }
      }

      avgDark /= cells;
      const bbox = [
        round3(minX / gridCols),
        round3(minY / gridRows),
        round3((maxX + 1) / gridCols),
        round3((maxY + 1) / gridRows)
      ];
      const areaPct = round2(((bbox[2] - bbox[0]) * (bbox[3] - bbox[1])) * 100);

      // Ignore tiny single-cell noise when fabric is patterned
      if (isHighlyPatterned && cells <= 1) continue;

      let type = avgDark > 0.55 ? 'dark_spot_or_stain_candidate' : 'discoloration_or_surface_anomaly';
      let severity = 'minor';
      let certainty = isHighlyPatterned ? 'uncertain' : 'likely';

      if (!isHighlyPatterned && (cells >= 3 || areaPct >= 6 || maxDelta > 155)) {
        severity = cells >= 4 || maxDelta > 180 ? 'critical' : 'moderate';
        certainty = maxDelta > 150 && cells >= 2 ? 'confirmed' : 'likely';
      } else if (cells >= 2 || maxDelta > 125) {
        severity = 'moderate';
      }

      anomalies.push({
        type,
        severity,
        certainty,
        source: 'local_cv_anomaly',
        location: describeLocation(bbox),
        bbox,
        areaPct,
        colorDeviation: round2(maxDelta),
        confidence: round3(Math.min(0.92, Math.max(0.28, (maxDelta - 70) / 150))),
        description: isHighlyPatterned
          ? `Localized contrast variation (${areaPct}% area) near ${describeLocation(bbox)}; uncertain due to patterned fabric.`
          : `Localized ${avgDark > 0.55 ? 'dark spot / possible stain or tear' : 'color/surface anomaly'} (${areaPct}% area) near ${describeLocation(bbox)}.`
      });
    }
  }

  return { anomalies, colorUniformityScore, isHighlyPatterned };
}

/**
 * Simple heuristic compression / artifact check (8x8 JPEG block boundary ratio).
 * Honestly reported as an indicator only, not a forensic guarantee.
 */
function computeBlockinessIndicator(gray, width, height) {
  if (width < 32 || height < 32) return 0;
  let blockDiff = 0;
  let blockCount = 0;
  let innerDiff = 0;
  let innerCount = 0;

  for (let y = 0; y < height - 1; y++) {
    const row = y * width;
    for (let x = 0; x < width - 1; x++) {
      const diff = Math.abs(gray[row + x] - gray[row + x + 1]);
      if ((x + 1) % 8 === 0) {
        blockDiff += diff;
        blockCount++;
      } else {
        innerDiff += diff;
        innerCount++;
      }
    }
  }
  const avgBlock = blockCount ? blockDiff / blockCount : 0;
  const avgInner = innerCount ? innerDiff / innerCount : 1;
  return round3(avgBlock / Math.max(1, avgInner));
}

/**
 * Full single-image technical & CV analysis.
 */
function analyzeSingleImage(buffer, index = 0) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return {
      index,
      valid: false,
      errorCode: 'EMPTY_IMAGE',
      error: 'Uploaded image file is empty.'
    };
  }
  if (buffer.length > DEFAULT_LIMITS.maxBytes) {
    return {
      index,
      valid: false,
      errorCode: 'IMAGE_TOO_LARGE',
      error: `Image exceeds ${Math.round(DEFAULT_LIMITS.maxBytes / (1024 * 1024))}MB limit.`
    };
  }

  const format = detectImageFormat(buffer);
  if (!format) {
    return {
      index,
      valid: false,
      errorCode: 'INVALID_IMAGE_FORMAT',
      error: 'File content is not a valid JPEG, PNG, or WebP image (magic-byte check failed).'
    };
  }

  let decoded;
  try {
    decoded = decodeImage(buffer, format);
  } catch (err) {
    return {
      index,
      valid: false,
      errorCode: 'CORRUPTED_IMAGE',
      error: `Image could not be decoded: ${err.message}`
    };
  }

  if (decoded.webpUnsupportedForLocalCv) {
    return {
      index,
      valid: true,
      format,
      localCvAvailable: false,
      width: 0,
      height: 0,
      fileSizeBytes: buffer.length,
      qualityIssues: ['WEBP_LOCAL_CV_UNSUPPORTED'],
      lighting: null,
      sharpnessScore: null,
      coveragePct: null,
      centerCoveragePct: null,
      anomalies: [],
      dHash: null,
      colorHistogram: null,
      compressionBlockiness: null
    };
  }

  const origWidth = decoded.width;
  const origHeight = decoded.height;
  const small = downsample(decoded, DEFAULT_LIMITS.analysisMaxDim);
  const gray = toGrayscale(small);

  const sharpnessScore = round2(computeLaplacianVariance(gray, small.width, small.height));
  const lighting = computeLightingMetrics(small, gray);
  const fgInfo = estimateForegroundMask(small);
  const anomalyResult = detectLocalizedAnomalies(small, fgInfo);
  const dHash = computeDHash(small);
  const colorHistogram = computeColorHistogram(small, fgInfo.mask);
  const compressionBlockiness = computeBlockinessIndicator(gray, small.width, small.height);

  const qualityIssues = [];
  if (origWidth < DEFAULT_LIMITS.minWidth || origHeight < DEFAULT_LIMITS.minHeight) {
    qualityIssues.push('LOW_RESOLUTION');
  }
  if (lighting.exposureVerdict === 'UNDEREXPOSED') {
    qualityIssues.push('UNDEREXPOSED');
  }
  if (lighting.exposureVerdict === 'OVEREXPOSED') {
    qualityIssues.push('OVEREXPOSED');
  }
  if (lighting.contrastVerdict === 'VERY_LOW') {
    qualityIssues.push('VERY_LOW_CONTRAST');
  }
  if (sharpnessScore < DEFAULT_LIMITS.minLaplacianVariance && lighting.contrastVerdict !== 'VERY_LOW') {
    qualityIssues.push('BLURRY');
  }
  if (fgInfo.coveragePct < DEFAULT_LIMITS.minCoveragePct) {
    qualityIssues.push('LOW_GARMENT_VISIBILITY');
  }
  if (compressionBlockiness > 1.85) {
    qualityIssues.push('HEAVY_COMPRESSION_ARTIFACTS');
  }

  return {
    index,
    valid: true,
    localCvAvailable: true,
    format,
    width: origWidth,
    height: origHeight,
    fileSizeBytes: buffer.length,
    aspectRatio: round2(origWidth / Math.max(1, origHeight)),
    sharpnessScore,
    lighting,
    coveragePct: fgInfo.coveragePct,
    centerCoveragePct: fgInfo.centerCoveragePct,
    uniformBackground: fgInfo.uniformBackground,
    foregroundDominantRgb: fgInfo.foregroundDominantRgb,
    colorUniformityScore: anomalyResult.colorUniformityScore,
    isHighlyPatterned: Boolean(anomalyResult.isHighlyPatterned),
    anomalies: anomalyResult.anomalies,
    dHash,
    colorHistogram,
    compressionBlockiness,
    qualityIssues
  };
}

function median(values) {
  if (!values || values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

module.exports = {
  DEFAULT_LIMITS,
  detectImageFormat,
  decodeImage,
  analyzeSingleImage,
  hammingDistance,
  cosineSimilarity,
  describeLocation
};
