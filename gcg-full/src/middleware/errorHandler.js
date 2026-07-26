const logger = require('../utils/logger');

// ── Wrap async route handlers — eliminates try/catch boilerplate ──
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// ── Central error handler (must be last middleware) ──
const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    statusCode = 422;
    message = Object.values(err.errors).map(e => e.message).join(', ');
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyPattern)[0];
    message = `${field.charAt(0).toUpperCase() + field.slice(1)} already exists`;
  }

  // Mongoose cast error (bad ObjectId)
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') { statusCode = 401; message = 'Invalid token'; }
  if (err.name === 'TokenExpiredError') { statusCode = 401; message = 'Token expired'; }

  // Multer errors — report the correct limit based on route context
  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 413;
    // Image uploads use MAX_IMAGE_SIZE_MB; document uploads use MAX_FILE_SIZE_MB
    const isImageRoute = req.originalUrl.includes('/uploads/images');
    const limitMB = isImageRoute
      ? (process.env.MAX_IMAGE_SIZE_MB || 5)
      : (process.env.MAX_FILE_SIZE_MB  || 20);
    message = `File too large — max ${limitMB}MB`;
  }
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    statusCode = 400;
    // Prefer the specific message from the fileFilter (e.g. "Unsupported file type: x")
    message = err.message && err.message !== 'Unexpected field'
      ? err.message
      : 'Unsupported file type. Allowed: PDF, JPG, PNG, DOC, DOCX.';
  }

  if (statusCode === 500) {
    logger.error(`[${req.method}] ${req.originalUrl} — ${err.stack}`);
  } else {
    logger.warn(`[${req.method}] ${req.originalUrl} — ${statusCode}: ${message}`);
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};

// ── 404 handler ──
const notFound = (req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
};

// ── AppError class ──
class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'AppError';
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = { asyncHandler, errorHandler, notFound, AppError };
