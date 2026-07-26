const express = require('express');
const router  = express.Router();
const CallRequest = require('../models/CallRequest');
const User = require('../models/User');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { notify } = require('../services/notificationService');

router.use(authenticate);

// ── POST /call-requests — client schedules a call ──
router.post('/', asyncHandler(async (req, res) => {
  const { preferredDate, preferredTime, phone, topic, notes } = req.body;

  if (!preferredDate || !preferredTime || !topic) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a preferred date, time, and topic for your call.',
    });
  }

  // Attach the client's assigned advisor if they have one
  const client = await User.findById(req.user._id).select('assignedAdvisor firstName lastName');

  const callRequest = await CallRequest.create({
    client:  req.user._id,
    advisor: client?.assignedAdvisor || undefined,
    preferredDate,
    preferredTime,
    phone:   phone || undefined,
    topic,
    notes:   notes || undefined,
  });

  // Notify the assigned advisor (if any)
  if (client?.assignedAdvisor) {
    await notify({
      recipient: client.assignedAdvisor,
      type: 'general',
      title: 'New call request',
      body: `${client.firstName} ${client.lastName} requested a call on ${preferredDate} (${preferredTime}).`,
      link: '/admin/clients',
      meta: { callRequestId: callRequest._id },
    });
  }

  res.status(201).json({
    success: true,
    message: 'Your call request has been received. Your advisor will confirm a time shortly.',
    data: { callRequest },
  });
}));

// ── GET /call-requests/mine — client views their own requests ──
router.get('/mine', asyncHandler(async (req, res) => {
  const requests = await CallRequest.find({ client: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: { requests } });
}));

// ── GET /call-requests — admin views all (optionally filter by status) ──
router.get('/', requireAdmin, asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const requests = await CallRequest.find(filter)
    .populate('client', 'firstName lastName email clientId')
    .populate('advisor', 'firstName lastName')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: { requests } });
}));

// ── PATCH /call-requests/:id — admin confirms/updates ──
router.patch('/:id', requireAdmin, asyncHandler(async (req, res) => {
  const { status, scheduledFor } = req.body;
  const callRequest = await CallRequest.findById(req.params.id);
  if (!callRequest) {
    return res.status(404).json({ success: false, message: 'Call request not found' });
  }
  if (status) callRequest.status = status;
  if (scheduledFor) callRequest.scheduledFor = new Date(scheduledFor);
  await callRequest.save();

  // Notify the client of the update
  if (status === 'confirmed') {
    await notify({
      recipient: callRequest.client,
      type: 'general',
      title: 'Call confirmed',
      body: `Your call has been confirmed${scheduledFor ? ' for ' + new Date(scheduledFor).toLocaleString('en-NG') : ''}.`,
      link: '/dashboard',
      meta: { callRequestId: callRequest._id },
    });
  }

  res.json({ success: true, data: { callRequest } });
}));

module.exports = router;
