const express = require('express');
const multer = require('multer');
const router = express.Router();
const aiController = require('./ai.controller');
const { optionalAuthenticate } = require('../../core/middleware/auth.middleware');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024 // 15MB max
  }
});

router.post('/chat', optionalAuthenticate, aiController.chat);
router.post('/virtual-try-on', optionalAuthenticate, upload.single('photo'), aiController.virtualTryOn);

module.exports = router;
