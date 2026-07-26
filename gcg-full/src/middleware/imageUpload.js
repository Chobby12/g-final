// ═══════════════════════════════════════════════════════
//  Image upload middleware
//  multer memoryStorage → stream to Cloudinary
//  Allowed: JPEG, PNG, WebP, GIF (max 5MB, 10 images)
// ═══════════════════════════════════════════════════════
const multer = require('multer');

const IMAGE_MIME = {
  'image/jpeg': true,
  'image/jpg':  true,
  'image/png':  true,
  'image/webp': true,
  'image/gif':  true,
};

const fileFilter = (req, file, cb) => {
  if (IMAGE_MIME[file.mimetype]) {
    cb(null, true);
  } else {
    const err = new Error('Invalid file type'); err.code = 'LIMIT_UNEXPECTED_FILE'; cb(err, false);
  }
};

const maxImageSize = parseInt(process.env.MAX_IMAGE_SIZE_MB || '5') * 1024 * 1024;

const imageUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: maxImageSize, files: 10 },
});

module.exports = imageUpload;
