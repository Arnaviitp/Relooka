/**
 * Live Gemini Multimodal Vision Inspector
 * Uses Zod for strict structured JSON output validation.
 * Enforces explicit anti-hallucination rules, bounded timeout/retries,
 * and fail-closed error reporting. Never logs or exposes API keys.
 */

const { z } = require('zod');

const GEMINI_PROMPT_VERSION = 'relooka-vision-prompt-v2.1';

const defectSchema = z.object({
  type: z.enum([
    'hole',
    'tear',
    'frayed_fabric',
    'damaged_stitching',
    'loose_thread',
    'broken_button',
    'missing_closure',
    'stain',
    'discoloration',
    'fading',
    'pilling',
    'burn_mark',
    'dirt',
    'other'
  ]),
  severity: z.enum(['critical', 'moderate', 'minor']),
  certainty: z.enum(['confirmed', 'likely', 'uncertain']),
  location: z.string().min(1).max(120),
  imageIndex: z.number().int().min(0).max(5).default(0),
  confidence: z.number().finite().min(0).max(1),
  description: z.string().max(300).default('')
});

const visionResponseSchema = z.object({
  isClothing: z.boolean(),
  garmentVisible: z.boolean(),
  category: z.string().max(60).nullable(),
  color: z.string().max(60).nullable(),
  brand: z.string().max(80).nullable(),
  material: z.string().max(80).nullable(),
  styleDescription: z.string().max(300).nullable(),
  consistentGarmentAcrossImages: z.boolean(),
  insufficientEvidence: z.boolean(),
  missingViews: z.array(z.string().max(80)).max(6).default([]),
  defects: z.array(defectSchema).max(30).default([]),
  modelConfidence: z.number().finite().min(0).max(1),
  notes: z.string().max(500).default('')
});

const SYSTEM_INSPECTION_PROMPT = `You are a strict, evidence-based garment quality inspector for ReLooka, a clothing resale and rental marketplace.
Inspect ALL provided images carefully and respond ONLY with a single valid JSON object matching the exact schema below.

Anti-hallucination rules:
1. NEVER invent defects, stains, holes, brand names, fabric compositions, or sizes that are not clearly visible.
2. NEVER mistake normal fabric texture, weave, printed patterns, shadows, lighting reflections, folds, wrinkles, or decorative stitching for defects.
3. If an image is blurry, dark, obstructed, or inconclusive, set insufficientEvidence=true and use certainty="uncertain" rather than guessing.
4. Distinguish clearly between:
   - "confirmed": unambiguously visible physical defect
   - "likely": strong visual indication of defect
   - "uncertain": could be shadow, fold, print, or reflection
5. Set isClothing=false if the primary subject is NOT wearable clothing/garment (e.g., screenshot, car, food, meme, blank image, room only).
6. For multi-image uploads, set consistentGarmentAcrossImages=false if the images clearly show different garments.

Required JSON schema:
{
  "isClothing": boolean,
  "garmentVisible": boolean,
  "category": string | null,
  "color": string | null,
  "brand": string | null,
  "material": string | null,
  "styleDescription": string | null,
  "consistentGarmentAcrossImages": boolean,
  "insufficientEvidence": boolean,
  "missingViews": string[],
  "defects": [
    {
      "type": "hole|tear|frayed_fabric|damaged_stitching|loose_thread|broken_button|missing_closure|stain|discoloration|fading|pilling|burn_mark|dirt|other",
      "severity": "critical|moderate|minor",
      "certainty": "confirmed|likely|uncertain",
      "location": string,
      "imageIndex": number,
      "confidence": number,
      "description": string
    }
  ],
  "modelConfidence": number,
  "notes": string
}`;

async function inspectWithGeminiVision(imageItems, { timeoutMs = 15000, maxRetries = 1 } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !String(apiKey).trim()) {
    return {
      status: 'not_configured',
      provider: 'gemini',
      model: null,
      promptVersion: GEMINI_PROMPT_VERSION,
      error: 'GEMINI_API_KEY is not configured; semantic verification cannot run.',
      data: null
    };
  }

  const model = process.env.GEMINI_VISION_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const parts = [{ text: SYSTEM_INSPECTION_PROMPT }];

  for (const item of imageItems) {
    const mimeType =
      item.format === 'png' ? 'image/png' : item.format === 'webp' ? 'image/webp' : 'image/jpeg';
    parts.push({
      inlineData: {
        mimeType,
        data: item.buffer.toString('base64')
      }
    });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      });
      clearTimeout(timer);

      if (!res.ok) {
        lastError = new Error(`Gemini HTTP ${res.status}`);
        continue;
      }

      const payload = await res.json();
      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText || typeof rawText !== 'string') {
        lastError = new Error('Empty Gemini vision response');
        continue;
      }

      let parsedJson;
      try {
        parsedJson = JSON.parse(rawText);
      } catch (_) {
        lastError = new Error('Malformed JSON returned by Gemini vision');
        continue;
      }

      const checked = visionResponseSchema.safeParse(parsedJson);
      if (!checked.success) {
        lastError = new Error(`Gemini vision schema validation failed: ${checked.error.issues[0]?.path?.join('.') || 'invalid shape'}`);
        continue;
      }

      const validated = {
        ...checked.data,
        defects: checked.data.defects.map((d) => ({
          ...d,
          confidence: Math.round(d.confidence * 1000) / 1000,
          source: 'gemini_vision'
        })),
        modelConfidence: Math.round(checked.data.modelConfidence * 1000) / 1000
      };

      return {
        status: 'ok',
        provider: 'gemini',
        model,
        promptVersion: GEMINI_PROMPT_VERSION,
        error: null,
        data: validated
      };
    } catch (err) {
      clearTimeout(timer);
      const msg = err?.name === 'AbortError'
        ? `Gemini vision timeout after ${timeoutMs}ms`
        : (err?.message || 'Unknown vision API error');
      // Never leak URL or key in error message
      lastError = new Error(msg.replace(/key=[^&\s]+/gi, 'key=[REDACTED]'));
    }
  }

  return {
    status: 'failed',
    provider: 'gemini',
    model,
    promptVersion: GEMINI_PROMPT_VERSION,
    error: lastError ? lastError.message : 'Unknown vision API error',
    data: null
  };
}

module.exports = {
  inspectWithGeminiVision,
  visionResponseSchema,
  GEMINI_PROMPT_VERSION
};
