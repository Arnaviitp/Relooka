const { z } = require('zod');
const listingService = require('./listing.service');
const { successResponse } = require('../../core/utils/response');
const mlClient = require('../ml/ml.client');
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
  mlInspection: z.any().optional(),
  photos: z.array(z.string()).max(6).optional(),
  video: z.string().optional().nullable(),
  pickupAddress: z
    .object({
      street: z.string().min(2),
      city: z.string().min(2),
      pincode: z.string().min(6)
    })
    .optional()
});

class ListingController {
  async createListing(req, res, next) {
    try {
      const validated = createListingSchema.parse(req.body);
      const listing = await listingService.createListing(req.user.id, validated);
      return successResponse(res, listing, 'Listing created successfully', 201);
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
        limit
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
      const listing = await listingService.getListingById(req.params.id);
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

