const express = require('express');
const router  = express.Router();
const { authenticate, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { createOrder, listOrders, getOrder, updateOrderStatus, orderStats } = require('../controllers/orderController');

router.use(authenticate);

router.post('/',                asyncHandler(createOrder));
router.get('/',                 asyncHandler(listOrders));
router.get('/stats',            requireAdmin, asyncHandler(orderStats));
router.get('/:id',              asyncHandler(getOrder));
router.patch('/:id/status',     requireAdmin, asyncHandler(updateOrderStatus));

module.exports = router;
