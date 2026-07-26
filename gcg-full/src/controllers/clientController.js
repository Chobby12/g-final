const { kycUpdated, advisorAssigned } = require('../services/notificationService');
const { autoDraftWill } = require('../services/willDraftService');
const logger = require('../utils/logger');
const User = require('../models/User');
const Will = require('../models/Will');
const Document = require('../models/Document');
const Invoice = require('../models/Invoice');
const { logAuth } = require('../services/auditService');
const { sendEmail, templates } = require('../services/emailService');
const { AppError } = require('../middleware/errorHandler');
const { escapeRegex } = require('../middleware/sanitize');

const paginate = (query, page = 1, limit = 20) =>
  query.skip((page - 1) * limit).limit(+limit);

// ── GET /clients — admin: list all clients ──
const listClients = async (req, res) => {
  const { page = 1, limit = 20, search, kycStatus, advisorId, serviceType } = req.query;

  const filter = { role: 'client' };
  if (kycStatus)   filter.kycStatus   = kycStatus;
  if (advisorId)   filter.assignedAdvisor = advisorId;
  if (serviceType) filter.serviceType = serviceType;
  if (search) {
    filter.$or = [
      { firstName: { $regex: escapeRegex(search), $options: 'i' } },
      { lastName:  { $regex: escapeRegex(search), $options: 'i' } },
      { email:     { $regex: escapeRegex(search), $options: 'i' } },
      { clientId:  { $regex: escapeRegex(search), $options: 'i' } },
    ];
  }

  const [clients, total] = await Promise.all([
    paginate(
      User.find(filter)
        .populate('assignedAdvisor', 'firstName lastName email')
        .select('-password -refreshTokens -otp -otpExpires')
        .sort('-createdAt'),
      +page, +limit  // BUG-08 FIX: cast to numbers — req.query values are strings
    ),
    User.countDocuments(filter),
  ]);

  res.json({ success: true, data: { clients, total, page: +page, pages: Math.ceil(total / limit) } });
};

// ── GET /clients/:id — get single client profile (admin or self) ──
const getClient = async (req, res) => {
  const client = await User.findById(req.params.id)
    .populate('assignedAdvisor', 'firstName lastName email phone')
    .select('-password -refreshTokens -otp -otpExpires');

  if (!client || client.role !== 'client') throw new AppError('Client not found', 404);

  // BUG-04 FIX: clients can only view their own profile — not other clients' data
  if (req.user.role === 'client' && !client._id.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  // Pull associated data
  const [will, docs, invoices] = await Promise.all([
    Will.findOne({ client: client._id }).sort('-updatedAt').select('status currentVersion createdAt updatedAt willType'),
    Document.find({ client: client._id, isDeleted: false }).select('originalName category status createdAt sizeBytes'),
    Invoice.find({ client: client._id }).sort('-createdAt').select('invoiceNumber status total dueDate'),
  ]);

  res.json({ success: true, data: { client, will, documents: docs, invoices } });
};

// ── PATCH /clients/me/profile — client updates own profile (onboarding wizard) ──
const updateProfile = async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) throw new AppError('User not found', 404);

  // Allowed personal info fields
  const { firstName, lastName, phone, profile, serviceType } = req.body;
  if (firstName) user.firstName = firstName;
  if (lastName)  user.lastName  = lastName;
  if (phone)     user.phone     = phone;
  if (profile)   user.profile   = { ...user.profile, ...profile };
  if (serviceType) user.serviceType = serviceType;

  // Advance onboarding step
  if (req.body.stepCompleted) {
    user.onboardingStep = Math.max(user.onboardingStep, +req.body.stepCompleted + 1);
    if (user.onboardingStep > 5) {
      user.onboardingStep = 5;
      user.onboardingComplete = true;
    }
  }

  // BUG-05 FIX: set kycStatus BEFORE save so we only call save() once
  if (req.body.stepCompleted >= 2 && user.kycStatus === 'not_started') {
    user.kycStatus = 'pending';
  }

  await user.save();

  res.json({ success: true, data: { user: { ...user.toObject(), password: undefined } } });
};

// ── PATCH /clients/:id/kyc — admin: verify/flag KYC ──
const updateKYC = async (req, res) => {
  const { action, reason } = req.body; // action: 'verify'/'approve' | 'flag' | 'reject'

  const client = await User.findById(req.params.id);
  if (!client || client.role !== 'client') throw new AppError('Client not found', 404);

  const statusMap = { verify: 'verified', approve: 'verified', flag: 'flagged', reject: 'rejected' };
  client.kycStatus = statusMap[action];

  if (action === 'verify' || action === 'approve') {
    client.kycVerifiedAt = new Date();
    client.kycVerifiedBy = req.user._id;
  } else {
    client.kycFlaggedReason = reason;
    await sendEmail({ to: client.email, ...templates.kycRequired(client.firstName, reason) });
  }

  await client.save();

  // BUG-07 FIX: 'verify' + 'ed' = 'verifyed' (wrong). Map past-tense explicitly.
  const auditActionMap = { verify: 'verified', approve: 'verified', flag: 'flagged', reject: 'rejected' };
  await logAuth({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: `kyc.${auditActionMap[action] || action}`, resourceId: client._id, description: `KYC ${action} for ${client.email}. Reason: ${reason || 'N/A'}` });

  await kycUpdated(client._id, client.kycStatus);

  // ── Auto-draft the will once identity is verified ──
  // Uses the client's submitted questionnaire data to generate draft v1 so the
  // legal team has a working document and the client immediately sees progress.
  if (client.kycStatus === 'verified') {
    try { await autoDraftWill(client, req.user._id); }
    catch (e) { logger.error('Auto-draft failed (KYC approval unaffected): ' + e.message); }
  }
  res.json({ success: true, message: `KYC ${action} applied`, data: { kycStatus: client.kycStatus } });
};

// ── PATCH /clients/:id/suspend — admin: suspend/reinstate ──
const suspendClient = async (req, res) => {
  const { suspend, reason } = req.body;
  const client = await User.findById(req.params.id);
  if (!client || client.role !== 'client') throw new AppError('Client not found', 404);

  client.isSuspended = suspend;
  client.suspendedAt = suspend ? new Date() : undefined;
  client.suspendReason = suspend ? reason : undefined;
  if (suspend) client.refreshTokens = []; // force logout
  await client.save();

  await logAuth({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: suspend ? 'admin.client_suspended' : 'admin.client_reinstated', resourceId: client._id, description: `${suspend ? 'Suspended' : 'Reinstated'}: ${client.email}. Reason: ${reason || 'N/A'}` });

  res.json({ success: true, message: `Client ${suspend ? 'suspended' : 'reinstated'}` });
};

// ── PATCH /clients/:id/advisor — admin: assign advisor ──
const assignAdvisor = async (req, res) => {
  const { advisorId } = req.body;
  const advisor = await User.findById(advisorId);
  if (!advisor || !['admin', 'super_admin'].includes(advisor.role)) {
    throw new AppError('Advisor not found', 404);
  }

  const client = await User.findByIdAndUpdate(req.params.id, { assignedAdvisor: advisorId }, { new: true }).populate('assignedAdvisor', 'firstName lastName email');
  if (!client) throw new AppError('Client not found', 404);

  await logAuth({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'admin.advisor_assigned', resourceId: client._id, description: `Advisor ${advisor.email} assigned to ${client.email}` });

  // Notify the client in-app that an advisor has been assigned
  await advisorAssigned(client._id, `${advisor.firstName} ${advisor.lastName}`);

  res.json({ success: true, data: { assignedAdvisor: client.assignedAdvisor } });
};

// ── GET /admin/stats — dashboard overview ──
const getAdminStats = async (req, res) => {
  const [totalClients, kycPending, kycFlagged, totalInvoices] = await Promise.all([
    User.countDocuments({ role: 'client' }),
    User.countDocuments({ role: 'client', kycStatus: 'pending' }),
    User.countDocuments({ role: 'client', kycStatus: 'flagged' }),
    Invoice.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 }, total: { $sum: '$total' } } },
    ]),
  ]);

  const invoiceStats = invoices => invoices.reduce((acc, i) => {
    acc[i._id] = { count: i.count, total: i.total };
    return acc;
  }, {});

  // Monthly revenue (last 6 months)
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

  const monthlyRevenue = await Invoice.aggregate([
    { $match: { status: 'paid', paidAt: { $gte: sixMonthsAgo } } },
    { $group: { _id: { year: { $year: '$paidAt' }, month: { $month: '$paidAt' } }, revenue: { $sum: '$total' } } },
    { $sort: { '_id.year': 1, '_id.month': 1 } },
  ]);

  res.json({
    success: true,
    data: {
      clients: { total: totalClients, kycPending, kycFlagged },
      invoices: invoiceStats(totalInvoices),
      monthlyRevenue,
    },
  });
};

// ── GET /advisors — list admin users ──
const listAdvisors = async (req, res) => {
  const advisors = await User.find({ role: { $in: ['admin', 'super_admin'] } })
    .select('firstName lastName email role createdAt')
    .sort('firstName');

  const withClientCounts = await Promise.all(
    advisors.map(async (a) => ({
      ...a.toObject(),
      clientCount: await User.countDocuments({ assignedAdvisor: a._id }),
    }))
  );

  res.json({ success: true, data: { advisors: withClientCounts } });
};


module.exports = { listClients, getClient, updateProfile, updateKYC, suspendClient, assignAdvisor, getAdminStats, listAdvisors };
