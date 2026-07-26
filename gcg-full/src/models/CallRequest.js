const mongoose = require('mongoose');

const callRequestSchema = new mongoose.Schema({
  client:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  advisor:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // assigned advisor, if any

  preferredDate: { type: String, required: true }, // ISO date string e.g. '2026-07-15'
  preferredTime: { type: String, required: true }, // e.g. '14:00' or 'Morning (9am-12pm)'
  phone:         { type: String },                  // callback number
  topic:         { type: String, required: true },  // reason for the call
  notes:         { type: String },

  status: {
    type: String,
    enum: ['requested', 'confirmed', 'completed', 'cancelled'],
    default: 'requested',
    index: true,
  },
  scheduledFor: { type: Date }, // set by advisor when confirmed
}, { timestamps: true });

callRequestSchema.index({ client: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('CallRequest', callRequestSchema);
