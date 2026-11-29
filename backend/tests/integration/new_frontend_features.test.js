const request = require('supertest');
const app = require('../../src/app');
const { setupTestDB, clearTestDB, closeTestDB } = require('../setup/db');
const Hub = require('../../src/modules/hubs/hub.model');
const Listing = require('../../src/modules/listings/listing.model');

describe('New Frontend Integration: OTP Login, Ethnic Listings, Payment Methods, AI Chat & Virtual Try-On', () => {
  beforeAll(async () => {
    await setupTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
  });

  test('OTP login flow works via mobile and email and returns user pincode, gender & reLookaId', async () => {
    const signupRes = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        name: 'Priya Nair',
        email: 'priya@relooka.in',
        phone: '+919812345678',
        password: 'Password123!',
        pincode: '400050',
        gender: 'Female'
      });

    expect(signupRes.status).toBe(201);
    expect(signupRes.body.data.user.pincode).toBe('400050');
    expect(signupRes.body.data.user.gender).toBe('Female');
    expect(signupRes.body.data.user.reLookaId).toMatch(/^RLK-/);

    // Request OTP using 10-digit mobile without +91 prefix
    const otpReqRes = await request(app)
      .post('/api/v1/auth/login-otp/request')
      .send({ emailOrPhone: '9812345678' });

    expect(otpReqRes.status).toBe(200);
    expect(otpReqRes.body.data.channel).toBe('phone');
    const devOtp = otpReqRes.body.data.devOtp;
    expect(devOtp).toHaveLength(6);

    // Verify OTP
    const otpVerifyRes = await request(app)
      .post('/api/v1/auth/login-otp/verify')
      .send({ emailOrPhone: '9812345678', otp: devOtp });

    expect(otpVerifyRes.status).toBe(200);
    expect(otpVerifyRes.body.data.tokens.accessToken).toBeDefined();
    expect(otpVerifyRes.body.data.user.phoneVerified).toBe(true);
  });

  test('User can save and remove payment methods (UPI / masked card)', async () => {
    const signupRes = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        name: 'Kavya Rao',
        email: 'kavya@relooka.in',
        phone: '+919800011122',
        password: 'Password123!'
      });

    const token = signupRes.body.data.tokens.accessToken;

    const addRes = await request(app)
      .post('/api/v1/users/me/payment-methods')
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'upi', label: 'kavya@okaxis' });

    expect(addRes.status).toBe(201);
    expect(addRes.body.data.label).toBe('kavya@okaxis');

    const listRes = await request(app)
      .get('/api/v1/users/me/payment-methods')
      .set('Authorization', `Bearer ${token}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);

    const delRes = await request(app)
      .delete(`/api/v1/users/me/payment-methods/${addRes.body.data.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(200);
    expect(delRes.body.data).toHaveLength(0);
  });

  test('Lender can create ethnic wear listing (Saree) and AI chat / Virtual Try-On respond using live catalog', async () => {
    await Hub.create({
      name: 'Relooka Hub Bandra',
      code: 'BOM-01',
      partnerLaundryName: 'CleanWaves',
      address: 'Linking Road',
      city: 'Mumbai',
      pincode: '400050',
      contactPhone: '+919820011223'
    });

    const signupRes = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        name: 'Meera Joshi',
        email: 'meera.j@relooka.in',
        phone: '+919765432100',
        password: 'Password123!',
        pincode: '400050'
      });

    const token = signupRes.body.data.tokens.accessToken;
    const userId = signupRes.body.data.user.id;

    const createRes = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Royal Crimson Silk Saree',
        description: 'Handwoven Kanjeevaram silk saree with gold zari border.',
        category: 'Saree',
        gender: 'Women',
        fabric: 'Pure Silk',
        setIncludes: 'Saree, Blouse piece',
        size: 'Free',
        sizes: ['Free'],
        condition: 'Like New',
        dailyRent: 599,
        deposit: 1500
      });

    expect(createRes.status).toBe(201);
    const listingId = createRes.body.data._id;

    // Activate listing so AI Chat recommends it
    await Listing.findByIdAndUpdate(listingId, { status: 'active', isVerified: true });

    // AI Chat recommendation
    const chatRes = await request(app)
      .post('/api/v1/ai/chat')
      .send({ message: 'Help me find a silk saree for a wedding' });

    expect(chatRes.status).toBe(200);
    expect(chatRes.body.data.reply).toBeTruthy();
    expect(chatRes.body.data.recommendedListings.length).toBeGreaterThanOrEqual(1);
    expect(chatRes.body.data.recommendedListings[0].title).toBe('Royal Crimson Silk Saree');

    // Virtual Try-On
    const vtonRes = await request(app)
      .post('/api/v1/ai/virtual-try-on')
      .send({
        personImageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAUSURBVBhXY/jPwPA/AxgwMhABBgAPcAL/W6k2jAAAAABJRU5ErkJggg==',
        listingId,
        userSize: 'Free'
      });

    expect(vtonRes.status).toBe(200);
    expect(vtonRes.body.data.status).toBe('COMPLETED');
    expect(vtonRes.body.data.fitScore).toBeGreaterThanOrEqual(85);
    expect(vtonRes.body.data.garment.name).toBe('Royal Crimson Silk Saree');

    // Delete listing by owner
    const delRes = await request(app)
      .delete(`/api/v1/listings/${listingId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(delRes.status).toBe(200);
    expect(delRes.body.data.status).toBe('inactive');
  });
});
