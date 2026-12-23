const { z } = require('zod');
const listingService = require('./listing.service');
const { successResponse } = require('../../core/utils/response');
const mlClient = require('../ml/ml.client');
const mlMetrics = require('../ml/ml.metrics');
const AppError = require('../../core/utils/AppError');

const createListingSchema = z.object({
  title: z.string().min(2).max(120),
  description: z.string().max(2000).optional().default('Carefully maintained ethnic wear outfit.'),
  category: z.enum([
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
  ]),
  gender: z.enum(['Women', 'Men', 'Unisex']).optional(),
  occasionTags: z.array(z.enum(['prom_night', 'date_night', 'wedding', 'casual', 'festive'])).min(1).optional(),
  brand: z.string().optional(),
  fabric: z.string().optional(),
  setIncludes: z.string().optional(),
  size: z.string().min(1),
  sizes: z.array(z.string()).optional(),
  color: z.string().optional(),
  colorHex: z.string().optional(),
  condition: z.enum(['brand_new', 'like_new', 'gently_used', 'well_loved', 'Like New', 'Gently Used', 'Well Loved']).optional(),
  retailPrice: z.coerce.number().positive().optional(),
  dailyRent: z.coerce.number().positive(),
  deposit: z.coerce.number().nonnegative().optional(),
  // Note: client-provided mlInspection is intentionally NOT accepted as authoritative.
  photos: z.array(z.string()).max(6).optional(),
  video: z.string().optional().nullable(),
  idempotencyKey: z.string().min(1).max(128).optional(),
  pickupAddress: z
    .object({
      street: z.string().min(2),
      city: z.string().min(2),
      pincode: z.string().min(6)
    })
    .optional()
});

const reverifySchema = z.object({
  photos: z.array(z.string().min(1)).min(1).max(6)
});

class ListingController {
  async createListing(req, res, next) {
    try {
      const validated = createListingSchema.parse(req.body);
      const headerKey = req.headers['idempotency-key'];
      const idempotencyKey =
        validated.idempotencyKey || (typeof headerKey === 'string' && headerKey.trim() ? headerKey.trim() : undefined);

      // Explicitly strip any client-supplied verification verdict or score
      delete validated.mlInspection;
      delete validated.isVerified;
      delete validated.status;
      delete validated.aiVerification;

      const listing = await listingService.createListing(req.user.id, {
        ...validated,
        idempotencyKey
      });

      const msg =
        listing.status === 'active'
          ? 'Listing verified by AI and published automatically'
          : listing.status === 'verified_unpublished'
            ? 'Listing passed AI verification and is saved; automatic publication is currently disabled'
            : listing.status === 'rejected'
              ? 'Listing rejected by automated quality verification'
              : 'Additional or clearer photos needed for automated verification';

      return successResponse(res, listing, msg, 201);
    } catch (err) {
      next(err);
    }
  }

  async reverifyListing(req, res, next) {
    try {
      const { photos } = reverifySchema.parse(req.body);
      const listing = await listingService.reverifyListing(req.params.id, req.user.id, photos);
      const msg =
        listing.status === 'active'
          ? 'Listing re-verified and published automatically'
          : listing.status === 'verified_unpublished'
            ? 'Listing passed AI re-verification and is saved; automatic publication is currently disabled'
            : listing.status === 'rejected'
              ? 'Listing rejected after re-verification'
              : 'Clearer or additional photos still required';
      return successResponse(res, listing, msg);
    } catch (err) {
      next(err);
    }
  }

  async uploadMedia(req, res, next) {
    try {
      const media = await listingService.uploadMediaFiles(req.files || {});
      return successResponse(res, media, 'Media uploaded successfully');
    } catch (err) {
      next(err);
    }
  }

  async getListings(req, res, next) {
    try {
      const { category, occasion, gender, minRent, maxRent, city, search, status, page, limit } = req.query;
      const result = await listingService.getListings({
        category,
        occasion,
        gender,
        minRent,
        maxRent,
        city,
        search,
        status,
        page,
        limit,
        viewerRole: req.user?.role || null
      });
      return successResponse(res, result.listings, 'Listings retrieved', 200, result.pagination);
    } catch (err) {
      next(err);
    }
  }

  async deleteListing(req, res, next) {
    try {
      const result = await listingService.deleteListing(req.params.id, req.user.id, req.user.role);
      return successResponse(res, result, 'Listing removed successfully');
    } catch (err) {
      next(err);
    }
  }

  async getListingById(req, res, next) {
    try {
      const listing = await listingService.getListingById(req.params.id, {
        viewerId: req.user?.id || null,
        viewerRole: req.user?.role || null
      });
      return successResponse(res, listing, 'Listing retrieved');
    } catch (err) {
      next(err);
    }
  }

  async getMyListings(req, res, next) {
    try {
      const listings = await listingService.getLenderListings(req.user.id);
      return successResponse(res, listings, 'My listings retrieved');
    } catch (err) {
      next(err);
    }
  }

  async verifyListing(req, res, next) {
    try {
      const listing = await listingService.verifyListing(req.params.id, req.user.id);
      return successResponse(res, listing, 'Listing verification recorded');
    } catch (err) {
      next(err);
    }
  }

  async recordQC(req, res, next) {
    try {
      const { qcType } = req.params; // 'qc1' | 'qc2'
      const { passed, notes } = req.body;
      const listing = await listingService.recordQC(req.params.id, qcType, {
        passed,
        notes,
        inspectorId: req.user.id
      });
      return successResponse(res, listing, `${qcType.toUpperCase()} inspection recorded`);
    } catch (err) {
      next(err);
    }
  }

  async getAiMetrics(req, res, next) {
    try {
      const data = await mlMetrics.getPersistentSnapshot();
      return successResponse(res, data, 'AI operational metrics retrieved');
    } catch (err) {
      next(err);
    }
  }

  async setAiEmergencyRollback(req, res, next) {
    try {
      const { suspended, reason } = z
        .object({
          suspended: z.boolean(),
          reason: z.string().max(300).optional()
        })
        .parse(req.body || {});
      const state = await mlMetrics.setEmergencyRollback({ suspended, reason });
      return successResponse(
        res,
        state,
        suspended ? 'AI auto-publication emergency rollback activated' : 'AI emergency rollback cleared'
      );
    } catch (err) {
      next(err);
    }
  }

  async reportAiIssue(req, res, next) {
    try {
      const { reason, notes } = z
        .object({
          reason: z.enum(['false_rejection', 'false_approval', 'wrong_defect', 'wrong_category', 'other']),
          notes: z.string().max(400).optional()
        })
        .parse(req.body || {});
      const entry = await mlMetrics.recordUserIssue({
        listingId: req.params.id,
        reason,
        notes
      });
      return successResponse(res, entry, 'AI decision issue reported for operational review', 201);
    } catch (err) {
      next(err);
    }
  }

  async inspectGarmentPhoto(req, res, next) {
    try {
      const file = req.file;
      const { imageBase64, listingId, outfitName } = req.body || {};
      let inspection;
      if (file) {
        inspection = await mlClient.inspectImageBuffer(file.buffer, { listingId, outfitName });
      } else if (imageBase64) {
        inspection = await mlClient.inspectImageBase64(imageBase64, { listingId, outfitName });
      } else {
        throw new AppError('An image file or imageBase64 payload is required for defect inspection', 400);
      }
      return successResponse(res, inspection, 'Garment defect inspection completed successfully');
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new ListingController();
