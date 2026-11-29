const User = require('../../modules/users/user.model');
const Hub = require('../../modules/hubs/hub.model');
const Listing = require('../../modules/listings/listing.model');

async function seedDatabase() {
  // Always ensure demo account Ananya Sharma exists for instant evaluation
  const existingDemo = await User.findOne({ email: 'ananya@relooka.in' });
  if (!existingDemo) {
    const demoAnanya = new User({
      name: 'Ananya Sharma',
      email: 'ananya@relooka.in',
      phone: '+919876543210',
      pincode: '400050',
      gender: 'Female',
      reLookaId: 'RLK-9A8B7C',
      password: 'Password123!',
      role: 'user',
      capabilities: ['renter', 'lender'],
      emailVerified: true,
      phoneVerified: true,
      tier: 'Gold',
      tierScore: 140,
      loopWearScore: 4.7,
      feedbackScoreAverage: 4.9,
      feedbackCount: 9
    });
    demoAnanya.setAgentVerificationResult({
      idType: 'aadhaar',
      maskedRef: 'XXXX9876',
      nameAsPrinted: 'Ananya Sharma',
      verificationId: 'v_demo_ananya_01',
      verdict: 'VERIFIED',
      checksSummary: {
        document_readability: 'PASSED',
        face_quality: 'PASSED',
        liveness: 'PASSED',
        face_match: 'PASSED'
      }
    });
    await demoAnanya.save();
  }

  const existingUsers = await User.countDocuments();
  if (existingUsers > 1) {
    return; // Already seeded
  }

  console.log('[Seeder] Seeding initial zero-budget LoopWear dataset...');

  // 1. Seed Partner Laundry Hubs
  const hubMumbai = await Hub.create({
    name: 'LoopWear Hub Bandra',
    code: 'BOM-01',
    partnerLaundryName: 'CleanWaves Eco Drycleaners',
    address: 'Shop 12, Linking Road, Bandra West',
    city: 'Mumbai',
    pincode: '400050',
    contactPhone: '+919820011223'
  });

  const hubDelhi = await Hub.create({
    name: 'LoopWear Hub South Extension',
    code: 'DEL-01',
    partnerLaundryName: 'Capital Garment Sanitizers',
    address: 'E-42, South Extension Part 2',
    city: 'New Delhi',
    pincode: '110049',
    contactPhone: '+919811122334'
  });

  // 2. Seed Users across all 5 account types
  const admin = new User({
    name: 'LoopWear Super Admin',
    email: 'admin1@loopwear.in',
    phone: '+919000000001',
    password: 'AdminPassword123!',
    role: 'admin',
    capabilities: ['renter', 'lender'],
    emailVerified: true,
    phoneVerified: true,
    tier: 'Diamond',
    tierScore: 450,
    loopWearScore: 5.0
  });
  await admin.save();

  const lender = new User({
    name: 'Anita Lakhotia',
    email: 'anita@example.com',
    phone: '+919876543201',
    password: 'Password123!',
    role: 'user',
    capabilities: ['lender', 'renter'],
    emailVerified: true,
    phoneVerified: true,
    tier: 'Platinum',
    tierScore: 240,
    loopWearScore: 4.8,
    feedbackScoreAverage: 4.9,
    feedbackCount: 12
  });
  lender.setIdVerificationDetails({
    idType: 'aadhaar',
    rawIdNumber: '998877665544',
    nameAsPrinted: 'Anita Lakhotia',
    consentGiven: true
  });
  lender.idVerification.status = 'verified';
  lender.idVerification.verifiedAt = new Date();
  await lender.save();

  const renter = new User({
    name: 'Rohan Verma',
    email: 'rohan@rent.in',
    phone: '+919999000001',
    password: 'Password123!',
    role: 'user',
    capabilities: ['renter'],
    emailVerified: true,
    phoneVerified: true,
    tier: 'Gold',
    tierScore: 85,
    loopWearScore: 4.2,
    feedbackScoreAverage: 4.8,
    feedbackCount: 6
  });
  renter.setIdVerificationDetails({
    idType: 'voter_card',
    rawIdNumber: 'ABC1239876',
    nameAsPrinted: 'Rohan Verma',
    consentGiven: true
  });
  renter.idVerification.status = 'verified';
  await renter.save();

  const hubStaff = new User({
    name: 'Ramesh Hub Manager',
    email: 'ramesh@hub.in',
    phone: '+919876543203',
    password: 'StaffPassword123!',
    role: 'hub_staff',
    assignedHubId: hubMumbai._id,
    emailVerified: true,
    phoneVerified: true
  });
  await hubStaff.save();

  const deliveryAgent = new User({
    name: 'Vikram Singh',
    email: 'vikram@delivery.in',
    phone: '+919999000005',
    password: 'Password123!',
    role: 'delivery_agent',
    emailVerified: true,
    phoneVerified: true
  });
  await deliveryAgent.save();

  // 3. Seed Verified Active Listings (ReLooka Ethnic & Contemporary Catalog)
  const sampleListings = [
    {
      title: 'Embroidered Anarkali Set',
      description: 'A traditional Anarkali set with detailed embroidery, perfect for weddings and festive occasions. The set includes a flared kurta, matching bottom and a dupatta.',
      category: 'Anarkali',
      gender: 'Women',
      occasionTags: ['wedding', 'festive'],
      brand: 'ReLooka Artisanal',
      fabric: 'Georgette',
      setIncludes: 'Kurta, Bottom, Dupatta',
      size: 'M',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Deep Maroon',
      colorHex: '#7A1424',
      condition: 'Like New',
      retailPrice: 12000,
      dailyRent: 600,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date(), notes: 'Pickup inspection cleared' },
      qc2: { passed: true, checkedAt: new Date(), notes: 'Intake and sanitize check cleared' },
      pickupAddress: { street: '14 Pali Hill', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Maroon Silk Saree',
      description: 'A traditional Banarasi-inspired silk saree with intricate zari border, ideal for weddings and festive celebrations.',
      category: 'Saree',
      gender: 'Women',
      occasionTags: ['wedding', 'festive'],
      brand: 'Kanjeevaram Looms',
      fabric: 'Silk',
      setIncludes: 'Saree, Blouse piece',
      size: 'Free',
      sizes: ['Free'],
      color: 'Crimson Maroon',
      colorHex: '#9B1B30',
      condition: 'Like New',
      retailPrice: 15000,
      dailyRent: 499,
      deposit: 1500,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '22 Turner Road', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Festive Lehenga',
      description: 'Radiant golden-ochre festive lehenga with mirror work and net dupatta for sangeet and wedding receptions.',
      category: 'Lehenga',
      gender: 'Women',
      occasionTags: ['wedding', 'festive'],
      brand: 'Zardozi Studio',
      fabric: 'Net & Silk',
      setIncludes: 'Lehenga, Blouse, Dupatta',
      size: 'M',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Saffron Gold',
      colorHex: '#F2A900',
      condition: 'Gently Used',
      retailPrice: 22000,
      dailyRent: 799,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '45 Bandra West', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Classic Beige Kurta',
      description: 'Tailored cotton-silk straight kurta paired with matching pyjama, effortless for daytime pujas and family gatherings.',
      category: 'Kurta Set',
      gender: 'Men',
      occasionTags: ['festive', 'casual'],
      brand: 'Manyavar Heritage',
      fabric: 'Cotton Silk',
      setIncludes: 'Kurta, Pyjama',
      size: 'L',
      sizes: ['M', 'L', 'XL'],
      color: 'Sand Beige',
      colorHex: '#C9B79C',
      condition: 'Like New',
      retailPrice: 8500,
      dailyRent: 699,
      deposit: 1000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '14 Pali Hill', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Embroidered Anarkali',
      description: 'Ivory georgette floor-length anarkali with delicate threadwork and chiffon dupatta.',
      category: 'Anarkali',
      gender: 'Women',
      occasionTags: ['wedding', 'date_night'],
      brand: 'ReLooka Curated',
      fabric: 'Georgette',
      setIncludes: 'Kurta, Bottom, Dupatta',
      size: 'M',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Warm Cream',
      colorHex: '#E9DCC8',
      condition: 'Well Loved',
      retailPrice: 11000,
      dailyRent: 650,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '14 Pali Hill', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Embroidered Saree',
      description: 'Lightweight organza saree with floral resham embroidery, great for daytime weddings and mehendi.',
      category: 'Saree',
      gender: 'Women',
      occasionTags: ['wedding', 'festive'],
      brand: 'Ekaya Banaras',
      fabric: 'Organza',
      setIncludes: 'Saree, Blouse piece',
      size: 'Free',
      sizes: ['Free'],
      color: 'Marigold Gold',
      colorHex: '#D9A441',
      condition: 'Like New',
      retailPrice: 14000,
      dailyRent: 520,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '18 Carter Road', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Sequin Lehenga Set',
      description: 'Champagne net lehenga embellished with tonal sequins, matching blouse and sheer dupatta.',
      category: 'Lehenga',
      gender: 'Women',
      occasionTags: ['wedding', 'prom_night'],
      brand: 'Seema Gujral Edit',
      fabric: 'Net',
      setIncludes: 'Lehenga, Blouse, Dupatta',
      size: 'S',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Champagne Ivory',
      colorHex: '#E8D5B5',
      condition: 'Gently Used',
      retailPrice: 18500,
      dailyRent: 720,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '14 Pali Hill', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Silk Gown',
      description: 'Plum draped silk evening gown with matching stole for cocktail nights and receptions.',
      category: 'Dress',
      gender: 'Women',
      occasionTags: ['date_night', 'prom_night'],
      brand: 'Tarun Tahiliani Edit',
      fabric: 'Silk',
      setIncludes: 'Gown, Dupatta',
      size: 'M',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Royal Plum',
      colorHex: '#6B2A55',
      condition: 'Like New',
      retailPrice: 16000,
      dailyRent: 600,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '22 Turner Road', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Anarkali Set',
      description: 'Coral chinon anarkali suit with flared hem and embroidered neckline.',
      category: 'Anarkali',
      gender: 'Women',
      occasionTags: ['festive', 'casual'],
      brand: 'Anita Dongre Grassroot',
      fabric: 'Chinon',
      setIncludes: 'Kurta, Bottom, Dupatta',
      size: 'M',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Coral Rose',
      colorHex: '#D9726B',
      condition: 'Gently Used',
      retailPrice: 11500,
      dailyRent: 560,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '14 Pali Hill', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Ivory Sherwani',
      description: 'Regal ivory brocade sherwani with structured collar, churidar and matching stole for weddings.',
      category: 'Sherwani',
      gender: 'Men',
      occasionTags: ['wedding', 'festive'],
      brand: 'Raymond Ethnix',
      fabric: 'Brocade',
      setIncludes: 'Sherwani, Churidar, Stole',
      size: 'L',
      sizes: ['M', 'L', 'XL'],
      color: 'Ivory',
      colorHex: '#EDE3D0',
      condition: 'Like New',
      retailPrice: 28000,
      dailyRent: 900,
      deposit: 2000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '14 Pali Hill', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Pastel Co-ord Set',
      description: 'Breathable sage linen co-ord set for brunches, casual outings and resort evenings.',
      category: 'Co-ord',
      gender: 'Women',
      occasionTags: ['casual', 'date_night'],
      brand: 'Fabindia Studio',
      fabric: 'Linen',
      setIncludes: 'Top, Trousers',
      size: 'S',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Sage Pastel',
      colorHex: '#BFD3C1',
      condition: 'Well Loved',
      retailPrice: 6500,
      dailyRent: 399,
      deposit: 1000,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '45 Bandra West', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    },
    {
      title: 'Floral Cotton Kurta',
      description: 'Soft block-printed cotton kurta and palazzo set for everyday comfort and daytime celebrations.',
      category: 'Kurta Set',
      gender: 'Women',
      occasionTags: ['casual', 'festive'],
      brand: 'Good Earth',
      fabric: 'Cotton',
      setIncludes: 'Kurta, Palazzo',
      size: 'M',
      sizes: ['S', 'M', 'L', 'XL'],
      color: 'Warm Sand',
      colorHex: '#E6C9A8',
      condition: 'Like New',
      retailPrice: 5500,
      dailyRent: 349,
      deposit: 800,
      photos: [],
      status: 'active',
      isVerified: true,
      verifiedAt: new Date(),
      qc1: { passed: true, checkedAt: new Date() },
      qc2: { passed: true, checkedAt: new Date() },
      pickupAddress: { street: '14 Pali Hill', city: 'Mumbai', pincode: '400050' },
      assignedHubId: hubMumbai._id
    }
  ];

  for (const item of sampleListings) {
    await Listing.create({
      ...item,
      lenderId: lender._id
    });
  }

  console.log('[Seeder] Database successfully seeded with 5 users, 2 hubs, and 5 active listings!');
}

module.exports = { seedDatabase };

