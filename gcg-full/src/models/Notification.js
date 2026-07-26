const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: {
    type: String, required: true,
    enum: ['will_status','document_reviewed','invoice_created','order_status',
           'payment_confirmed','kyc_approved','kyc_flagged','advisor_assigned','general'],
  },
  title:  { type: String, required: true },
  body:   { type: String, required: true },
  link:   { type: String },
  isRead: { type: Boolean, default: false, index: true },
  readAt: { type: Date },
  meta:   { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
module.exports = mongoose.model('Notification', notificationSchema);
