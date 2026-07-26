const express      = require('express');
const router       = express.Router();
const imageUpload  = require('../middleware/imageUpload');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { uploadImages, deleteImage } = require('../controllers/imageController');

router.use(authenticate);

// Upload 1–10 images, field name = "images"
router.post(
  '/',
  imageUpload.array('images', 10),
  asyncHandler(uploadImages),
);

// Delete by Cloudinary public_id — encoded in URL
// e.g. DELETE /api/v1/uploads/images/gcg-images%2Fproduct%2Fproduct_abc123
router.delete('/:publicId(*)', asyncHandler(deleteImage));

module.exports = router;
