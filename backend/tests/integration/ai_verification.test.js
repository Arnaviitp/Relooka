const request = require('supertest');
const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');
const app = require('../../src/app');
const { setupTestDB, closeTestDB, clearTestDB } = require('../setup/db');
const Listing = require('../../src/modules/listings/listing.model');
const Hub = require('../../src/modules/hubs/hub.model');
const mlClient = require('../../src/modules/ml/ml.client');

function makeImage(width, height, pixelFn, format = 'jpeg') {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelFn(x, y, width, height);
      const i = (y * width + x) * 4;
      data[i] = Math.max(0, Math.min(255, r));
      data[i + 1] = Math.max(0, Math.min(255, g));
      data[i + 2] = Math.max(0, Math.min(255, b));
      data[i + 3] = 255;
    }
  }
  if (format === 'png') {
    const png = new PNG({ width, height });
    data.copy(png.data);
    return PNG.sync.write(png);
  }
  return jpeg.encode({ data, width, height }, 90).data;
}

function cleanGarmentImage(baseColor = [140, 38, 52], format = 'jpeg') {
  return makeImage(
    320,
    360,
    (x, y, w, h) => {
      const inGarment = x > w * 0.2 && x < w * 0.8 && y > h * 0.12 && y < h * 0.88;
      if (!inGarment) return [242, 240, 236];
      const weave = ((x + y) % 2 === 0 ? 12 : -12) + ((x % 7 === 0 || y % 7 === 0) ? 8 : 0);
      return [baseColor[0] + weave, baseColor[1] + weave, baseColor[2] + weave];
    },
    format
  );
}

function damagedGarmentImage() {
  return makeImage(320, 360, (x, y, w, h) => {
    const inGarment = x > w * 0.18 && x < w * 0.82 && y > h * 0.12 && y < h * 0.88;
    if (!inGarment) return [242, 240, 236];
    const inDamage = x > w * 0.34 && x < w * 0.68 && y > h * 0.3 && y < h * 0.65;
    if (inDamage) return [12, 10, 12];
    const weave = (x + y) % 2 === 0 ? 10 : -10;
    return [210 + weave, 195 + weave, 165 + weave];
  });
}

function darkImage() {
  return makeImage(320, 320, (x, y) => {
    const noise = (x * 13 + y * 7) % 10;
    return [8 + noise, 8 + noise, 8 + noise];
  });
}

function overexposedImage() {
  return makeImage(320, 320, () => [252, 252, 252]);
}

function tinyImage() {
  return makeImage(64, 64, (x, y) => {
    const weave = (x + y) % 2 === 0 ? 15 : -15;
    return [140 + weave, 40 + weave, 55 + weave];
  });
}

function mockGeminiJson(obj) {
  return jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }]
    })
  });
}

const CLEAN_VISION_RESPONSE = {
  isClothing: true,
  garmentVisible: true,
  category: 'Kurta Set',
  color: 'Burgundy',
  brand: null,
  material: 'Silk Blend',
  styleDescription: 'Structured festive kurta front view',
  consistentGarmentAcrossImages: true,
  insufficientEvidence: false,
  missingViews: [],
  defects: [],
  modelConfidence: 0.91,
  notes: 'Garment clearly visible with no confirmed visible defects.'
};

describe('Phase 3 & 5: Strict Semantic AI Clothing Verification & Automated Listing Workflow', () => {
  let lenderToken;
  let otherToken;
  let fetchSpy;

  beforeAll(async () => {
    await setupTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_AUTO_PUBLISH_ENABLED;
    if (fetchSpy) {
      fetchSpy.mockRestore();
      fetchSpy = null;
    }

    await Hub.create({
      name: 'Bandra Test Hub',
      code: 'BOM-TEST-01',
      partnerLaundryName: 'Test Cleaners',
      address: 'Hill Road',
      city: 'Mumbai',
      pincode: '400050',
      servicedPincodes: ['400050'],
      contactPhone: '+919999999999',
      capacity: 50,
      isActive: true
    });

    const r1 = await request(app).post('/api/v1/auth/signup').send({
      name: 'Verified Lender',
      email: 'lender-ai@relooka.test',
      phone: '+919111111111',
      password: 'Password@123',
      capabilities: ['renter', 'lender']
    });
    lenderToken = r1.body.data.tokens.accessToken;

    const r2 = await request(app).post('/api/v1/auth/signup').send({
      name: 'Other Buyer',
      email: 'buyer-ai@relooka.test',
      phone: '+919222222222',
      password: 'Password@123',
      capabilities: ['renter']
    });
    otherToken = r2.body.data.tokens.accessToken;
  });

  afterEach(() => {
    if (fetchSpy) {
      fetchSpy.mockRestore();
      fetchSpy = null;
    }
  });

  it('rejects spoofed non-image upload via magic-byte validation', async () => {
    const fakeBuffer = Buffer.from('not-a-real-image-just-plain-text');
    const res = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', fakeBuffer, { filename: 'spoof.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_IMAGE_FILE');
  });

  it('FAILS CLOSED when GEMINI_API_KEY is missing (pixel CV alone NEVER auto-approves)', async () => {
    const buf = cleanGarmentImage();
    const up = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', buf, { filename: 'front.jpg', contentType: 'image/jpeg' });

    const create = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'No Gemini Key Listing',
        category: 'Kurta Set',
        size: 'M',
        dailyRent: 599,
        photos: up.body.data.photos
      });

    expect(create.status).toBe(201);
    expect(create.body.data.status).toBe('needs_reupload');
    expect(create.body.data.isVerified).toBe(false);
    expect(create.body.data.aiVerification.decision).toBe('NEEDS_REUPLOAD');
    expect(create.body.data.aiVerification.decisionBasis).toContain('semantic_vision_not_configured_fail_closed');
  });

  it('FAILS CLOSED when Gemini returns HTTP error or malformed JSON', async () => {
    process.env.GEMINI_API_KEY = 'test-key-never-logged';
    fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{not valid json' }] } }]
      })
    });

    const res = await mlClient.inspectImageBuffer(cleanGarmentImage());
    expect(res.decision).toBe('NEEDS_REUPLOAD');
    expect(res.passed).toBe(false);
    expect(res.visionProvider.status).toBe('failed');
    expect(res.visionProvider.error).not.toContain('test-key-never-logged');

    fetchSpy.mockResolvedValue({ ok: false, status: 503 });
    const res503 = await mlClient.inspectImageBuffer(cleanGarmentImage());
    expect(res503.decision).toBe('NEEDS_REUPLOAD');
    expect(res503.decisionBasis).toContain('semantic_vision_api_failure_fail_closed');
  });

  it('FAILS CLOSED when Gemini response fails Zod schema validation', async () => {
    process.env.GEMINI_API_KEY = 'test-key-schema';
    fetchSpy = mockGeminiJson({ isClothing: 'yes_maybe', modelConfidence: 99 });

    const res = await mlClient.inspectImageBuffer(cleanGarmentImage());
    expect(res.decision).toBe('NEEDS_REUPLOAD');
    expect(res.visionProvider.status).toBe('failed');
  });

  it('returns NEEDS_REUPLOAD (not REJECTED) when a pitch-dark image causes Gemini to report isClothing=false', async () => {
    process.env.GEMINI_API_KEY = 'test-key-dark-reupload';
    fetchSpy = mockGeminiJson({
      ...CLEAN_VISION_RESPONSE,
      isClothing: false,
      garmentVisible: false
    });

    const res = await mlClient.inspectImageBuffer(darkImage());
    expect(res.decision).toBe('NEEDS_REUPLOAD');
    expect(res.decisionBasis).toContain('severe_image_quality_failure_needs_reupload');
    expect(res.recommendations.length).toBeGreaterThan(0);
  });

  it('REJECTS non-clothing image when Gemini reports isClothing=false', async () => {
    process.env.GEMINI_API_KEY = 'test-key-noncloth';
    fetchSpy = mockGeminiJson({
      ...CLEAN_VISION_RESPONSE,
      isClothing: false,
      garmentVisible: false
    });

    const res = await mlClient.inspectImageBuffer(cleanGarmentImage());
    expect(res.decision).toBe('REJECTED');
    expect(res.passed).toBe(false);
    expect(res.decisionBasis).toContain('vision_non_clothing_rejected');
  });

  it('does NOT penalize uncertain observations as confirmed defects', async () => {
    process.env.GEMINI_API_KEY = 'test-key-uncertain';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    fetchSpy = mockGeminiJson({
      ...CLEAN_VISION_RESPONSE,
      defects: [
        {
          type: 'stain',
          severity: 'moderate',
          certainty: 'uncertain',
          location: 'lower left hem',
          imageIndex: 0,
          confidence: 0.42,
          description: 'Possible shadow crease; inconclusive.'
        }
      ]
    });

    const res = await mlClient.inspectImageBuffer(cleanGarmentImage());
    expect(res.scores.physicalConditionScore).toBe(100);
    expect(res.uncertainObservations.length).toBe(1);
    expect(res.summary.total_defects).toBe(0);
    expect(res.decision).toBe('APPROVED');
  });

  it('returns VERIFICATION_PASSED_NOT_PUBLISHED (verified_unpublished, non-public) when AI_AUTO_PUBLISH_ENABLED=false', async () => {
    process.env.GEMINI_API_KEY = 'test-key-gate';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'false';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    const up = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', cleanGarmentImage(), { filename: 'clean.jpg', contentType: 'image/jpeg' });

    const create = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'Verified But Held Listing',
        category: 'Kurta Set',
        size: 'M',
        dailyRent: 599,
        photos: up.body.data.photos
      });

    expect(create.status).toBe(201);
    expect(create.body.data.status).toBe('verified_unpublished');
    expect(create.body.data.isVerified).toBe(true);
    expect(create.body.data.aiVerification.decision).toBe('VERIFICATION_PASSED_NOT_PUBLISHED');
    expect(create.body.data.aiVerification.decisionBasis).toContain('passed_checks_auto_publish_disabled');
    expect(create.body.data.aiVerification.reason).toMatch(/do NOT need to be re-uploaded/i);

    // Must remain non-public in catalog
    const pub = await request(app).get('/api/v1/listings?status=all');
    expect(pub.body.data.length).toBe(0);
  });

  it('automatically APPROVES and publishes when pixel CV + Gemini Vision both pass and auto-publish is enabled', async () => {
    process.env.GEMINI_API_KEY = 'test-key-approve';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    const buf = cleanGarmentImage();
    const up = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', buf, { filename: 'front.jpg', contentType: 'image/jpeg' });
    expect(up.status).toBe(200);
    const photoUrl = up.body.data.photos[0];

    const create = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'AI Verified Silk Kurta',
        category: 'Kurta Set',
        size: 'M',
        dailyRent: 599,
        photos: [photoUrl],
        idempotencyKey: 'idem-approve-001'
      });

    expect(create.status).toBe(201);
    expect(create.body.data.status).toBe('active');
    expect(create.body.data.isVerified).toBe(true);
    expect(create.body.data.aiVerification.decision).toBe('APPROVED');
    expect(create.body.data.aiVerification.scores.overallScore).toBeGreaterThanOrEqual(65);
    expect(create.body.data.aiVerification.modelVersion).toBe('relooka-cv-v2.0.0');

    // Public catalog MUST immediately display the AI-approved listing
    const pub = await request(app).get('/api/v1/listings');
    expect(pub.status).toBe(200);
    expect(pub.body.data.some((l) => l._id === create.body.data._id)).toBe(true);

    // Duplicate request with same idempotencyKey MUST NOT create a duplicate listing
    const dup = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'AI Verified Silk Kurta',
        category: 'Kurta Set',
        size: 'M',
        dailyRent: 599,
        photos: [photoUrl],
        idempotencyKey: 'idem-approve-001'
      });
    expect(dup.status).toBe(201);
    expect(dup.body.data._id).toBe(create.body.data._id);
    expect(await Listing.countDocuments({ lenderId: create.body.data.lenderId })).toBe(1);
  });

  it('automatically REJECTS garment image with critical damage patch and keeps it unpublished', async () => {
    process.env.GEMINI_API_KEY = 'test-key-damage';
    fetchSpy = mockGeminiJson({
      ...CLEAN_VISION_RESPONSE,
      defects: [
        {
          type: 'hole',
          severity: 'critical',
          certainty: 'confirmed',
          location: 'center front panel',
          imageIndex: 0,
          confidence: 0.94,
          description: 'Large dark tear/hole visible across center fabric.'
        }
      ]
    });

    const buf = damagedGarmentImage();
    const up = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', buf, { filename: 'damaged.jpg', contentType: 'image/jpeg' });
    expect(up.status).toBe(200);

    const create = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'Damaged Kurta Attempt',
        category: 'Kurta Set',
        size: 'M',
        dailyRent: 499,
        photos: up.body.data.photos
      });

    expect(create.status).toBe(201);
    expect(create.body.data.status).toBe('rejected');
    expect(create.body.data.isVerified).toBe(false);
    expect(create.body.data.aiVerification.decision).toBe('REJECTED');

    // Public catalog MUST NOT include rejected listings even with ?status=all
    const pub = await request(app).get('/api/v1/listings?status=all');
    expect(pub.body.data.length).toBe(0);

    // Other users MUST NOT view rejected listing directly
    const priv = await request(app)
      .get(`/api/v1/listings/${create.body.data._id}`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(priv.status).toBe(403);
  });

  it('returns NEEDS_REUPLOAD for pitch-dark, overexposed, tiny low-res, and mismatched images', async () => {
    process.env.GEMINI_API_KEY = 'test-key-quality';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    expect((await mlClient.inspectImageBuffer(darkImage())).decision).toBe('NEEDS_REUPLOAD');
    expect((await mlClient.inspectImageBuffer(overexposedImage())).decision).toBe('NEEDS_REUPLOAD');
    expect((await mlClient.inspectImageBuffer(tinyImage())).decision).toBe('NEEDS_REUPLOAD');

    const red = cleanGarmentImage([180, 25, 30], 'png');
    const blue = cleanGarmentImage([25, 50, 195], 'png');
    const mismatch = await mlClient.verifyListingImages([red, blue]);
    expect(mismatch.multiImageConsistency.hasGarmentMismatch).toBe(true);
    expect(mismatch.decision).toBe('NEEDS_REUPLOAD');

    const dup = await mlClient.verifyListingImages([red, red]);
    expect(dup.multiImageConsistency.hasDuplicates).toBe(true);
  });

  it('ignores client-spoofed mlInspection APPROVAL payload and supports authorized re-verification', async () => {
    const spoofed = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'Spoofed Approval Attempt',
        category: 'Saree',
        size: 'Free',
        dailyRent: 800,
        photos: [],
        mlInspection: { decision: 'APPROVED', passed: true, quality_score: 100 }
      });

    expect(spoofed.status).toBe(201);
    expect(spoofed.body.data.status).toBe('needs_reupload');
    expect(spoofed.body.data.isVerified).toBe(false);

    // Unauthorized re-verify attempt rejected
    const attack = await request(app)
      .post(`/api/v1/listings/${spoofed.body.data._id}/reverify`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ photos: ['/uploads/listings/photos/fake.jpg'] });
    expect(attack.status).toBe(403);

    // Authorized re-verify with Gemini Vision passing -> active
    process.env.GEMINI_API_KEY = 'test-key-reverify';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    const up = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', cleanGarmentImage(), { filename: 'fixed.jpg', contentType: 'image/jpeg' });

    const reverified = await request(app)
      .post(`/api/v1/listings/${spoofed.body.data._id}/reverify`)
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({ photos: up.body.data.photos });

    expect(reverified.status).toBe(200);
    expect(reverified.body.data.status).toBe('active');
    expect(reverified.body.data.isVerified).toBe(true);
  });

  it('enforces stricter pilot mode confidence gate and tracks operational monitoring metrics', async () => {
    process.env.GEMINI_API_KEY = 'test-key-pilot';
    process.env.AI_LAUNCH_MODE = 'pilot';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    fetchSpy = mockGeminiJson({ ...CLEAN_VISION_RESPONSE, modelConfidence: 0.4 });

    const held = await mlClient.inspectImageBuffer(cleanGarmentImage());
    expect(held.decision).toBe('VERIFICATION_PASSED_NOT_PUBLISHED');
    expect(held.launchMode).toBe('pilot');
    expect(held.validationStatus).toBe('unvalidated_not_benchmarked');
    expect(held.decisionBasis).toContain('pilot_mode_confidence_gate_held');

    // User issue reporting endpoint works
    const reportRes = await request(app)
      .post('/api/v1/listings/000000000000000000000001/report-ai-issue')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({ reason: 'false_rejection', notes: 'Normal shadow fold' });
    expect(reportRes.status).toBe(201);

    // Non-admin CANNOT access AI operational metrics
    const forbidden = await request(app)
      .get('/api/v1/listings/ai/metrics')
      .set('Authorization', `Bearer ${lenderToken}`);
    expect(forbidden.status).toBe(403);

    delete process.env.AI_LAUNCH_MODE;
  });

  it('enforces pilot daily limit, user allowlist, emergency rollback, auto-suspension, and persistent MongoDB audit metrics', async () => {
    const mlMetrics = require('../../src/modules/ml/ml.metrics');
    const { MLRuntimeState, MLAuditLog } = require('../../src/modules/ml/mlAudit.model');
    mlMetrics.reset();

    // Register an admin user for metrics + rollback endpoints
    const adminRes = await request(app).post('/api/v1/auth/signup').send({
      name: 'AI Admin',
      email: 'ai-admin@relooka.test',
      phone: '+919333333333',
      password: 'Password@123',
      role: 'admin'
    });
    const adminToken = adminRes.body.data.tokens.accessToken;

    process.env.GEMINI_API_KEY = 'test-key-hardening';
    process.env.AI_LAUNCH_MODE = 'pilot';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    process.env.AI_PILOT_DAILY_LIMIT = '1';
    process.env.AI_PILOT_ALLOWLIST_USER_IDS = 'allowed-user-1';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    // 1. Non-allowlisted user is held (VERIFICATION_PASSED_NOT_PUBLISHED)
    const blockedUser = await mlClient.inspectImageBuffer(cleanGarmentImage(), { userId: 'other-user-99' });
    expect(blockedUser.decision).toBe('VERIFICATION_PASSED_NOT_PUBLISHED');
    expect(blockedUser.decisionBasis).toContain('pilot_user_not_allowlisted');

    // 2. Allowlisted user succeeds (counts as 1/1 daily auto-publication)
    const allowed1 = await mlClient.inspectImageBuffer(cleanGarmentImage(), { userId: 'allowed-user-1' });
    expect(allowed1.decision).toBe('APPROVED');

    // 3. Second auto-publication on same UTC day hits daily limit
    const overLimit = await mlClient.inspectImageBuffer(cleanGarmentImage(), { userId: 'allowed-user-1' });
    expect(overLimit.decision).toBe('VERIFICATION_PASSED_NOT_PUBLISHED');
    expect(overLimit.decisionBasis).toContain('pilot_daily_limit_reached');

    // 4. Admin emergency rollback activates & suspends all auto-publication
    const rbOn = await request(app)
      .post('/api/v1/listings/ai/emergency-rollback')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ suspended: true, reason: 'Smoke test rollback' });
    expect(rbOn.status).toBe(200);
    expect(rbOn.body.data.emergencySuspended).toBe(true);

    process.env.AI_PILOT_DAILY_LIMIT = '10';
    const suspended = await mlClient.inspectImageBuffer(cleanGarmentImage(), { userId: 'allowed-user-1' });
    expect(suspended.decision).toBe('VERIFICATION_PASSED_NOT_PUBLISHED');
    expect(suspended.decisionBasis).toContain('emergency_rollback_active');

    // 5. Clear rollback and test auto-suspension on API failure spike
    await mlMetrics.setEmergencyRollback({ suspended: false });
    mlMetrics.reset();
    process.env.AI_AUTO_SUSPEND_MIN_SAMPLES = '3';
    process.env.AI_AUTO_SUSPEND_FAILURE_RATE = '0.5';
    fetchSpy.mockResolvedValue({ ok: false, status: 503 });
    await mlClient.inspectImageBuffer(cleanGarmentImage(), { userId: 'allowed-user-1' });
    await mlClient.inspectImageBuffer(cleanGarmentImage(), { userId: 'allowed-user-1' });
    await mlClient.inspectImageBuffer(cleanGarmentImage(), { userId: 'allowed-user-1' });

    const stateAfter = await MLRuntimeState.findById('global').lean();
    expect(stateAfter.emergencySuspended).toBe(true);
    expect(stateAfter.suspendedReason).toMatch(/Auto-suspended/i);

    // 6. Persistent metrics & audit logs are accessible strictly to admin
    expect(await MLAuditLog.countDocuments({})).toBeGreaterThanOrEqual(4);
    const metricsRes = await request(app)
      .get('/api/v1/listings/ai/metrics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.body.data.persistent.totalVerifications).toBeGreaterThanOrEqual(4);
    expect(metricsRes.body.data.persistent.emergencySuspended).toBe(true);
    expect(metricsRes.body.data.disclaimer).toMatch(/NOT independently validated/i);

    // Cleanup env
    delete process.env.AI_LAUNCH_MODE;
    delete process.env.AI_PILOT_DAILY_LIMIT;
    delete process.env.AI_PILOT_ALLOWLIST_USER_IDS;
    delete process.env.AI_AUTO_SUSPEND_MIN_SAMPLES;
    delete process.env.AI_AUTO_SUSPEND_FAILURE_RATE;
  });

  it('enforces AI_PILOT_DAILY_LIMIT atomically under concurrent submissions and fails closed on audit write failure', async () => {
    const mlMetrics = require('../../src/modules/ml/ml.metrics');
    const { MLAuditLog, MLRuntimeState } = require('../../src/modules/ml/mlAudit.model');
    mlMetrics.reset();
    await mlMetrics.setEmergencyRollback({ suspended: false });

    process.env.GEMINI_API_KEY = 'test-key-concurrency';
    process.env.AI_LAUNCH_MODE = 'pilot';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    process.env.AI_PILOT_DAILY_LIMIT = '2';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    const img = cleanGarmentImage();
    // Fire 6 concurrent verification calls when daily limit is strictly 2
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        mlClient.inspectImageBuffer(img, { userId: `concurrent-user-${i}` })
      )
    );

    const approved = results.filter((r) => r.decision === 'APPROVED');
    const held = results.filter((r) => r.decision === 'VERIFICATION_PASSED_NOT_PUBLISHED');
    expect(approved.length).toBe(2);
    expect(held.length).toBe(4);

    const state = await MLRuntimeState.findById('global').lean();
    expect(state.dailyAutoPublishedCount).toBe(2);

    // Audit write failure must FAIL CLOSED and release reserved pilot slot
    process.env.AI_PILOT_DAILY_LIMIT = '10';
    const auditSpy = jest.spyOn(MLAuditLog, 'create').mockRejectedValueOnce(new Error('DB write error'));
    const failedAudit = await mlClient.inspectImageBuffer(img, { userId: 'audit-fail-user' });
    auditSpy.mockRestore();

    expect(failedAudit.decision).toBe('VERIFICATION_PASSED_NOT_PUBLISHED');
    expect(failedAudit.autoPublishAllowed).toBe(false);
    expect(failedAudit.decisionBasis).toContain('audit_persistence_failed_fail_closed');

    // Verify userRefHash is HMAC-pseudonymized (does not contain raw userId)
    const sampleAudit = await MLAuditLog.findOne({ decision: 'APPROVED' }).lean();
    expect(sampleAudit.userRefHash).toBeTruthy();
    expect(sampleAudit.userRefHash).not.toContain('concurrent-user');

    delete process.env.AI_LAUNCH_MODE;
    delete process.env.AI_PILOT_DAILY_LIMIT;
  });

  it('prevents listing publication if emergency rollback activates after slot reservation and before save', async () => {
    const mlMetrics = require('../../src/modules/ml/ml.metrics');
    mlMetrics.reset();
    await mlMetrics.setEmergencyRollback({ suspended: false });

    process.env.GEMINI_API_KEY = 'test-key-race';
    process.env.AI_LAUNCH_MODE = 'pilot';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    process.env.AI_PILOT_DAILY_LIMIT = '5';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    const up = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', cleanGarmentImage(), { filename: 'race.jpg', contentType: 'image/jpeg' });

    // Simulate rollback turning active right after slot reservation, before listing.save()
    const orig = mlMetrics.isEmergencyRollbackActive.bind(mlMetrics);
    const spy = jest.spyOn(mlMetrics, 'isEmergencyRollbackActive').mockImplementationOnce(async () => {
      await mlMetrics.setEmergencyRollback({ suspended: true, reason: 'In-flight race test' });
      return orig();
    });

    const res = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'Rollback Race Listing',
        category: 'Kurta Set',
        size: 'M',
        dailyRent: 599,
        photos: up.body.data.photos
      });
    spy.mockRestore();

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('verified_unpublished');
    expect(res.body.data.aiVerification.decisionBasis).toContain('emergency_rollback_active_pre_save');

    const pub = await request(app).get('/api/v1/listings?status=all');
    expect(pub.body.data.some((l) => l._id === res.body.data._id)).toBe(false);

    await mlMetrics.setEmergencyRollback({ suspended: false });
    delete process.env.AI_LAUNCH_MODE;
    delete process.env.AI_PILOT_DAILY_LIMIT;
  });

  it('reverts listing to verified_unpublished if rollback activates AFTER pre-save check and BEFORE save/promote', async () => {
    const mlMetrics = require('../../src/modules/ml/ml.metrics');
    mlMetrics.reset();
    await mlMetrics.setEmergencyRollback({ suspended: false });

    process.env.GEMINI_API_KEY = 'test-key-toctou';
    process.env.AI_LAUNCH_MODE = 'pilot';
    process.env.AI_AUTO_PUBLISH_ENABLED = 'true';
    process.env.AI_PILOT_DAILY_LIMIT = '5';
    fetchSpy = mockGeminiJson(CLEAN_VISION_RESPONSE);

    const up = await request(app)
      .post('/api/v1/listings/upload')
      .set('Authorization', `Bearer ${lenderToken}`)
      .attach('photos', cleanGarmentImage(), { filename: 'toctou.jpg', contentType: 'image/jpeg' });

    // First pre-save check returns false (passes!), second (post-promote fence) activates rollback & returns true!
    let calls = 0;
    const orig = mlMetrics.isEmergencyRollbackActive.bind(mlMetrics);
    const spy = jest.spyOn(mlMetrics, 'isEmergencyRollbackActive').mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return false; // pre-save check passed
      if (calls === 2) return false; // Phase 1 passed (TOCTOU window!)
      await mlMetrics.setEmergencyRollback({ suspended: true, reason: 'TOCTOU race injected' });
      return orig(); // Phase 3 catches & reverts!
    });

    const res = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${lenderToken}`)
      .send({
        title: 'TOCTOU Race Listing',
        category: 'Kurta Set',
        size: 'M',
        dailyRent: 599,
        photos: up.body.data.photos
      });
    spy.mockRestore();

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('verified_unpublished');
    expect(res.body.data.aiVerification.decisionBasis).toContain('emergency_rollback_active_post_fence_revert');

    const pub = await request(app).get('/api/v1/listings?status=all');
    expect(pub.body.data.some((l) => l._id === res.body.data._id)).toBe(false);

    await mlMetrics.setEmergencyRollback({ suspended: false });
    delete process.env.AI_LAUNCH_MODE;
    delete process.env.AI_PILOT_DAILY_LIMIT;
  });
});
