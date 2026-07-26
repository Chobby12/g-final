const mongoose = require('mongoose');

const documentSchema = new mongoose.Schema({
  client:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  will:    { type: mongoose.Schema.Types.ObjectId, ref: 'Will' },

  // ── File info ──
  originalName: { type: String, required: true },
  storedName:   { type: String, required: true },   // Cloudinary public_id
  mimeType:     { type: String, required: true },
  sizeBytes:    { type: Number, required: true },

  // ── Cloudinary storage ──
  cloudinaryPublicId: { type: String, required: true, select: false }, // for deletion
  cloudinaryUrl:      { type: String, required: true },                // CDN URL for download/view
  cloudinaryResourceType: { type: String, default: 'raw' },            // image | raw | video (for signed URLs)

  // ── Classification ──
  category: {
    type: String,
    enum: ['identity', 'property', 'financial', 'marriage_family', 'corporate', 'will_draft', 'will_final', 'other'],
    required: true,
  },
  subCategory: { type: String },   // e.g. 'national_id', 'certificate_of_occupancy'
  description: { type: String },

  // ── Review state ──
  status: {
    type: String,
    enum: ['pending', 'under_review', 'verified', 'rejected', 'flagged'],
    default: 'pending',
  },
  reviewedBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt:  { type: Date },
  reviewNote:  { type: String },

  // ── Version control ──
  version:       { type: Number, default: 1 },
  previousVersions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Document' }],
  replacedBy:    { type: mongoose.Schema.Types.ObjectId, ref: 'Document' },

  // ── Security ──
  isEncrypted:  { type: Boolean, default: true },
  virusScanned: { type: Boolean, default: false },
  virusScanAt:  { type: Date },
  checksum:     { type: String },  // sha256 of file content

  // ── Access log ──
  accessLog: [{
    accessedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    accessedAt: { type: Date, default: Date.now },
    action:     { type: String, enum: ['view', 'download', 'verify', 'flag', 'delete'] },
    ip:         { type: String },
  }],

  // ── Upload metadata ──
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  uploadIp:   { type: String },

  isDeleted:  { type: Boolean, default: false },
  deletedAt:  { type: Date },

}, { timestamps: true, toJSON: { virtuals: true } });

documentSchema.virtual('sizeKB').get(function () {
  return (this.sizeBytes / 1024).toFixed(1);
});

documentSchema.virtual('sizeMB').get(function () {
  return (this.sizeBytes / (1024 * 1024)).toFixed(2);
});

documentSchema.index({ client: 1 });
documentSchema.index({ will: 1 });
documentSchema.index({ category: 1 });
documentSchema.index({ status: 1 });

module.exports = mongoose.model('Document', documentSchema);
