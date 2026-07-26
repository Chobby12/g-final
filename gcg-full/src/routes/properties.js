const express = require('express');
const router  = express.Router();
const { authenticate, requireAdmin, requireVerified } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const {
  listProperties, getProperty, createProperty, updateProperty,
  deleteProperty, myProperties, pendingProperties, allProperties,
} = require('../controllers/propertyController');

// ── Public listing ──
router.get('/', asyncHandler(listProperties));

// ── BUG-02 FIX: Named paths MUST come before /:id ──
router.get('/seller/mine',   authenticate, asyncHandler(myProperties));
router.get('/admin/pending', authenticate, requireAdmin, asyncHandler(pendingProperties));
router.get('/admin/all',     authenticate, requireAdmin, asyncHandler(allProperties));

// ── Public single-property (after named paths) ──
router.get('/:id', asyncHandler(getProperty));

// ── Authenticated write routes ──
router.use(authenticate);

router.post('/',    authenticate, requireVerified, asyncHandler(createProperty));
router.patch('/:id',  authenticate, asyncHandler(updateProperty));
router.delete('/:id', authenticate, asyncHandler(deleteProperty));

// ── Admin: approve / reject ──
router.patch('/:id/approve', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const Property = require('../models/Property');
  const { AppError } = require('../middleware/errorHandler');
  const { sendEmail, templates } = require('../services/emailService');
  const logger   = require('../utils/logger');

  const approve = req.body.approve !== false;
  const reason  = req.body.reason || '';

  const p = await Property.findByIdAndUpdate(
    req.params.id, { isApproved: approve }, { new: true }
  ).populate('seller', 'firstName email');
  if (!p) throw new AppError('Property not found', 404);

  if (p.seller?.email) {
    try {
      const baseUrl = process.env.CLIENT_URL || `http://localhost:${process.env.PORT||5000}`;
      const tpl = approve
        ? templates.listingApproved(p.seller.firstName, 'property', p.title, `${baseUrl}/estate/property/${p._id}`)
        : templates.listingRejected(p.seller.firstName, 'property', p.title, reason);
      await sendEmail({ to: p.seller.email, ...tpl });
    } catch (err) { logger.error('Property approval email failed:', err.message); }
  }

  res.json({ success: true, data: { property: p } });
}));

module.exports = router;
