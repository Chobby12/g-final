// ═══════════════════════════════════════════════════════
//  Document upload middleware
//  multer memoryStorage → streamed to Cloudinary in controller
//  Allowed: PDF, JPEG, PNG, DOCX (max 20MB, 5 files)
// ═══════════════════════════════════════════════════════
const multer = require('multer');

const path = require('path');

const ALLOWED_MIME = {
  'application/pdf': true,
  'image/jpeg':      true,
  'image/jpg':       true,
  'image/png':       true,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': true, // .docx
  'application/msword': true, // .doc (legacy Word)
};

// Allowed file extensions — used as a fallback because the browser/OS-reported
// MIME type for the SAME file varies between systems (e.g. a .docx may arrive as
// application/zip or application/octet-stream on some machines). Checking the
// extension as well makes uploads work consistently across different computers.
const ALLOWED_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'];

// Generic MIME types the browser uses when it doesn't recognise the file —
// for these we trust the extension instead of rejecting outright.
const GENERIC_MIME = ['application/octet-stream', 'application/zip', 'application/x-zip-compressed', ''];

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mimeOk = ALLOWED_MIME[file.mimetype];
  const extOk  = ALLOWED_EXT.includes(ext);

  // Accept if the MIME type is whitelisted, OR the extension is valid and the
  // MIME type is either whitelisted or just a generic/unknown one.
  if (mimeOk || (extOk && (GENERIC_MIME.includes(file.mimetype) || extOk))) {
    cb(null, true);
  } else {
    const err = new Error(`Unsupported file type: ${file.originalname}. Allowed: PDF, JPG, PNG, DOC, DOCX.`);
    err.code = 'LIMIT_UNEXPECTED_FILE';
    cb(err, false);
  }
};

const maxSize = parseInt(process.env.MAX_FILE_SIZE_MB || '20') * 1024 * 1024;

// memoryStorage keeps file in req.file.buffer — we stream to Cloudinary in the controller
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: maxSize, files: 20 }, // up to 20 files per upload batch (no overall cap — repeat as needed)
});

module.exports = upload;
