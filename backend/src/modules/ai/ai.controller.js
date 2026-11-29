const { z } = require('zod');
const aiService = require('./ai.service');
const { successResponse } = require('../../core/utils/response');
const AppError = require('../../core/utils/AppError');

const chatSchema = z.object({
  message: z.string().min(1, 'Please enter a message').max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string()
      })
    )
    .optional()
});

class AiController {
  async chat(req, res, next) {
    try {
      const validated = chatSchema.parse(req.body);
      const result = await aiService.chat({
        message: validated.message,
        history: validated.history || [],
        user: req.user || null
      });
      return successResponse(res, result, 'AI response generated');
    } catch (err) {
      next(err);
    }
  }

  async virtualTryOn(req, res, next) {
    try {
      const file = req.file;
      const body = req.body || {};
      let personImageBase64 = body.personImageBase64;

      if (file && file.buffer) {
        personImageBase64 = file.buffer.toString('base64');
      }

      if (!personImageBase64) {
        throw new AppError('A person photograph (photo file or personImageBase64) is required', 400, 'MISSING_PHOTO');
      }

      const result = await aiService.virtualTryOn({
        personImageBase64,
        listingId: body.listingId || null,
        garmentName: body.garmentName,
        category: body.category,
        fabric: body.fabric,
        color: body.color,
        userSize: body.userSize || 'M'
      });

      return successResponse(res, result, 'Virtual try-on preview generated');
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new AiController();
