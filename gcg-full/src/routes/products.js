const express = require('express');
const router  = express.Router();
const { authenticate, requireAdmin, requireVerified } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const {
  listProducts, getProduct, createProduct, updateProduct,
  deleteProduct, myProducts, addReview, pendingProducts,
} = require('../controllers/productController');

// ── Public listing ──
router.get('/', asyncHandler(listProducts));

// ── BUG-01 FIX: Named paths MUST come before /:id ──

router.get('/seller/mine',   authenticate, asyncHandler(myProducts));
router.get('/admin/pending', authenticate, requireAdmin, asyncHandler(pendingProducts));

// ── Public single-product (after named paths) ──
router.get('/:id', asyncHandler(getProduct));

// ── Authenticated write routes ──
router.use(authenticate);

router.post('/',            authenticate, requireVerified, asyncHandler(createProduct));
router.patch('/:id',        authenticate, asyncHandler(updateProduct));
router.delete('/:id',       authenticate, asyncHandler(deleteProduct));
router.post('/:id/reviews', authenticate, asyncHandler(addReview));

// ── Admin: approve / reject ──
router.patch('/:id/approve', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const Product = require('../models/Product');
  const { AppError } = require('../middleware/errorHandler');
  const { sendEmail, templates } = require('../services/emailService');
  const logger  = require('../utils/logger');

  const approve = req.body.approve !== false;
  const reason  = req.body.reason || '';

  const p = await Product.findByIdAndUpdate(
    req.params.id, { isApproved: approve }, { new: true }
  ).populate('seller', 'firstName email');
  if (!p) throw new AppError('Product not found', 404);

  if (p.seller?.email) {
    try {
      const baseUrl = process.env.CLIENT_URL || `http://localhost:${process.env.PORT||5000}`;
      const tpl = approve
        ? templates.listingApproved(p.seller.firstName, 'product', p.name, `${baseUrl}/shop/product/${p._id}`)
        : templates.listingRejected(p.seller.firstName, 'product', p.name, reason);
      await sendEmail({ to: p.seller.email, ...tpl });
    } catch (err) { logger.error('Product approval email failed:', err.message); }
  }

  res.json({ success: true, data: { product: p } });
}));

module.exports = router;
