const { paymentConfirmed } = require('../services/notificationService');
const https  = require('https');
const Order  = require('../models/Order');
const { AppError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');

const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;

// ── Helper: call Paystack API ──
function paystackRequest(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const options = {
      hostname: 'api.paystack.co',
      port: 443,
      path,
      method,
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET}`,
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    };
    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(raw)); }
        catch (e) { reject(new Error('Invalid Paystack response')); }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// ── POST /api/v1/payments/initialize ──
// Body: { amount (NGN), email, orderType, metadata }
const initializePayment = async (req, res) => {
  const { amount, email, orderType, metadata = {}, callbackUrl } = req.body;

  if (!amount || amount <= 0) throw new AppError('Invalid amount', 400);
  if (!email)                  throw new AppError('Email required', 400);

  // Paystack expects amount in kobo (×100)
  const amountKobo = Math.round(amount * 100);

  const payload = {
    amount: amountKobo,
    email,
    currency: 'NGN',
    metadata: {
      ...metadata,
      userId: req.user._id.toString(),
      orderType,
      custom_fields: [
        { display_name: 'Customer', variable_name: 'customer', value: `${req.user.firstName} ${req.user.lastName}` },
        { display_name: 'Order Type', variable_name: 'order_type', value: orderType },
      ],
    },
    ...(callbackUrl ? { callback_url: callbackUrl } : {}),
  };

  const result = await paystackRequest('POST', '/transaction/initialize', payload);

  if (!result.status) {
    logger.error('Paystack init failed:', result);
    throw new AppError(result.message || 'Payment initialization failed', 502);
  }

  res.json({
    success: true,
    data: {
      authorizationUrl: result.data.authorization_url,
      accessCode:       result.data.access_code,
      reference:        result.data.reference,
    },
  });
};

// ── POST /api/v1/payments/verify ──
// Body: { reference }
const verifyPayment = async (req, res) => {
  const { reference } = req.body;
  if (!reference) throw new AppError('Reference required', 400);

  const result = await paystackRequest('GET', `/transaction/verify/${encodeURIComponent(reference)}`);

  if (!result.status || result.data.status !== 'success') {
    throw new AppError('Payment not successful', 402);
  }

  const pd = result.data;
  logger.info(`Payment verified: ref=${reference} amount=₦${pd.amount / 100} channel=${pd.channel}`);

  res.json({
    success: true,
    data: {
      reference:   pd.reference,
      amount:      pd.amount / 100,       // back to NGN
      channel:     pd.channel,
      paidAt:      pd.paid_at,
      customerEmail: pd.customer.email,
      metadata:    pd.metadata,
    },
  });
};

// ── POST /api/v1/payments/webhook ──
// IMPORTANT: This route is registered BEFORE express.json() in server.js
// so req.body is a raw Buffer containing the original request bytes.
// We use that raw string for HMAC verification (JSON.stringify on a parsed
// object does NOT guarantee the same byte sequence as the original).
const webhook = async (req, res) => {
  // req.body is a Buffer (express.raw middleware)
  // req.body MUST be a raw Buffer — this route is registered before express.json()
  if (!Buffer.isBuffer(req.body)) {
    logger.error('Webhook: received parsed body — check middleware order');
    return res.status(400).send('Bad Request');
  }
  const rawBody = req.body.toString('utf8');

  const hash = require('crypto')
    .createHmac('sha512', PAYSTACK_SECRET)
    .update(rawBody)
    .digest('hex');

  if (hash !== req.headers['x-paystack-signature']) {
    return res.status(401).send('Unauthorized');
  }

  // Parse the event from the raw string
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).send('Invalid JSON');
  }

  res.sendStatus(200); // acknowledge immediately

  if (event.event === 'charge.success') {
    const ref = event.data.reference;
    try {
      const order = await Order.findOne({ paystackReference: ref, status: 'pending' });
      if (order) {
        order.status = 'paid';
        order.paidAt = new Date(event.data.paid_at);
        order.paymentChannel = event.data.channel;
        order.statusHistory.push({ status: 'paid', note: 'Payment confirmed via webhook' });
        await order.save();
        logger.info(`Webhook: order ${order.orderNumber} marked paid`);
      }
    } catch (err) {
      logger.error('Webhook order update error:', err);
    }
  }
};

// ── GET /api/v1/payments/banks ──
const listBanks = async (req, res) => {
  const result = await paystackRequest('GET', '/bank?currency=NGN');
  res.json({ success: true, data: { banks: result.data || [] } });
};

// ── POST /api/v1/payments/activate ──
// Verifies the ₦10,000 annual subscription payment and grants 1 year of access.
const activateAccount = async (req, res) => {
  const { reference } = req.body;
  if (!reference) throw new AppError('Reference required', 400);

  const result = await paystackRequest('GET', `/transaction/verify/${encodeURIComponent(reference)}`);

  if (!result.status || result.data.status !== 'success') {
    throw new AppError('Payment not successful. Please try again.', 402);
  }

  const amountPaid = result.data.amount / 100; // kobo → NGN
  if (amountPaid < 9900) { // allow small Paystack rounding (₦9,900 minimum)
    throw new AppError(`Insufficient payment: ₦${amountPaid}. Required: ₦10,000.`, 402);
  }

  const User = require('../models/User');
  const paidAt = new Date(result.data.paid_at || Date.now());
  const subscriptionExpiry = new Date(paidAt);
  subscriptionExpiry.setFullYear(subscriptionExpiry.getFullYear() + 1); // +1 year

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { hasPaid: true, paidAt, subscriptionExpiry, accessFeeReference: reference },
    { new: true }
  );

  logger.info(`Subscription paid: ${user.email} ref=${reference} amount=₦${amountPaid} expires=${subscriptionExpiry.toISOString()}`);
  await paymentConfirmed(req.user._id, amountPaid);

  res.json({
    success: true,
    message: 'Payment confirmed. Your annual subscription is now active.',
    data: {
      hasPaid: true,
      subscriptionExpiry: user.subscriptionExpiry,
      paidAt: user.paidAt,
    },
  });
};

// Server-side transaction check for other controllers (orders etc.)
const verifyTransaction = (reference) =>
  paystackRequest('GET', `/transaction/verify/${encodeURIComponent(reference)}`);

module.exports = { initializePayment, verifyPayment, activateAccount, webhook, listBanks, verifyTransaction };
