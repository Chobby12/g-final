const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema({
  product:   { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  name:      { type: String, required: true },
  image:     { type: String },
  category:  { type: String },
  quantity:  { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  total:     { type: Number, required: true, min: 0 },
}, { _id: true });

const orderSchema = new mongoose.Schema({
  // ── Reference ──
  orderNumber: { type: String, unique: true },

  // ── Parties ──
  buyer:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  // ── Order type ──
  orderType: {
    type: String,
    enum: ['products', 'property_deposit'],
    required: true,
  },

  // ── Product order fields ──
  items:       [orderItemSchema],
  subtotal:    { type: Number, default: 0 },
  deliveryFee: { type: Number, default: 0 },

  // ── Property deposit fields ──
  property:      { type: mongoose.Schema.Types.ObjectId, ref: 'Property' },
  propertyTitle: { type: String },
  depositAmount: { type: Number },

  // ── Total ──
  total:    { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'NGN' },

  // ── Delivery (products) ──
  deliveryAddress: {
    name:    { type: String },
    phone:   { type: String },
    address: { type: String },
    city:    { type: String },
    state:   { type: String },
  },

  // ── Status ──
  status: {
    type: String,
    enum: ['pending', 'paid', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'],
    default: 'pending',
  },
  statusHistory: [{
    status:    { type: String },
    note:      { type: String },
    at:        { type: Date, default: Date.now },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  }],

  // ── Payment ──
  paystackReference: { type: String },
  paystackAccessCode:{ type: String },
  paidAt:            { type: Date },
  paymentChannel:    { type: String },  // card, bank_transfer, ussd etc.
  paymentData:       { type: mongoose.Schema.Types.Mixed },

  // ── Notes ──
  buyerNote:   { type: String },
  adminNote:   { type: String },

}, { timestamps: true, toJSON: { virtuals: true } });

// ── Auto-generate order number ──
orderSchema.pre('save', async function (next) {
  if (this.isNew && !this.orderNumber) {
    const year  = new Date().getFullYear();
    const count = await mongoose.model('Order').countDocuments();
    this.orderNumber = `GCG-ORD-${year}-${String(count + 1).padStart(5, '0')}`;
  }
  next();
});

// ── Indexes ──
// Note: orderNumber is already indexed via unique:true on the field definition
orderSchema.index({ buyer: 1 });
orderSchema.index({ status: 1 });
orderSchema.index({ paystackReference: 1 });
orderSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Order', orderSchema);
