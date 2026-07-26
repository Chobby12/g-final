const express = require('express');
const router = express.Router();
const { listClients, getClient, updateProfile, updateKYC, suspendClient, assignAdvisor, getAdminStats, listAdvisors } = require('../controllers/clientController');
const { authenticate, requireAdmin, requireVerified, ownsResource } = require('../middleware/auth');
const { validate, rules } = require('../middleware/validate');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { body } = require('express-validator');
const User = require('../models/User');

// ── Admin stats ──
router.get('/admin/stats',    authenticate, requireAdmin, asyncHandler(getAdminStats));
router.get('/advisors',       authenticate, requireAdmin, asyncHandler(listAdvisors));

// ── Client list (admin only) ──
router.get('/',               authenticate, requireAdmin, rules.pagination, validate, asyncHandler(listClients));

// ── Client self-service ──
router.patch('/me/profile',   authenticate, requireVerified, rules.personalInfo, validate, asyncHandler(updateProfile));
router.patch('/me/password',  authenticate, requireVerified, asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) throw new AppError('Both current and new password are required', 400);
  if (newPassword.length < 8) throw new AppError('New password must be at least 8 characters', 400);
  const user = await User.findById(req.user._id).select('+password');
  const valid = await user.comparePassword(currentPassword);
  if (!valid) throw new AppError('Current password is incorrect', 401);
  user.password = newPassword;
  user.refreshTokens = []; // invalidate all sessions
  await user.save();
  res.json({ success: true, message: 'Password updated. Please log in again.' });
}));

// ── Single client (admin or self) ──
router.get('/:id',            authenticate, asyncHandler(getClient));

// ── Admin-only mutations ──
router.patch('/:id/kyc',      authenticate, requireAdmin, rules.kycAction, validate, asyncHandler(updateKYC));
router.patch('/:id/suspend',  authenticate, requireAdmin,
  [body('suspend').isBoolean().withMessage('suspend must be boolean'), body('reason').optional().trim()],
  validate, asyncHandler(suspendClient));
router.patch('/:id/advisor',  authenticate, requireAdmin,
  [body('advisorId').isMongoId().withMessage('Valid advisorId required')],
  validate, asyncHandler(assignAdvisor));

module.exports = router;
