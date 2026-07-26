const express = require('express');
const router  = express.Router();
const Notification = require('../models/Notification');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

router.use(authenticate);

router.get('/', asyncHandler(async (req, res) => {
  const { unread } = req.query;
  const filter = { recipient: req.user._id };
  if(unread === 'true') filter.isRead = false;
  const [notifications, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt:-1 }).limit(40),
    Notification.countDocuments({ recipient: req.user._id, isRead: false }),
  ]);
  res.json({ success:true, data:{ notifications, unreadCount } });
}));

router.get('/count', asyncHandler(async (req, res) => {
  const count = await Notification.countDocuments({ recipient: req.user._id, isRead: false });
  res.json({ success:true, data:{ unreadCount: count } });
}));

router.patch('/read-all', asyncHandler(async (req, res) => {
  await Notification.updateMany({ recipient: req.user._id, isRead:false }, { isRead:true, readAt:new Date() });
  res.json({ success:true, message:'All notifications marked as read' });
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
  await Notification.findOneAndUpdate({ _id:req.params.id, recipient:req.user._id }, { isRead:true, readAt:new Date() });
  res.json({ success:true });
}));

module.exports = router;
