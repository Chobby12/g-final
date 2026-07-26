const mongoose = require('mongoose');

const propertySchema = new mongoose.Schema({
  // ── Identity ──
  title:       { type: String, required: true, trim: true, maxlength: 200 },
  slug:        { type: String, lowercase: true, trim: true },
  description: { type: String, required: true, maxlength: 3000 },

  // ── Classification ──
  type: {
    type: String,
    enum: ['residential', 'commercial', 'land', 'shortlet', 'industrial'],
    required: true,
  },
  listingType: {
    type: String,
    enum: ['sale', 'rent', 'shortlet', 'lease'],
    required: true,
  },
  propertySubType: {
    type: String,
    enum: ['flat', 'duplex', 'bungalow', 'terrace', 'detached', 'semi_detached',
           'mansion', 'studio', 'office', 'shop', 'warehouse', 'plot', 'farm', 'hotel', 'other'],
    default: 'other',
  },

  // ── Pricing ──
  price:         { type: Number, required: true, min: 0 },
  depositAmount: { type: Number, min: 0 },   // deposit/commitment fee via Paystack
  currency:      { type: String, default: 'NGN' },
  priceNegotiable: { type: Boolean, default: false },
  serviceCharge: { type: Number, default: 0 },    // annual service charge
  agencyFee:     { type: Number, default: 0 },    // agency fee %

  // ── Location ──
  location: {
    address:   { type: String },
    city:      { type: String, required: true },
    state:     { type: String, required: true },
    country:   { type: String, default: 'Nigeria' },
    lga:       { type: String },
    landmark:  { type: String },
    latitude:  { type: Number },
    longitude: { type: Number },
  },

  // ── Physical details ──
  bedrooms:   { type: Number, default: 0, min: 0 },
  bathrooms:  { type: Number, default: 0, min: 0 },
  toilets:    { type: Number, default: 0, min: 0 },
  floors:     { type: Number, default: 1, min: 1 },
  areaSqm:    { type: Number, min: 0 },
  plotSizeM2: { type: Number, min: 0 },
  yearBuilt:  { type: Number },
  furnished:  { type: String, enum: ['furnished', 'semi_furnished', 'unfurnished'], default: 'unfurnished' },
  parkingSpaces: { type: Number, default: 0 },

  // ── Amenities ──
  amenities: [{
    type: String,
    enum: ['swimming_pool', 'gym', 'security', 'gate', 'cctv', 'generator',
           'borehole', 'solar', 'garden', 'boys_quarters', 'carport',
           'air_conditioning', 'internet', 'elevator', 'balcony', 'study'],
  }],

  // ── Media ──
  images:    [{ type: String }],
  thumbnail: { type: String },
  videoUrl:  { type: String },
  virtualTourUrl: { type: String },

  // ── Status ──
  status:     { type: String, enum: ['available', 'sold', 'rented', 'reserved', 'off_market'], default: 'available' },
  isApproved: { type: Boolean, default: false },
  isActive:   { type: Boolean, default: true },
  isFeatured: { type: Boolean, default: false },

  // ── Contact ──
  seller:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  contactName: { type: String },
  contactPhone:{ type: String },
  contactEmail:{ type: String },

  // ── Analytics ──
  views:      { type: Number, default: 0 },
  inquiries:  { type: Number, default: 0 },

}, { timestamps: true, toJSON: { virtuals: true } });

// ── Virtuals ──
propertySchema.virtual('priceFormatted').get(function () {
  return `₦${Number(this.price).toLocaleString('en-NG')}`;
});

propertySchema.virtual('depositFormatted').get(function () {
  if (!this.depositAmount) return null;
  return `₦${Number(this.depositAmount).toLocaleString('en-NG')}`;
});

// ── Pre-save: slug ──
propertySchema.pre('save', function (next) {
  if (this.isModified('title')) {
    this.slug = this.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  next();
});

// ── Indexes ──
propertySchema.index({ 'location.state': 1, 'location.city': 1 });
propertySchema.index({ type: 1, listingType: 1 });
propertySchema.index({ isApproved: 1, isActive: 1, status: 1 });
propertySchema.index({ price: 1 });
propertySchema.index({ seller: 1 });
propertySchema.index({ title: 'text', description: 'text' });

module.exports = mongoose.model('Property', propertySchema);
