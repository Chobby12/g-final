const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema({
  buyer:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  rating:  { type: Number, min: 1, max: 5, required: true },
  comment: { type: String, trim: true, maxlength: 500 },
  createdAt:{ type: Date, default: Date.now },
}, { _id: true });

const productSchema = new mongoose.Schema({
  // ── Identity ──
  name:         { type: String, required: true, trim: true, maxlength: 200 },
  slug:         { type: String, lowercase: true, trim: true },
  description:  { type: String, required: true, maxlength: 2000 },
  shortDesc:    { type: String, maxlength: 300 },

  // ── Classification ──
  category: {
    type: String,
    enum: ['otc', 'prescription', 'supplement', 'herbal', 'cosmetic', 'device', 'baby_care', 'sexual_health'],
    required: true,
  },
  tags:     [{ type: String, trim: true }],

  // ── Pricing ──
  price:         { type: Number, required: true, min: 0 },
  discountPrice: { type: Number, min: 0 },
  currency:      { type: String, default: 'NGN' },

  // ── Inventory ──
  stock:        { type: Number, required: true, min: 0, default: 0 },
  unit:         { type: String, enum: ['tablets', 'capsules', 'ml', 'mg', 'pieces', 'sachets', 'tubes', 'bottles', 'packs'], default: 'pieces' },
  minOrderQty:  { type: Number, default: 1, min: 1 },
  maxOrderQty:  { type: Number, default: 10, min: 1 },

  // ── Pharmaceutical details ──
  dosage:         { type: String },
  manufacturer:   { type: String },
  countryOfOrigin:{ type: String },
  nafdacNo:       { type: String },         // NAFDAC registration number
  prescription:   { type: Boolean, default: false },
  sideEffects:    { type: String },
  ingredients:    { type: String },
  expiryDate:     { type: Date },
  batchNumber:    { type: String },

  // ── Media ──
  images: [{ type: String }],   // URLs / paths
  thumbnail: { type: String },

  // ── Status ──
  isApproved:  { type: Boolean, default: false },
  isActive:    { type: Boolean, default: true },
  isFeatured:  { type: Boolean, default: false },
  isPrescriptionRequired: { type: Boolean, default: false },

  // ── Ratings ──
  reviews:     [reviewSchema],
  avgRating:   { type: Number, default: 0, min: 0, max: 5 },
  reviewCount: { type: Number, default: 0 },

  // ── Seller ──
  seller:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

  // ── Sales ──
  totalSold: { type: Number, default: 0 },

}, { timestamps: true, toJSON: { virtuals: true } });

// ── Virtuals ──
productSchema.virtual('effectivePrice').get(function () {
  return this.discountPrice && this.discountPrice < this.price
    ? this.discountPrice : this.price;
});

productSchema.virtual('discountPct').get(function () {
  if (!this.discountPrice || this.discountPrice >= this.price) return 0;
  return Math.round(((this.price - this.discountPrice) / this.price) * 100);
});

productSchema.virtual('inStock').get(function () {
  return this.stock > 0;
});

// ── Pre-save: generate slug ──
productSchema.pre('save', function (next) {
  if (this.isModified('name')) {
    this.slug = this.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  next();
});

// ── Indexes ──
productSchema.index({ category: 1 });
productSchema.index({ isApproved: 1, isActive: 1 });
productSchema.index({ seller: 1 });
productSchema.index({ price: 1 });
productSchema.index({ name: 'text', description: 'text', tags: 'text' });

module.exports = mongoose.model('Product', productSchema);
