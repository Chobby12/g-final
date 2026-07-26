// ═══════════════════════════════════════════
// routes/auth.js
// ═══════════════════════════════════════════
const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { register, verifyOTP, resendOTP, login, refresh, logout, forgotPassword, resetPassword, getMe, googleAuth } = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { validate, rules } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/errorHandler');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.AUTH_RATE_LIMIT_MAX) || 100,
  message: { success: false, message: 'Too many requests from this IP. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  // Only count FAILED attempts toward the limit — successful logins/verifications
  // shouldn't push a legitimate user toward the cap during normal multi-step auth.
  skipSuccessfulRequests: true,
});

router.post('/register',         authLimiter, rules.register,        validate, asyncHandler(register));
router.post('/verify-otp',       authLimiter, rules.verifyOTP,       validate, asyncHandler(verifyOTP));
router.post('/resend-otp',       authLimiter,                                  asyncHandler(resendOTP));
router.post('/login',            authLimiter, rules.login,           validate, asyncHandler(login));
router.post('/google',           authLimiter,                                  asyncHandler(googleAuth));
router.post('/refresh',                       rules.refreshToken,    validate, asyncHandler(refresh));
router.post('/logout',           authenticate,                                 asyncHandler(logout));
router.post('/forgot-password',  authLimiter, rules.passwordReset,   validate, asyncHandler(forgotPassword));
router.post('/reset-password',   authLimiter, rules.newPassword,     validate, asyncHandler(resetPassword));
router.get('/me',                authenticate,                                 asyncHandler(getMe));

module.exports = router;

// ── DEV ONLY: return current OTP so devs don't need the terminal ──
router.get('/dev-otp', asyncHandler(async (req, res) => {
  if (process.env.NODE_ENV === 'production') return res.status(404).json({ success: false });
  const User = require('../models/User');
  const { userId } = req.query;
  if (!userId) return res.status(400).json({ success: false, message: 'userId required' });
  const user = await User.findById(userId).select('+otp +otpExpires');
  if (!user || !user.otp) return res.json({ success: false, message: 'No OTP — try resending' });
  if (user.otpExpires && new Date() > user.otpExpires) return res.json({ success: false, message: 'OTP expired — click Resend' });
  res.json({ success: true, data: { otp: user.otp } });
}));
