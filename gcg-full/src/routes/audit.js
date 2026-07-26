const express = require('express');
const router = express.Router();
const Audit = require('../models/Audit');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

router.get('/', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { page = 1, limit = 50, action, actorId, resourceType, from, to } = req.query;

  const filter = {};
  if (action)       filter.action = action;
  if (actorId)      filter.actor  = actorId;
  if (resourceType) filter.resourceType = resourceType;
  if (from || to)   filter.createdAt = { ...(from && { $gte: new Date(from) }), ...(to && { $lte: new Date(to) }) };

  const [logs, total] = await Promise.all([
    Audit.find(filter)
      .populate('actor', 'firstName lastName email role')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(+limit),
    Audit.countDocuments(filter),
  ]);

  res.json({ success: true, data: { logs, total, page: +page, pages: Math.ceil(total / limit) } });
}));

module.exports = router;
