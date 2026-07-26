const mongoose = require('mongoose');

// ── Beneficiary sub-schema ──
const beneficiarySchema = new mongoose.Schema({
  firstName:    { type: String, required: true },
  lastName:     { type: String, required: true },
  relationship: { type: String, required: true },
  allocationPct:{ type: Number, required: true, min: 0, max: 100 },
  dateOfBirth:  { type: Date },
  email:        { type: String },
  phone:        { type: String },
  isContingent: { type: Boolean, default: false }, // fallback if primary predeceases
}, { _id: true });

// ── Asset sub-schema ──
const assetSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['real_estate', 'bank_account', 'investment', 'business', 'digital_asset', 'vehicle', 'other'],
    required: true,
  },
  description:    { type: String, required: true },
  estimatedValue: { type: Number },
  currency:       { type: String, default: 'NGN' },
  ownershipType:  { type: String, enum: ['sole', 'joint', 'trust'] },
  location:       { type: String },
  // Real estate specific
  titleDocumentRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Document' },
  // Bank / investment specific
  institution:    { type: String },
  accountNumber:  { type: String },
  // Digital asset
  platform:       { type: String },
  // Vehicle
  make:    { type: String },
  model:   { type: String },
  regNo:   { type: String },
}, { _id: true });

// ── Executor sub-schema ──
const executorSchema = new mongoose.Schema({
  type: { type: String, enum: ['professional', 'personal'], required: true },
  // Personal executor fields
  firstName:    { type: String },
  lastName:     { type: String },
  relationship: { type: String },
  email:        { type: String },
  phone:        { type: String },
  address:      { type: String },
  // Professional executor = Green Courage itself
}, { _id: false });

// ── Version history ──
const versionSchema = new mongoose.Schema({
  version:     { type: Number, required: true },
  fileRef:     { type: mongoose.Schema.Types.ObjectId, ref: 'Document' },
  changedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  changeNote:  { type: String },
  createdAt:   { type: Date, default: Date.now },
}, { _id: true });

// ── Main Will schema ──
const willSchema = new mongoose.Schema({
  client:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  advisor:  { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  willType: {
    type: String,
    enum: ['simple_will', 'mirror_will', 'trust_will', 'living_will'],
    default: 'simple_will',
  },

  // ── Pipeline status ──
  status: {
    type: String,
    enum: ['draft', 'submitted', 'review', 'approved', 'awaiting_signature', 'executed', 'amended', 'revoked'],
    default: 'draft',
  },
  statusHistory: [{
    status:    { type: String },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note:      { type: String },
    at:        { type: Date, default: Date.now },
  }],

  // ── Content ──
  assets:        [assetSchema],
  beneficiaries: [beneficiarySchema],
  executor:      executorSchema,

  // ── Special instructions ──
  guardianForMinors: { type: String },
  funeralWishes:     { type: String },
  specificBequests:  { type: String },
  residualEstate:    { type: String },   // "rest of estate goes to..."

  // ── Declarations ──
  declarationAccuracy:    { type: Boolean, default: false },
  declarationLegal:       { type: Boolean, default: false },
  declarationNDPA:        { type: Boolean, default: false },
  declarationSignedAt:    { type: Date },

  // ── Signatures ──
  // Client's explicit approval of a drafted version, recorded before signing
  clientApprovedAt:       { type: Date },
  clientApprovedVersion:  { type: Number },
  clientSignedAt:         { type: Date },
  clientSignatureRef:     { type: String }, // e.g. DocuSign envelope ID
  witnesses: [{
    name:  { type: String, trim: true },
    phone: { type: String, trim: true },
  }],
  witnessOne:             { type: String },
  witnessTwo:             { type: String },
  witnessedAt:            { type: Date },
  advisorApprovedAt:      { type: Date },
  advisorApprovedBy:      { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  executedAt:             { type: Date },

  // ── Version control ──
  currentVersion: { type: Number, default: 1 },
  versions:       [versionSchema],

  // ── Flags ──
  isFlagged:   { type: Boolean, default: false },
  flagReason:  { type: String },
  flaggedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  flaggedAt:   { type: Date },

  // ── Notes ──
  adminNotes: [{ 
    note:      { type: String },
    addedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    addedAt:   { type: Date, default: Date.now },
  }],
  clientNotes: { type: String },

  // ── Review deadlines ──
  reviewDueDate: { type: Date },
  daysInCurrentStatus: { type: Number, default: 0 },

}, { timestamps: true, toJSON: { virtuals: true } });

// ── Virtuals ──
willSchema.virtual('isOverdue').get(function () {
  if (!this.reviewDueDate) return false;
  return new Date() > this.reviewDueDate && !['executed', 'revoked'].includes(this.status);
});

willSchema.virtual('totalEstimatedValue').get(function () {
  // Guard: queries may select() a subset of fields, leaving assets undefined
  return (this.assets || []).reduce((sum, a) => sum + (a.estimatedValue || 0), 0);
});

willSchema.virtual('totalAllocation').get(function () {
  return (this.beneficiaries || [])
    .filter(b => !b.isContingent)
    .reduce((sum, b) => sum + b.allocationPct, 0);
});

// ── Pre-save: no automatic statusHistory push ──
// statusHistory is managed explicitly in willController to include changedBy and notes.
// Auto-pushing here would create duplicate entries on every status change.
willSchema.pre('save', function (next) {
  next();
});

// ── Indexes ──
willSchema.index({ client: 1 });
willSchema.index({ status: 1 });
willSchema.index({ advisor: 1 });
willSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Will', willSchema);
