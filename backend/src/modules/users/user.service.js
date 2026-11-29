const User = require('./user.model');
const AppError = require('../../core/utils/AppError');
const tierConfig = require('../../core/config/tiers.config');
const { idVerificationAdapter } = require('../../core/adapters/idVerification.adapter');

class UserService {
  async getUserById(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return user;
  }

  async updateProfile(userId, { name, fcmToken, pincode, gender }) {
    const updates = {};
    if (name) updates.name = name.trim();
    if (fcmToken !== undefined) updates.fcmToken = fcmToken;
    if (pincode !== undefined) updates.pincode = String(pincode).trim();
    if (gender !== undefined) updates.gender = String(gender).trim();

    const user = await User.findByIdAndUpdate(userId, { $set: updates }, { new: true, runValidators: true });
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return user;
  }

  async getPaymentMethods(userId) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    return user.savedPaymentMethods || [];
  }

  async addPaymentMethod(userId, { type, label }) {
    if (!['upi', 'card'].includes(type)) {
      throw new AppError('Payment method type must be "upi" or "card"', 400, 'INVALID_PAYMENT_TYPE');
    }
    const cleanLabel = String(label || '').trim();
    if (!cleanLabel) {
      throw new AppError('Payment method label is required', 400, 'INVALID_PAYMENT_LABEL');
    }

    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    const method = {
      id: `pm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      type,
      label: cleanLabel
    };
    user.savedPaymentMethods = [...(user.savedPaymentMethods || []), method];
    await user.save();
    return method;
  }

  async removePaymentMethod(userId, methodId) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    user.savedPaymentMethods = (user.savedPaymentMethods || []).filter(m => m.id !== methodId);
    await user.save();
    return user.savedPaymentMethods;
  }

  async updateCapabilities(userId, capabilities) {
    if (!Array.isArray(capabilities) || capabilities.length === 0) {
      throw new AppError('Capabilities must be a non-empty array with "renter" and/or "lender"', 400, 'INVALID_CAPABILITIES');
    }

    const validCaps = ['renter', 'lender'];
    const invalid = capabilities.some(c => !validCaps.includes(c));
    if (invalid) {
      throw new AppError('Capabilities can only include "renter" or "lender"', 400, 'INVALID_CAPABILITIES');
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { $set: { capabilities: Array.from(new Set(capabilities)) } },
      { new: true }
    );
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return user;
  }

  async submitIdVerification(userId, { idType, idNumber, nameAsPrinted, consentGiven }) {
    if (!consentGiven) {
      throw new AppError(
        'Consent for Indian government ID verification is mandatory according to regulatory compliance.',
        400,
        'CONSENT_REQUIRED'
      );
    }

    if (!['aadhaar', 'voter_card', 'ration_card'].includes(idType)) {
      throw new AppError('Invalid ID type. Allowed: aadhaar, voter_card, ration_card', 400, 'INVALID_ID_TYPE');
    }

    if (!idNumber || String(idNumber).trim().length < 4) {
      throw new AppError('ID reference must have at least 4 characters to extract masked reference', 400, 'INVALID_ID_NUMBER');
    }

    if (!nameAsPrinted || String(nameAsPrinted).trim().length === 0) {
      throw new AppError('Name as printed on ID is required', 400, 'MISSING_NAME_ON_ID');
    }

    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    user.setIdVerificationDetails({
      idType,
      rawIdNumber: idNumber,
      nameAsPrinted,
      consentGiven
    });

    await user.save();
    return user;
  }

  async getPendingIdReviews({ page = 1, limit = 20 } = {}) {
    const skip = (Math.max(1, page) - 1) * Math.min(100, Math.max(1, limit));
    const filter = { 'idVerification.status': 'pending_review' };

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('name email phone role idVerification createdAt')
        .sort({ 'idVerification.submittedAt': 1 })
        .skip(skip)
        .limit(Math.min(100, Math.max(1, limit)))
    ]);

    return {
      reviews: users.map(u => ({
        userId: u._id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        idType: u.idVerification.idType,
        maskedRef: u.idVerification.maskedRef,
        nameAsPrinted: u.idVerification.nameAsPrinted,
        status: u.idVerification.status,
        submittedAt: u.idVerification.submittedAt,
        agentVerificationId: u.idVerification.agentVerificationId,
        agentVerdict: u.idVerification.agentVerdict,
        checksSummary: u.idVerification.checksSummary,
        reasonCode: u.idVerification.reasonCode,
        provider: u.idVerification.provider || 'face_auth_agent'
      })),
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  async reviewIdSubmission(userId, adminId, { decision, rejectionReason }) {
    if (!['approved', 'rejected'].includes(decision)) {
      throw new AppError('Decision must be "approved" or "rejected"', 400, 'INVALID_DECISION');
    }

    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    if (user.idVerification.status !== 'pending_review') {
      throw new AppError(`Cannot review submission with current status: ${user.idVerification.status}`, 400, 'INVALID_STATE');
    }

    user.idVerification.status = decision === 'approved' ? 'verified' : 'rejected';
    user.idVerification.reviewedBy = adminId;
    user.idVerification.verifiedAt = decision === 'approved' ? new Date() : null;
    user.idVerification.rejectionReason = decision === 'rejected' ? (rejectionReason || 'Details could not be verified') : null;

    await user.save();
    return user;
  }

  async setLoopWearScore(userId, score, adminId) {
    const numScore = Number(score);
    if (isNaN(numScore) || numScore < 1.0 || numScore > 5.0) {
      throw new AppError('LoopWear score must be a number between 1.0 and 5.0', 400, 'INVALID_SCORE');
    }

    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    user.loopWearScore = Math.round(numScore * 100) / 100;
    await user.save();
    return user;
  }

  async getTierInfo(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    const benefits = tierConfig.tierBenefits[user.tier] || tierConfig.tierBenefits.Silver;
    return {
      tier: user.tier,
      tierScore: user.tierScore,
      loopWearScore: user.loopWearScore,
      feedbackScoreAverage: user.feedbackScoreAverage,
      feedbackCount: user.feedbackCount,
      benefits,
      history: user.tierHistory
    };
  }

  async getCartView(userId) {
    const Listing = require('../listings/listing.model');
    const { Order } = require('../orders/order.model');

    const [activeListings, itemsIAmRenting] = await Promise.all([
      Listing.find({
        lenderId: userId,
        status: { $in: ['active', 'rented', 'pending_qc', 'draft'] }
      }).populate('assignedHubId', 'name city partnerLaundryName'),
      Order.find({
        renterId: userId,
        status: { $nin: ['CLOSED', 'CANCELLED'] }
      })
        .populate('listingId', 'title brand dailyRent photos category size color retailPrice')
        .populate('hubId', 'name city partnerLaundryName')
        .sort({ createdAt: -1 })
    ]);

    return {
      activeListings,
      itemsIAmRenting,
      summary: {
        activeListingsCount: activeListings.length,
        itemsRentedOutCount: activeListings.filter(l => l.status === 'rented').length,
        itemsRentingCount: itemsIAmRenting.length,
        totalDepositHeld: itemsIAmRenting.reduce((sum, o) => sum + (o.depositLedger?.heldAmount || 0), 0)
      }
    };
  }

  async getUserInfo(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    const { Order } = require('../orders/order.model');
    const pastOrders = await Order.find({
      $or: [{ renterId: userId }, { lenderId: userId }],
      status: 'CLOSED'
    })
      .select('orderCode orderNumber status pricing depositLedger createdAt updatedAt rentalDays')
      .populate('listingId', 'title brand category')
      .sort({ createdAt: -1 })
      .limit(20);

    const pastTransactions = pastOrders.map(o => ({
      orderId: o._id,
      orderCode: o.orderCode || o.orderNumber,
      role: String(o.renterId) === String(userId) ? 'renter' : 'lender',
      totalAmount: o.pricing?.totalRenterPayable || o.pricing?.totalAmount || 0,
      depositStatus: o.depositLedger?.status,
      depositReleased: o.depositLedger?.releasedAmount || 0,
      depositDeducted: o.depositLedger?.deductedAmount || 0,
      date: o.createdAt
    }));

    const benefits = tierConfig.tierBenefits[user.tier] || tierConfig.tierBenefits.Silver;
    const loopwearId = `LW-${user._id.toString().slice(-8).toUpperCase()}`;

    // Masked saved payment detail for zero-budget local demo
    const emailPrefix = user.email ? user.email.split('@')[0].slice(0, 2) : 'us';
    const maskedPayment = {
      type: 'UPI',
      handle: `${emailPrefix}***@okhdfcbank`,
      isDefault: true,
      lastUsed: user.updatedAt || user.createdAt
    };

    return {
      loopwear_id: loopwearId,
      tier: {
        current: user.tier,
        score: user.tierScore,
        benefits: {
          platformFeeDiscountPercent: benefits.platformFeeDiscountPercent || 0,
          depositReductionPercent: benefits.depositReductionPercent || 0,
          prioritySupport: benefits.prioritySupport || false
        }
      },
      loopwearScore: user.loopwearScore || 3.0,
      accountDetails: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        capabilities: user.capabilities,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        idVerificationStatus: user.idVerification?.status || 'unverified',
        createdAt: user.createdAt
      },
      pastTransactions,
      maskedSavedPaymentDetails: maskedPayment
    };
  }

  // ==========================================
  // Face Authentication Agent (D:\Agents) Integration
  // ==========================================

  async checkFaceAuthHealth() {
    return await idVerificationAdapter.checkHealth();
  }

  async createFaceAuthSession(userId) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    const session = await idVerificationAdapter.createVerificationSession({
      idempotencyKey: `user_${userId}_${Date.now()}`
    });

    user.idVerification.agentVerificationId = session.verification_id;
    await user.save();

    return session;
  }

  async uploadFaceAuthDocument(userId, { verificationId, imageBase64, documentType, nameAsPrinted, consentGiven }) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    if (consentGiven) {
      user.idVerification.consentGiven = true;
      user.idVerification.consentTimestamp = new Date();
    }

    const docResult = await idVerificationAdapter.uploadDocument({
      verificationId,
      imageBase64,
      documentType
    });

    if (docResult.masked_id_number) {
      user.idVerification.maskedRef = docResult.masked_id_number;
    }
    if (docResult.document_type) {
      user.idVerification.idType = docResult.document_type;
    }
    if (nameAsPrinted) {
      const { encrypt } = require('../../core/utils/crypto');
      user.idVerification.encryptedNameAsPrinted = encrypt(nameAsPrinted);
    }
    await user.save();

    return docResult;
  }

  async initiateFaceAuthLiveSession(userId, { verificationId }) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    return await idVerificationAdapter.initiateLiveSession({ verificationId });
  }

  async submitFaceAuthFrames(userId, { verificationId, framesBase64 }) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    return await idVerificationAdapter.submitFrames({ verificationId, framesBase64 });
  }

  async completeFaceAuth(userId, { verificationId, documentType, maskedRef, nameAsPrinted }) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

    const result = await idVerificationAdapter.completeVerification({ verificationId });

    user.setAgentVerificationResult({
      idType: documentType || user.idVerification.idType,
      maskedRef: maskedRef || user.idVerification.maskedRef,
      nameAsPrinted: nameAsPrinted || user.name,
      verificationId,
      verdict: result.status,
      checksSummary: result.checks,
      reasonCode: result.reason_code
    });

    await user.save();

    // DPDPA compliance: trigger automated artifact shredding on agent
    idVerificationAdapter.deleteArtifacts({ verificationId }).catch(() => {});

    return {
      status: result.status,
      checks: result.checks,
      reason_code: result.reason_code,
      user: {
        id: user._id,
        idVerification: {
          status: user.idVerification.status,
          idType: user.idVerification.idType,
          maskedRef: user.idVerification.maskedRef,
          nameAsPrinted: user.idVerification.nameAsPrinted,
          agentVerdict: user.idVerification.agentVerdict,
          verifiedAt: user.idVerification.verifiedAt
        }
      }
    };
  }
}

module.exports = new UserService();

