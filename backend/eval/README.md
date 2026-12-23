# ReLooka AI Verification Evaluation Dataset & Manifest Guide

This directory defines the manifest schema for running reproducible, independently labelled evaluations with `backend/scripts/evaluate_ai.js`.

## Guarantees & Anti-Leakage Rules
- **Do NOT fabricate labels or metrics.** Every sample must use real clothing photographs with human-verified ground truth.
- **No split leakage:** `evaluate_ai.js` aborts (`exit 2`) if the same `garmentId` OR the same image SHA-256 hash appears across multiple splits (`train` / `val` / `test`).
- **Independent garment counting:** Reports both `uniqueGarmentCount` and `totalImagesEvaluated` separately so multi-angle views of one garment are never misrepresented as independent garments.
- **Safety gate:** Keep `AI_AUTO_PUBLISH_ENABLED=false` until the live Gemini evaluation report satisfies your target false acceptance rate (FAR) and critical-defect miss rate.

## Running Evaluation
```bash
export GEMINI_API_KEY="<your-key>"
export GEMINI_VISION_MODEL="gemini-3.5-flash-lite"
export AI_AUTO_PUBLISH_ENABLED="false"

node backend/scripts/evaluate_ai.js \
  --manifest backend/eval/manifest.json \
  --split test \
  --out backend/eval/report_test.json
```

Note: `evaluate_ai.js` scores `VERIFICATION_PASSED_NOT_PUBLISHED` as `APPROVED` so the `AI_AUTO_PUBLISH_ENABLED=false` safety flag does not distort precision/recall metrics.

## Annotation Guidelines (Consistent Labelling)
Two independent annotators should agree on labels before adding a garment to `test`:
- **`APPROVED`** (`hasCriticalDefect: false`): Clean wearable clothing in sufficient lighting/focus; minor cosmetic creases, normal fabric weave, printed patterns, lighting shadows, and natural folds belong here (never label hard negatives as defects).
- **`REJECTED`** (`hasCriticalDefect: true` when severe):
  - **Critical**: visible holes, tears, cuts, burn marks, large/obvious stains, missing primary closure/zipper, or **non-clothing** content (screenshots, memes, cars, food, empty room).
  - **Moderate (`hasCriticalDefect: false` unless unwearable)**: multiple moderate stains, noticeable discoloration/fading across panels, significant pilling, or damaged stitching/hems.
- **`NEEDS_REUPLOAD`** (`hasCriticalDefect: false`): Blurry/out-of-focus photos, severe under/overexposure, obstructed garment views, or mismatched photos of different garments where condition cannot be judged reliably.

## Final Test-Set Discipline
- Use `--split val` while iterating on Gemini prompts, CV rules, or thresholds.
- Keep `--split test` completely untouched until the candidate model/prompt version is frozen.
