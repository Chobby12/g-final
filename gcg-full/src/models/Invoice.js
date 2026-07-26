const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema({
  invoiceNumber: { type: String, unique: true }, // INV-YYYY-NNNN

  client:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  will:    { type: mongoose.Schema.Types.ObjectId, ref: 'Will' },

  // ── Line items ──
  lineItems: [{
    description: { type: String, required: true },
    quantity:    { type: Number, default: 1 },
    unitPrice:   { type: Number, required: true },
    total:       { type: Number, required: true },
  }],

  subtotal: { type: Number, required: true },
  vatPct:   { type: Number, default: 7.5 },
  vatAmount:{ type: Number },
  total:    { type: Number, required: true },
  currency: { type: String, default: 'NGN' },

  // ── Status ──
  status: {
    type: String,
    enum: ['draft', 'sent', 'pending', 'paid', 'overdue', 'cancelled', 'refunded'],
    default: 'pending',
  },

  issuedAt:    { type: Date, default: Date.now },
  dueDate:     { type: Date, required: true },
  paidAt:      { type: Date },
  cancelledAt: { type: Date },

  // ── Payment ──
  paymentMethod:    { type: String, enum: ['bank_transfer', 'card', 'ussd', 'paystack', 'flutterwave', 'manual'] },
  paymentReference: { type: String },
  paymentGatewayId: { type: String },
  paymentNote:      { type: String },

  // ── Reminders ──
  remindersSent: { type: Number, default: 0 },
  lastReminderAt:{ type: Date },

  // ── Admin ──
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  notes:     { type: String },

}, { timestamps: true, toJSON: { virtuals: true } });

invoiceSchema.virtual('isOverdue').get(function () {
  return !['paid', 'cancelled', 'refunded'].includes(this.status) && new Date() > this.dueDate;
});

invoiceSchema.pre('save', async function (next) {
  if (this.isNew && !this.invoiceNumber) {
    const year = new Date().getFullYear();
    const count = await mongoose.model('Invoice').countDocuments();
    this.invoiceNumber = `INV-${year}-${String(count + 1).padStart(4, '0')}`;
    this.vatAmount = +(this.subtotal * (this.vatPct / 100)).toFixed(2);
  }
  next();
});

invoiceSchema.index({ client: 1 });
invoiceSchema.index({ status: 1 });
invoiceSchema.index({ dueDate: 1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
