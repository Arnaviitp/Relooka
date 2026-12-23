const mongoose = require('mongoose');

const listingSchema = new mongoose.Schema(
  {
    lenderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000
    },
    category: {
      type: String,
      enum: [
        'clothes',
        'pants',
        'shirts',
        'suits',
        'watches',
        'Saree',
        'Lehenga',
        'Anarkali',
        'Kurta Set',
        'Sherwani',
        'Dress',
        'Co-ord'
      ],
      required: true,
      index: true
    },
    gender: {
      type: String,
      enum: ['Women', 'Men', 'Unisex'],
      default: 'Women',
      index: true
    },
    occasionTags: {
      type: [String],
      enum: ['prom_night', 'date_night', 'wedding', 'casual', 'festive'],
      default: ['casual'],
      index: true
    },
    brand: {
      type: String,
      trim: true,
      default: 'Designer / Artisanal'
    },
    fabric: {
      type: String,
      trim: true,
      default: 'Silk Blend'
    },
    setIncludes: {
      type: String,
      trim: true,
      default: 'Complete Outfit'
    },
    size: {
      type: String,
      required: true,
      trim: true
    },
    sizes: {
      type: [String],
      default: ['S', 'M', 'L', 'XL']
    },
    color: {
      type: String,
      trim: true,
      default: 'Multi'
    },
    colorHex: {
      type: String,
      trim: true,
      default: '#7A1424'
    },
    condition: {
      type: String,
      enum: ['brand_new', 'like_new', 'gently_used', 'well_loved', 'Like New', 'Gently Used', 'Well Loved'],
      default: 'like_new'
    },
    retailPrice: {
      type: Number,
      required: true,
      min: 0
    },
    dailyRent: {
      type: Number,
      required: true,
      min: 1
    },
    deposit: {
      type: Number,
      min: 0,
      default: null
    },
    mlInspection: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    aiVerification: {
      decision: {
        type: String,
        enum: ['APPROVED', 'VERIFICATION_PASSED_NOT_PUBLISHED', 'REJECTED', 'NEEDS_REUPLOAD', 'NOT_RUN'],
        default: 'NOT_RUN',
        index: true
      },
      modelVersion: { type: String, default: null },
      scores: {
        imageQualityScore: { type: Number, default: null },
        clothingVisibilityScore: { type: Number, default: null },
        physicalConditionScore: { type: Number, default: null },
        defectSeverityScore: { type: Number, default: null },
        overallScore: { type: Number, default: null }
      },
      confidence: {
        defectConfidence: { type: Number, default: null },
        modelConfidence: { type: Number, default: null },
        uncertaintyLevel: { type: String, enum: ['low', 'medium', 'high', null], default: null }
      },
      reason: { type: String, default: null },
      recommendations: { type: [String], default: [] },
      decisionBasis: { type: [String], default: [] },
      imageCount: { type: Number, default: 0 },
      verifiedAt: { type: Date, default: null }
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined
    },
    // Media constraints: up to 6 photos + 1 short video
    photos: {
      type: [String],
      validate: [
        function (val) {
          return val.length <= 6;
        },
        'A listing can have at most 6 photos'
      ],
      default: []
    },
    video: {
      type: String,
      default: null
    },
    // Status machine for listing:
    // Automated AI verification decides:
    //   active               -> APPROVED & auto-publish enabled
    //   verified_unpublished -> VERIFICATION_PASSED_NOT_PUBLISHED (auto-publish disabled)
    //   rejected             -> REJECTED (non-clothing or disqualifying defect)
    //   needs_reupload       -> NEEDS_REUPLOAD (insufficient image evidence or AI outage)
    status: {
      type: String,
      enum: ['draft', 'pending_verification', 'active', 'verified_unpublished', 'rented', 'inactive', 'rejected', 'needs_reupload'],
      default: 'needs_reupload',
      index: true
    },
    isVerified: {
      type: Boolean,
      default: false
    },
    verifiedAt: {
      type: Date,
      default: null
    },
    // Initial onboarding QC checks
    qc1: {
      passed: { type: Boolean, default: false },
      checkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      checkedAt: { type: Date },
      notes: { type: String }
    },
    qc2: {
      passed: { type: Boolean, default: false },
      checkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      checkedAt: { type: Date },
      notes: { type: String }
    },
    pickupAddress: {
      street: { type: String, required: true },
      city: { type: String, required: true },
      pincode: { type: String, required: true }
    },
    assignedHubId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hub',
      default: null
    }
  },
  {
    timestamps: true
  }
);

listingSchema.index({ category: 1, occasionTags: 1, status: 1 });
listingSchema.index({ dailyRent: 1 });
listingSchema.index(
  { lenderId: 1, idempotencyKey: 1 },
  { unique: true, sparse: true }
);

const Listing = mongoose.model('Listing', listingSchema);

module.exports = Listing;

