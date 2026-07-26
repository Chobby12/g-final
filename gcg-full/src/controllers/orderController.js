const { orderStatusUpdated } = require('../services/notificationService');
const Order    = require('../models/Order');
const Product  = require('../models/Product');
const Property = require('../models/Property');
const { AppError } = require('../middleware/errorHandler');
const { sendEmail, templates } = require('../services/emailService');
const logger = require('../utils/logger');

// ── Non-blocking email helper ──
const sendSafe = async (opts) => {
  try { await sendEmail(opts); }
  catch (err) { logger.error('Email send failed (non-blocking):', err.message); }
};

// ── POST /orders — create order (called after payment verified) ──
// ── Server-side payment verification: never trust a client-supplied reference ──
const { verifyTransaction } = require('./paystackController');
const _assertVerifiedPayment = async (reference, expectedNaira) => {
  let v;
  try { v = await verifyTransaction(reference); }
  catch (e) { throw new AppError('Payment verification unavailable — please try again', 502); }
  const ok = v?.status && v?.data?.status === 'success' && (v.data.amount || 0) >= Math.round(expectedNaira * 100);
  if (!ok) throw new AppError('Payment could not be verified for this order', 402);
  return v.data; // { amount, channel, paid_at, ... }
};

const createOrder = async (req, res) => {
  const { orderType, items, deliveryAddress, buyerNote, propertyId, paystackReference } = req.body;

  if (orderType === 'products') {
    if (!items || !items.length) throw new AppError('Order must have items', 400);

    // Re-validate prices from DB
    let subtotal = 0;
    const validatedItems = await Promise.all(items.map(async (item) => {
      const product = await Product.findById(item.productId);
      if (!product || !product.isApproved || !product.isActive) {
        throw new AppError(`Product "${item.name}" is unavailable`, 400);
      }
      if (product.stock < item.quantity) {
        throw new AppError(`Insufficient stock for "${product.name}"`, 400);
      }
      const unitPrice = product.discountPrice && product.discountPrice < product.price
        ? product.discountPrice : product.price;
      const total = unitPrice * item.quantity;
      subtotal += total;
      return { product: product._id, name: product.name, image: product.thumbnail, category: product.category, quantity: item.quantity, unitPrice, total };
    }));

    const deliveryFee = subtotal >= 50000 ? 0 : 1500;
    const total = subtotal + deliveryFee;

    // Verify the payment with Paystack before honoring it
    let payData = null;
    if (paystackReference) payData = await _assertVerifiedPayment(paystackReference, total);

    const order = await Order.create({
      buyer: req.user._id,
      orderType: 'products',
      items: validatedItems,
      subtotal,
      deliveryFee,
      total,
      deliveryAddress,
      buyerNote,
      paystackReference,
      status: paystackReference ? 'paid' : 'pending',
      statusHistory: [{ status: paystackReference ? 'paid' : 'pending', note: 'Order created' }],
      paidAt: paystackReference ? (payData?.paid_at ? new Date(payData.paid_at) : new Date()) : undefined,
      paymentChannel: payData?.channel,
    });

    // Reduce stock
    if (paystackReference) {
      await Promise.all(validatedItems.map(item =>
        Product.findByIdAndUpdate(item.product, {
          $inc: { stock: -item.quantity, totalSold: item.quantity }
        })
      ));

      // Send confirmation email — req.user is already populated by authenticate middleware
      if (req.user.email) {
        await sendSafe({
          to: req.user.email,
          ...templates.orderConfirmation(req.user.firstName, {
            orderNumber:     order.orderNumber,
            orderType:       'products',
            items:           validatedItems,
            total:           order.total,
            deliveryAddress: order.deliveryAddress,
          }),
        });
      }
    }

    return res.status(201).json({ success: true, data: { order } });
  }

  if (orderType === 'property_deposit') {
    if (!propertyId) throw new AppError('propertyId required', 400);

    const property = await Property.findById(propertyId);
    if (!property || !property.isApproved || !property.isActive) {
      throw new AppError('Property not found', 404);
    }

    const depositAmount = property.depositAmount || Math.round(property.price * 0.1);

    // Verify the deposit payment with Paystack before honoring it
    let payData = null;
    if (paystackReference) payData = await _assertVerifiedPayment(paystackReference, depositAmount);

    const order = await Order.create({
      buyer: req.user._id,
      seller: property.seller,
      orderType: 'property_deposit',
      property: property._id,
      propertyTitle: property.title,
      depositAmount,
      total: depositAmount,
      paystackReference,
      buyerNote,
      status: paystackReference ? 'paid' : 'pending',
      statusHistory: [{ status: paystackReference ? 'paid' : 'pending', note: 'Deposit initiated' }],
      paidAt: paystackReference ? (payData?.paid_at ? new Date(payData.paid_at) : new Date()) : undefined,
      paymentChannel: payData?.channel,
    });

    if (paystackReference) {
      await Property.findByIdAndUpdate(propertyId, { $inc: { inquiries: 1 } });

      // Send deposit confirmation — req.user already available from authenticate
      if (req.user.email) {
        await sendSafe({
          to: req.user.email,
          ...templates.propertyDepositReceived(
            req.user.firstName,
            property,
            depositAmount,
            order.orderNumber,
          ),
        });
      }
    }

    return res.status(201).json({ success: true, data: { order } });
  }

  throw new AppError('Invalid order type', 400);
};

// ── GET /orders — my orders ──
const listOrders = async (req, res) => {
  const { page = 1, limit = 10, status } = req.query;
  const filter = { buyer: req.user._id };
  if (status) filter.status = status;

  // Admin sees all
  if (['admin','super_admin'].includes(req.user.role)) delete filter.buyer;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate('buyer', 'firstName lastName email')
      .populate('property', 'title thumbnail location')
      .sort('-createdAt')
      .skip((+page-1)*+limit)
      .limit(+limit),
    Order.countDocuments(filter),
  ]);

  res.json({ success: true, data: { orders, total, page: +page, pages: Math.ceil(total/+limit) } });
};

// ── GET /orders/:id ──
const getOrder = async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('buyer', 'firstName lastName email phone')
    .populate('property', 'title thumbnail location price');

  if (!order) throw new AppError('Order not found', 404);

  if (!['admin','super_admin'].includes(req.user.role) &&
      !order.buyer._id.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  res.json({ success: true, data: { order } });
};

// ── PATCH /orders/:id/status — admin updates order status ──
const updateOrderStatus = async (req, res) => {
  const { status, note } = req.body;
  const order = await Order.findById(req.params.id)
    .populate('buyer', 'firstName email');
  if (!order) throw new AppError('Order not found', 404);

  order.status = status;
  order.statusHistory.push({ status, note, changedBy: req.user._id });
  await order.save();

  // Send status update email to buyer (non-blocking)
  if (order.buyer?.email) {
    await sendSafe({
      to: order.buyer.email,
      ...templates.orderStatusUpdate(
        order.buyer.firstName,
        { orderNumber: order.orderNumber },
        status,
        note,
      ),
    });
  }

  if(order.buyer?._id) await orderStatusUpdated(order.buyer._id||order.buyer, status, order.orderNumber, order._id);
  res.json({ success: true, data: { order } });
};

// ── GET /orders/stats — admin stats ──
const orderStats = async (req, res) => {
  const [totalRevenue, byStatus, recentOrders] = await Promise.all([
    Order.aggregate([
      { $match: { status: { $in: ['paid','confirmed','shipped','delivered'] } } },
      { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }
    ]),
    Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Order.find().sort('-createdAt').limit(5).populate('buyer', 'firstName lastName'),
  ]);

  res.json({
    success: true,
    data: {
      totalRevenue: totalRevenue[0]?.total || 0,
      totalOrders: totalRevenue[0]?.count || 0,
      byStatus: byStatus.reduce((a,i) => ({ ...a, [i._id]: i.count }), {}),
      recentOrders,
    }
  });
};

module.exports = { createOrder, listOrders, getOrder, updateOrderStatus, orderStats };
