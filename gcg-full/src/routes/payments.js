const express = require('express');
const router  = express.Router();
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { initializePayment, verifyPayment, activateAccount, listBanks } = require('../controllers/paystackController');

// NOTE: /webhook is registered in server.js BEFORE express.json()
// to preserve the raw body for HMAC-SHA512 verification.

// Public
router.get('/banks', asyncHandler(listBanks));

// Authenticated
router.use(authenticate);
router.post('/initialize', asyncHandler(initializePayment));
router.post('/verify',     asyncHandler(verifyPayment));
router.post('/activate',   asyncHandler(activateAccount));

module.exports = router;
