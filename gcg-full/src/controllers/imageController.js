// ═══════════════════════════════════════════════════════
//  src/controllers/imageController.js
//  Streams image buffers from multer memoryStorage → Cloudinary
// ═══════════════════════════════════════════════════════
const cloudinary = require('../config/cloudinary');
const { AppError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');

// ── Helper: stream a buffer to Cloudinary ──
const streamToCloudinary = (buffer, options) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });
    uploadStream.end(buffer);
  });

// ── POST /api/v1/uploads/images ──
const uploadImages = async (req, res) => {
  if (!req.files || req.files.length === 0) {
    throw new AppError('No images provided', 400);
  }

  const entityType = req.body.entityType || req.query.type || 'img';

  const results = await Promise.all(req.files.map(file =>
    streamToCloudinary(file.buffer, {
      folder:         `gcg-images/${entityType}`,
      resource_type:  'image',
      public_id:      `${entityType}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      transformation: [{ quality: 'auto', fetch_format: 'auto' }],
      tags:           ['gcg', 'product-image', entityType],
    })
  ));

  const urls      = results.map(r => r.secure_url);
  const publicIds = results.map(r => r.public_id);

  logger.info(`${results.length} image(s) uploaded to Cloudinary by user ${req.user._id}`);

  res.status(201).json({
    success: true,
    data: {
      urls,
      publicIds,
      thumbnail: urls[0],
      count: urls.length,
    },
  });
};

// ── DELETE /api/v1/uploads/images/:publicId ──
const deleteImage = async (req, res) => {
  const publicId = decodeURIComponent(req.params.publicId);

  if (!publicId.startsWith('gcg-images/')) {
    throw new AppError('Invalid image reference', 400);
  }

  const result = await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });

  if (result.result !== 'ok' && result.result !== 'not found') {
    logger.error(`Cloudinary delete failed for ${publicId}:`, result);
    throw new AppError('Image deletion failed', 500);
  }

  logger.info(`Image deleted from Cloudinary: ${publicId} by user ${req.user._id}`);
  res.json({ success: true, message: 'Image deleted' });
};

module.exports = { uploadImages, deleteImage };
