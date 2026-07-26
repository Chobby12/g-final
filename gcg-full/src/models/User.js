const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  // ── Identity ──
  clientId: {
    type: String,
    unique: true,
    sparse: true,   // nulls are excluded from the unique index — admins have no clientId
    // auto-generated: GCG-YYYY-NNNN (clients only)
  },
  firstName:  { type: String, required: true, trim: true },
  lastName:   { type: String, required: true, trim: true },
  email:      { type: String, required: true, unique: true, lowercase: true, trim: true },
  // phone & password are required for local signups only — Google Sign-In provides neither
  phone:      { type: String, required: function () { return this.authProvider !== 'google'; }, trim: true },
  password:   { type: String, required: function () { return this.authProvider !== 'google'; }, minlength: 8, select: false },

  // ── Auth provider ──
  authProvider: { type: String, enum: ['local', 'google'], default: 'local' },
  googleId:     { type: String, select: false }, // Google 'sub' claim — stable unique ID

  // ── Role ──
  role: {
    type: String,
    enum: ['client', 'admin', 'super_admin'],
    default: 'client',
  },

  // ── Account state ──
  isVerified:   { type: Boolean, default: false },   // email/phone OTP verified
  isActive:     { type: Boolean, default: true },
  isSuspended:  { type: Boolean, default: false },

  // ── Annual subscription (₦10,000/year) ──
  hasPaid:            { type: Boolean, default: false },   // subscription currently active
  subscriptionExpiry: { type: Date },                       // 1 year from last payment
  paidAt:             { type: Date },                       // date of last payment
  accessFeeReference: { type: String },                     // Paystack transaction reference
  suspendedAt:  { type: Date },
  suspendReason:{ type: String },

  // ── KYC state ──
  kycStatus: {
    type: String,
    enum: ['not_started', 'pending', 'verified', 'flagged', 'rejected'],
    default: 'not_started',
  },
  kycFlaggedReason: { type: String },
  kycVerifiedAt:    { type: Date },
  kycVerifiedBy:    { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  // ── Personal info (filled in onboarding wizard) ──
  profile: {
    dateOfBirth:   { type: Date },
    nationalId:    { type: String },         // stored encrypted in prod
    nationality:   { type: String },
    maritalStatus: { type: String, enum: ['single','married','divorced','widowed'] },
    address: {
      street:  { type: String },
      city:    { type: String },
      state:   { type: String },
      country: { type: String },
      postcode:{ type: String },
    },
    dependents: { type: Number, default: 0 },
    children:   { type: Number, default: 0 },
  },

  // ── Assigned advisor ──
  assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  // ── Service / subscription ──
  serviceType: {
    type: String,
    enum: ['will', 'trust_will', 'diaspora_estate', 'corporate_legacy', 'estate_advisory', 'executor_services'],
    default: 'will',
  },
  subscriptionTier: {
    type: String,
    enum: ['standard', 'premium', 'enterprise'],
    default: 'standard',
  },

  // ── Onboarding progress ──
  onboardingStep: { type: Number, default: 1, min: 1, max: 5 },
  onboardingComplete: { type: Boolean, default: false },

  // ── Auth tokens ──
  refreshTokens: [{ type: String, select: false }],
  passwordResetToken:   { type: String, select: false },
  passwordResetExpires: { type: Date, select: false },

  // ── OTP ──
  otp:        { type: String, select: false },
  otpExpires: { type: Date, select: false },
  otpPurpose: { type: String, enum: ['verify', 'login', 'reset'], select: false },

  // ── Audit ──
  lastLogin: { type: Date },
  loginCount: { type: Number, default: 0 },
  lastIp:    { type: String },

}, { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } });

// ── Virtuals ──
userSchema.virtual('fullName').get(function () {
  return `${this.firstName} ${this.lastName}`;
});

// ── Pre-save hooks ──
userSchema.pre('save', async function (next) {
  // Hash password
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 12);
  }
  // Auto-generate client ID
  if (this.isNew && this.role === 'client' && !this.clientId) {
    const year = new Date().getFullYear();
    const count = await mongoose.model('User').countDocuments({ role: 'client' });
    this.clientId = `GCG-${year}-${String(count + 1).padStart(4, '0')}`;
  }
  next();
});

// ── Methods ──
userSchema.methods.comparePassword = async function (candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.generateOTP = function (purpose = 'verify') {
  const length = parseInt(process.env.OTP_LENGTH) || 6;
  const otp = Array.from({ length }, () => Math.floor(Math.random() * 10)).join('');
  const expiresMin = parseInt(process.env.OTP_EXPIRES_MINUTES) || 10;
  this.otp = otp;
  this.otpExpires = new Date(Date.now() + expiresMin * 60 * 1000);
  this.otpPurpose = purpose;
  return otp;
};

userSchema.methods.verifyOTP = function (candidate, purpose) {
  if (!this.otp || !this.otpExpires) return { valid: false, reason: 'No OTP set' };
  if (this.otpPurpose !== purpose)   return { valid: false, reason: 'OTP purpose mismatch' };
  if (new Date() > this.otpExpires)  return { valid: false, reason: 'OTP expired' };
  if (this.otp !== candidate)        return { valid: false, reason: 'Invalid OTP' };
  return { valid: true };
};

userSchema.methods.clearOTP = function () {
  this.otp = undefined;
  this.otpExpires = undefined;
  this.otpPurpose = undefined;
};

// ── Indexes ──
// Note: email and clientId are already indexed via unique:true on the field definition
userSchema.index({ kycStatus: 1 });
userSchema.index({ assignedAdvisor: 1 });
userSchema.index({ createdAt: -1 });

module.exports = mongoose.model('User', userSchema);
