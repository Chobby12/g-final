const mongoose = require('mongoose');

const auditSchema = new mongoose.Schema({
  // Who
  actor:     { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  actorRole: { type: String },
  actorIp:   { type: String },

  // What
  action: {
    type: String,
    required: true,
    enum: [
      // Auth
      'user.register', 'user.login', 'user.logout', 'user.otp_verify',
      'user.password_reset', 'user.password_change',
      // KYC
      'kyc.submitted', 'kyc.verified', 'kyc.flagged', 'kyc.rejected',
      // Will
      'will.created', 'will.updated', 'will.status_changed',
      'will.approved', 'will.executed', 'will.flagged',
      // Document
      'document.uploaded', 'document.verified', 'document.downloaded',
      'document.flagged', 'document.deleted',
      // Invoice
      'invoice.created', 'invoice.paid', 'invoice.overdue',
      // Admin
      'admin.client_suspended', 'admin.client_reinstated',
      'admin.advisor_assigned', 'admin.note_added',
      // System
      'system.error',
    ],
  },

  // On what
  resourceType: { type: String, enum: ['user', 'will', 'document', 'invoice', 'system'] },
  resourceId:   { type: mongoose.Schema.Types.ObjectId },

  // Details
  description: { type: String },
  meta:        { type: mongoose.Schema.Types.Mixed },   // any extra JSON

  // Outcome
  success: { type: Boolean, default: true },
  errorMessage: { type: String },

}, { timestamps: true });

// TTL: keep audit logs for 7 years (regulatory requirement)
auditSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 * 7 });
auditSchema.index({ actor: 1 });
auditSchema.index({ action: 1 });
auditSchema.index({ resourceId: 1 });

module.exports = mongoose.model('Audit', auditSchema);
