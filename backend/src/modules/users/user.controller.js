const userService = require('./user.service');
const { successResponse } = require('../../core/utils/response');

class UserController {
  async getProfile(req, res, next) {
    try {
      const user = await userService.getUserById(req.user.id);
      return successResponse(res, user, 'Profile retrieved successfully');
    } catch (err) {
      next(err);
    }
  }

  async updateProfile(req, res, next) {
    try {
      const { name, fcmToken, pincode, gender } = req.body;
      const user = await userService.updateProfile(req.user.id, { name, fcmToken, pincode, gender });
      return successResponse(res, user, 'Profile updated successfully');
    } catch (err) {
      next(err);
    }
  }

  async getPaymentMethods(req, res, next) {
    try {
      const methods = await userService.getPaymentMethods(req.user.id);
      return successResponse(res, methods, 'Saved payment methods retrieved');
    } catch (err) {
      next(err);
    }
  }

  async addPaymentMethod(req, res, next) {
    try {
      const { type, label } = req.body;
      const method = await userService.addPaymentMethod(req.user.id, { type, label });
      return successResponse(res, method, 'Payment method added', 201);
    } catch (err) {
      next(err);
    }
  }

  async removePaymentMethod(req, res, next) {
    try {
      const methods = await userService.removePaymentMethod(req.user.id, req.params.methodId);
      return successResponse(res, methods, 'Payment method removed');
    } catch (err) {
      next(err);
    }
  }

  async updateCapabilities(req, res, next) {
    try {
      const { capabilities } = req.body;
      const user = await userService.updateCapabilities(req.user.id, capabilities);
      return successResponse(res, user, 'Capabilities updated successfully');
    } catch (err) {
      next(err);
    }
  }

  async submitIdVerification(req, res, next) {
    try {
      const { idType, idNumber, nameAsPrinted, consentGiven } = req.body;
      const user = await userService.submitIdVerification(req.user.id, {
        idType,
        idNumber,
        nameAsPrinted,
        consentGiven
      });
      return successResponse(res, user, 'ID submitted for verification successfully', 201);
    } catch (err) {
      next(err);
    }
  }

  async getPendingIdReviews(req, res, next) {
    try {
      const { page, limit } = req.query;
      const result = await userService.getPendingIdReviews({ page, limit });
      return successResponse(res, result.reviews, 'Pending ID reviews retrieved', 200, result.pagination);
    } catch (err) {
      next(err);
    }
  }

  async reviewIdSubmission(req, res, next) {
    try {
      const { userId } = req.params;
      const { decision, rejectionReason } = req.body;
      const user = await userService.reviewIdSubmission(userId, req.user.id, {
        decision,
        rejectionReason
      });
      return successResponse(res, user, `ID submission ${decision} successfully`);
    } catch (err) {
      next(err);
    }
  }

  async setLoopWearScore(req, res, next) {
    try {
      const { userId } = req.params;
      const { score } = req.body;
      const user = await userService.setLoopWearScore(userId, score, req.user.id);
      return successResponse(res, user, 'LoopWear score updated successfully');
    } catch (err) {
      next(err);
    }
  }

  async getTierInfo(req, res, next) {
    try {
      const tierInfo = await userService.getTierInfo(req.user.id);
      return successResponse(res, tierInfo, 'Tier details retrieved successfully');
    } catch (err) {
      next(err);
    }
  }

  async getCartView(req, res, next) {
    try {
      const cart = await userService.getCartView(req.user.id);
      return successResponse(res, cart, 'Cart and active rental summary retrieved');
    } catch (err) {
      next(err);
    }
  }

  async getUserInfo(req, res, next) {
    try {
      const info = await userService.getUserInfo(req.user.id);
      return successResponse(res, info, 'User comprehensive info retrieved');
    } catch (err) {
      next(err);
    }
  }

  // ==========================================
  // Face Authentication Agent (D:\Agents) Handlers
  // ==========================================

  async getFaceAuthHealth(req, res, next) {
    try {
      const health = await userService.checkFaceAuthHealth();
      return successResponse(res, health, 'Face Auth Agent health checked');
    } catch (err) {
      next(err);
    }
  }

  async createFaceAuthSession(req, res, next) {
    try {
      const session = await userService.createFaceAuthSession(req.user.id);
      return successResponse(res, session, 'Face Auth session initiated', 201);
    } catch (err) {
      next(err);
    }
  }

  async uploadFaceAuthDocument(req, res, next) {
    try {
      const { verificationId, imageBase64, documentType, nameAsPrinted, consentGiven } = req.body;
      const result = await userService.uploadFaceAuthDocument(req.user.id, {
        verificationId,
        imageBase64,
        documentType,
        nameAsPrinted,
        consentGiven
      });
      return successResponse(res, result, 'Document processed by Face Auth Agent');
    } catch (err) {
      next(err);
    }
  }

  async initiateFaceAuthLiveSession(req, res, next) {
    try {
      const { verificationId } = req.body;
      const challenge = await userService.initiateFaceAuthLiveSession(req.user.id, { verificationId });
      return successResponse(res, challenge, 'Active challenge issued by Face Auth Agent');
    } catch (err) {
      next(err);
    }
  }

  async submitFaceAuthFrames(req, res, next) {
    try {
      const { verificationId, framesBase64 } = req.body;
      const result = await userService.submitFaceAuthFrames(req.user.id, {
        verificationId,
        framesBase64
      });
      return successResponse(res, result, 'Live frames evaluated by PAD agent');
    } catch (err) {
      next(err);
    }
  }

  async completeFaceAuth(req, res, next) {
    try {
      const { verificationId, documentType, maskedRef, nameAsPrinted } = req.body;
      const result = await userService.completeFaceAuth(req.user.id, {
        verificationId,
        documentType,
        maskedRef,
        nameAsPrinted
      });
      return successResponse(res, result, 'Face biometric verification completed');
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new UserController();

