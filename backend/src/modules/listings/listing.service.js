const fs = require('fs');
const path = require('path');
const Listing = require('./listing.model');
const User = require('../users/user.model');
const hubService = require('../hubs/hub.service');
const AppError = require('../../core/utils/AppError');
const env = require('../../core/config/env');
const { storageAdapter } = require('../../core/adapters/storage.adapter');
const mlClient = require('../ml/ml.client');
const mlMetrics = require('../ml/ml.metrics');
const { detectImageFormat } = require('../ml/imageAnalysis');

class ListingService {
  /**
   * End-to-end automated listing workflow (no mandatory manual admin approval):
   * Upload -> Validate -> Multi-image AI verification -> Decision Engine ->
   *   APPROVED       => status='active' (live immediately!)
   *   REJECTED       => status='rejected' (never public)
   *   NEEDS_REUPLOAD => status='needs_reupload' (never public, fail closed)
   */
  async createListing(lenderId, data) {
    const lender = await User.findById(lenderId);
    if (!lender) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    if (!lender.capabilities.includes('lender')) {
      throw new AppError('You must enable the "lender" capability to list clothing', 403, 'LENDER_CAPABILITY_REQUIRED');
    }

    // Idempotency guard: prevent duplicate listings on retried requests
    if (data.idempotencyKey) {
      const existing = await Listing.findOne({ lenderId, idempotencyKey: data.idempotencyKey });
      if (existing) {
        await mlMetrics.recordDuplicateSubmission();
        return existing;
      }
    }

    // Media constraints validation
    const photos = Array.isArray(data.photos) ? data.photos : [];
    if (photos.length > 6) {
      throw new AppError('A maximum of 6 photos is permitted per listing', 400, 'TOO_MANY_PHOTOS');
    }

    // Assign nearest partner laundry hub
    const pickupAddress = data.pickupAddress || {
      street: 'Registered User Address',
      city: 'Mumbai',
      pincode: lender.pincode || '400050'
    };
    const hub = await hubService.findAvailableHub(pickupAddress.pincode);

    // Run authoritative server-side AI verification (fail closed!)
    const verification = await this._runServerSideVerification(photos, {
      userId: lenderId,
      outfitName: data.title,
      category: data.category
    });

    let mapped = this._mapVerificationToListingFields(verification);

    // Final pre-publication emergency rollback guard (closes race between slot reserve & save)
    if (mapped.status === 'active' && (await mlMetrics.isEmergencyRollbackActive())) {
      if (verification?.launchMode === 'pilot') await mlMetrics.releasePilotSlot();
      mapped = this._mapVerificationToListingFields({
        ...verification,
        decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
        autoPublishAllowed: false,
        decisionBasis: [...(verification?.decisionBasis || []), 'emergency_rollback_active_pre_save'],
        reason: 'Verification passed, but emergency rollback activated before publication. Photos do NOT need to be re-uploaded.'
      });
    }

    // Atomic fencing: never persist status:'active' directly — save non-public first,
    // then promote to 'active' only while emergency rollback fence is clear (with revert on race).
    const wantsAutoPublish = mapped.status === 'active';
    const initialMapped = wantsAutoPublish ? { ...mapped, status: 'verified_unpublished' } : mapped;

    const listing = new Listing({
      title: data.title,
      category: data.category,
      gender: data.gender,
      brand: data.brand,
      fabric: data.fabric,
      setIncludes: data.setIncludes,
      size: data.size,
      color: data.color,
      colorHex: data.colorHex,
      condition: data.condition,
      dailyRent: data.dailyRent,
      deposit: data.deposit,
      photos,
      video: data.video || null,
      idempotencyKey: data.idempotencyKey || undefined,
      description: (data.description || '').trim() || 'Carefully maintained ethnic wear outfit.',
      occasionTags: data.occasionTags && data.occasionTags.length ? data.occasionTags : ['casual'],
      retailPrice: data.retailPrice || Math.max(data.dailyRent * 10, (data.deposit || 1500) * 3),
      sizes: data.sizes && data.sizes.length ? data.sizes : [data.size],
      pickupAddress,
      lenderId,
      assignedHubId: hub ? hub._id : null,
      ...initialMapped
    });

    try {
      await listing.save();
      if (wantsAutoPublish) {
        return await this._promoteWithRollbackFence(listing, verification);
      }
      return listing;
    } catch (err) {
      // Handle concurrent duplicate idempotency key race cleanly (no duplicate publication)
      if (err && err.code === 11000 && data.idempotencyKey) {
        await mlMetrics.recordDuplicateSubmission();
        const existing = await Listing.findOne({ lenderId, idempotencyKey: data.idempotencyKey });
        if (existing) return existing;
      }
      throw err;
    }
  }

  /**
   * Re-verify an existing rejected or needs_reupload listing with updated photos.
   */
  async reverifyListing(listingId, actorId, newPhotos) {
    const listing = await Listing.findById(listingId);
    if (!listing) {
      throw new AppError('Listing not found', 404, 'LISTING_NOT_FOUND');
    }
    if (String(listing.lenderId) !== String(actorId)) {
      throw new AppError('Only the listing owner can submit updated photos for re-verification', 403, 'FORBIDDEN');
    }
    if (!Array.isArray(newPhotos) || newPhotos.length === 0 || newPhotos.length > 6) {
      throw new AppError('Provide between 1 and 6 photos for re-verification', 400, 'INVALID_PHOTO_COUNT');
    }

    const verification = await this._runServerSideVerification(newPhotos, {
      listingId: String(listing._id),
      userId: actorId,
      outfitName: listing.title,
      category: listing.category
    });
    let mapped = this._mapVerificationToListingFields(verification);
    const wantsAutoPublish = mapped.status === 'active';
    const initialMapped = wantsAutoPublish ? { ...mapped, status: 'verified_unpublished' } : mapped;

    listing.photos = newPhotos;
    Object.assign(listing, initialMapped);
    await listing.save();
    if (wantsAutoPublish) {
      return this._promoteWithRollbackFence(listing, verification);
    }
    return listing;
  }

  async uploadMediaFiles(files) {
    const result = {
      photos: [],
      video: null
    };

    if (files.photos && Array.isArray(files.photos)) {
      if (files.photos.length > 6) {
        throw new AppError('Maximum 6 photos allowed', 400, 'MAX_PHOTOS_EXCEEDED');
      }
      for (const file of files.photos) {
        if (file.size > 10 * 1024 * 1024) {
          throw new AppError('Each photo must be 10MB or smaller', 400, 'PHOTO_TOO_LARGE');
        }
        // Validate actual magic bytes, not just Content-Type header
        const detected = detectImageFormat(file.buffer);
        if (!detected) {
          throw new AppError(
            `File "${file.originalname}" is not a valid JPEG, PNG, or WebP image`,
            400,
            'INVALID_IMAGE_FILE'
          );
        }
        const saved = await storageAdapter.saveFile({
          buffer: file.buffer,
          originalname: file.originalname,
          mimetype: file.mimetype,
          folder: 'listings/photos'
        });
        result.photos.push(saved.url);
      }
    }

    if (files.video && files.video[0]) {
      const vid = files.video[0];
      if (vid.size > 25 * 1024 * 1024) {
        throw new AppError('Video file exceeds maximum allowed size of 25MB', 400, 'VIDEO_TOO_LARGE');
      }
      const saved = await storageAdapter.saveFile({
        buffer: vid.buffer,
        originalname: vid.originalname,
        mimetype: vid.mimetype,
        folder: 'listings/videos'
      });
      result.video = saved.url;
    }

    return result;
  }

  async getListings({
    category,
    occasion,
    gender,
    minRent,
    maxRent,
    city,
    search,
    status = 'active',
    page = 1,
    limit = 20,
    viewerRole = null
  } = {}) {
    const filter = {};
    // Strict server-side visibility rule: non-admins can ONLY browse active (AI-approved) listings
    if (viewerRole === 'admin' && status) {
      if (status !== 'all') filter.status = status;
    } else {
      filter.status = 'active';
    }

    if (category) filter.category = category;
    if (occasion) filter.occasionTags = occasion;
    if (gender) filter.gender = gender;
    if (city) filter['pickupAddress.city'] = new RegExp(city, 'i');
    if (minRent || maxRent) {
      filter.dailyRent = {};
      if (minRent) filter.dailyRent.$gte = Number(minRent);
      if (maxRent) filter.dailyRent.$lte = Number(maxRent);
    }
    if (search) {
      filter.$or = [
        { title: new RegExp(search, 'i') },
        { description: new RegExp(search, 'i') },
        { brand: new RegExp(search, 'i') },
        { category: new RegExp(search, 'i') },
        { fabric: new RegExp(search, 'i') }
      ];
    }

    const skip = (Math.max(1, page) - 1) * Math.min(100, Math.max(1, limit));
    const [total, listings] = await Promise.all([
      Listing.countDocuments(filter),
      Listing.find(filter)
        .populate('lenderId', 'name tier feedbackScoreAverage')
        .populate('assignedHubId', 'name partnerLaundryName city')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Math.min(100, Math.max(1, limit)))
    ]);

    return {
      listings,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  async getListingById(id, { viewerId = null, viewerRole = null } = {}) {
    const listing = await Listing.findById(id)
      .populate('lenderId', 'name tier feedbackScoreAverage loopWearScore')
      .populate('assignedHubId', 'name partnerLaundryName address city pincode contactPhone');

    if (!listing) {
      throw new AppError('Listing not found', 404, 'LISTING_NOT_FOUND');
    }

    // Protect unpublished listings (rejected / needs_reupload / pending) from public viewing
    if (listing.status !== 'active' && listing.status !== 'rented') {
      const ownerId = listing.lenderId?._id || listing.lenderId;
      const isOwner = viewerId && String(ownerId) === String(viewerId);
      const isAdmin = viewerRole === 'admin';
      if (!isOwner && !isAdmin) {
        throw new AppError('Listing is not publicly available', 403, 'LISTING_NOT_PUBLIC');
      }
    }

    return listing;
  }

  async getLenderListings(lenderId) {
    return Listing.find({ lenderId, status: { $ne: 'inactive' } }).sort({ createdAt: -1 });
  }

  async deleteListing(listingId, actorId, actorRole) {
    const listing = await Listing.findById(listingId);
    if (!listing) {
      throw new AppError('Listing not found', 404, 'LISTING_NOT_FOUND');
    }
    if (String(listing.lenderId) !== String(actorId) && actorRole !== 'admin') {
      throw new AppError('Only the listing owner or admin can remove this listing', 403, 'FORBIDDEN');
    }
    listing.status = 'inactive';
    await listing.save();
    return { id: listing._id, status: listing.status };
  }

  /**
   * Optional admin verification override (no longer mandatory for normal publication).
   */
  async verifyListing(listingId, adminId) {
    const listing = await Listing.findById(listingId);
    if (!listing) {
      throw new AppError('Listing not found', 404, 'LISTING_NOT_FOUND');
    }

    listing.isVerified = true;
    listing.verifiedAt = new Date();
    this._checkAndActivate(listing);
    await listing.save();
    return listing;
  }

  async recordQC(listingId, qcType, { passed, notes, inspectorId }) {
    if (!['qc1', 'qc2'].includes(qcType)) {
      throw new AppError('Invalid QC type. Expected "qc1" or "qc2"', 400, 'INVALID_QC_TYPE');
    }

    const listing = await Listing.findById(listingId);
    if (!listing) {
      throw new AppError('Listing not found', 404, 'LISTING_NOT_FOUND');
    }

    listing[qcType] = {
      passed: !!passed,
      checkedBy: inspectorId,
      checkedAt: new Date(),
      notes: notes || `${qcType.toUpperCase()} inspection recorded`
    };

    this._checkAndActivate(listing);
    await listing.save();
    return listing;
  }

  _checkAndActivate(listing) {
    if (listing.isVerified && listing.qc1?.passed && listing.qc2?.passed) {
      listing.status = 'active';
    }
  }

  /**
   * Safely load uploaded image buffers from local storage (prevents path traversal)
   * and run the authoritative multi-image AI verification pipeline.
   */
  async _runServerSideVerification(photoUrls, options = {}) {
    if (!Array.isArray(photoUrls) || photoUrls.length === 0) {
      return mlClient.verifyListingImages([], options);
    }

    const buffers = [];
    const uploadRoot = path.resolve(env.UPLOAD_DIR);

    for (const url of photoUrls) {
      const str = String(url || '').trim();
      if (!str) continue;

      // Only read local files strictly within UPLOAD_DIR
      if (str.startsWith('/uploads/')) {
        const rel = str.slice('/uploads/'.length);
        const resolved = path.resolve(uploadRoot, rel);
        if (!resolved.startsWith(uploadRoot + path.sep)) {
          // Path traversal attempt — fail closed
          return {
            decision: 'REJECTED',
            passed: false,
            quality_score: 0,
            confidenceScore: 0,
            scores: { imageQualityScore: 0, clothingVisibilityScore: 0, physicalConditionScore: 0, defectSeverityScore: 0, overallScore: 0 },
            confidence: { defectConfidence: 0, modelConfidence: 0.99, uncertaintyLevel: 'low' },
            reason: 'Rejected: Invalid media path detected.',
            recommendations: ['Upload photos using the standard ReLooka upload endpoint.'],
            decisionBasis: ['invalid_media_path'],
            modelVersion: mlClient.modelVersion,
            imageCount: 0,
            verifiedAt: new Date().toISOString()
          };
        }
        try {
          if (fs.existsSync(resolved)) {
            buffers.push(fs.readFileSync(resolved));
          }
        } catch (_) {
          // Unreadable file — fail closed below if no buffers could be read
        }
      }
    }

    if (buffers.length === 0) {
      return {
        decision: 'NEEDS_REUPLOAD',
        passed: false,
        quality_score: 0,
        confidenceScore: 0,
        scores: { imageQualityScore: 0, clothingVisibilityScore: 0, physicalConditionScore: 0, defectSeverityScore: 0, overallScore: 0 },
        confidence: { defectConfidence: 0, modelConfidence: 0, uncertaintyLevel: 'high' },
        reason: 'Could not read uploaded garment photo bytes for automated verification. Please re-upload your photos.',
        recommendations: ['Upload garment photos via /api/v1/listings/upload before creating the listing.'],
        decisionBasis: ['unreadable_or_external_photo_urls'],
        modelVersion: mlClient.modelVersion,
        imageCount: 0,
        verifiedAt: new Date().toISOString()
      };
    }

    try {
      return await mlClient.verifyListingImages(buffers, options);
    } catch (err) {
      console.error('[ListingService] AI verification error (fail-closed):', err.message);
      return {
        decision: 'NEEDS_REUPLOAD',
        passed: false,
        quality_score: 0,
        confidenceScore: 0,
        scores: { imageQualityScore: 0, clothingVisibilityScore: 0, physicalConditionScore: 0, defectSeverityScore: 0, overallScore: 0 },
        confidence: { defectConfidence: 0, modelConfidence: 0, uncertaintyLevel: 'high' },
        reason: 'Automated verification encountered an internal error. Listing held for re-verification.',
        recommendations: ['Retry submitting your listing shortly.'],
        decisionBasis: ['verification_pipeline_exception_fail_closed'],
        modelVersion: mlClient.modelVersion,
        imageCount: buffers.length,
        verifiedAt: new Date().toISOString()
      };
    }
  }

  /**
   * Two-phase fenced promotion from 'verified_unpublished' -> 'active'.
   * Guarantees emergency rollback activating BEFORE or DURING promotion
   * leaves the listing unpublished (and fails closed on DB error).
   */
  async _promoteWithRollbackFence(listing, verification) {
    try {
      // Phase 1: Fence check against global emergency rollback state
      if (await mlMetrics.isEmergencyRollbackActive()) {
        return this._holdForRollback(listing, verification, 'emergency_rollback_active_pre_save');
      }

      // Phase 2: Promote atomically in DB
      await Listing.updateOne(
        { _id: listing._id, status: 'verified_unpublished' },
        { $set: { status: 'active' } }
      );

      // Phase 3: Post-promote verification closes the TOCTOU window if rollback
      // fired between Phase 1 and Phase 2 — immediately revert to non-public.
      if (await mlMetrics.isEmergencyRollbackActive()) {
        await Listing.updateOne(
          { _id: listing._id, status: 'active' },
          { $set: { status: 'verified_unpublished' } }
        );
        return this._holdForRollback(listing, verification, 'emergency_rollback_active_post_fence_revert');
      }

      listing.status = 'active';
      return listing;
    } catch (_) {
      // Fail closed on any DB/fence error
      try {
        await Listing.updateOne(
          { _id: listing._id },
          { $set: { status: 'verified_unpublished' } }
        );
      } catch (__) {}
      return this._holdForRollback(listing, verification, 'rollback_fence_error_fail_closed');
    }
  }

  async _holdForRollback(listing, verification, basisCode) {
    if (verification?.launchMode === 'pilot') await mlMetrics.releasePilotSlot();
    const held = this._mapVerificationToListingFields({
      ...verification,
      decision: 'VERIFICATION_PASSED_NOT_PUBLISHED',
      autoPublishAllowed: false,
      decisionBasis: [...(verification?.decisionBasis || []), basisCode],
      reason: 'Verification passed, but emergency rollback activated before publication completed. Photos do NOT need to be re-uploaded.'
    });
    await Listing.updateOne({ _id: listing._id }, { $set: held });
    Object.assign(listing, held);
    return listing;
  }

  _mapVerificationToListingFields(verification) {
    const now = new Date();
    const decision = verification?.decision || 'NEEDS_REUPLOAD';
    const isApprovedToPublish = decision === 'APPROVED' && verification?.autoPublishAllowed === true;
    const isVerifiedUnpublished = decision === 'VERIFICATION_PASSED_NOT_PUBLISHED';
    const isRejected = decision === 'REJECTED';

    const status = isApprovedToPublish
      ? 'active'
      : isVerifiedUnpublished
        ? 'verified_unpublished'
        : isRejected
          ? 'rejected'
          : 'needs_reupload';

    const isVerified = isApprovedToPublish || isVerifiedUnpublished;

    return {
      status,
      isVerified,
      verifiedAt: isVerified ? now : null,
      qc1: {
        passed: isVerified,
        checkedAt: now,
        notes: isVerified
          ? `Auto-verified by ${verification.modelVersion || 'AI pipeline'}`
          : `AI verdict: ${decision}`
      },
      qc2: {
        passed: isApprovedToPublish,
        checkedAt: now,
        notes: isApprovedToPublish
          ? `Auto-approved for listing (score: ${verification.quality_score ?? 0}/100)`
          : isVerifiedUnpublished
            ? `Verification passed (${verification.quality_score ?? 0}/100); held because auto-publication is disabled`
            : `Held from publication: ${verification.reason || decision}`
      },
      mlInspection: verification,
      aiVerification: {
        decision,
        modelVersion: verification.modelVersion || null,
        scores: verification.scores || {},
        confidence: verification.confidence || {},
        reason: verification.reason || null,
        recommendations: Array.isArray(verification.recommendations) ? verification.recommendations : [],
        decisionBasis: Array.isArray(verification.decisionBasis) ? verification.decisionBasis : [],
        imageCount: verification.imageCount || 0,
        verifiedAt: now
      }
    };
  }
}

module.exports = new ListingService();
