const { willStatusChanged } = require('../services/notificationService');
const Will = require('../models/Will');
const User = require('../models/User');
const { logWill } = require('../services/auditService');
const { sendEmail, templates } = require('../services/emailService');
const { AppError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');

// ── Helper: paginate ──
const paginate = (query, { page = 1, limit = 20 }) => {
  const skip = (page - 1) * limit;
  return query.skip(skip).limit(limit);
};

// ── POST /wills — create will for client ──
const createWill = async (req, res) => {
  const clientId = req.user.role === 'client' ? req.user._id : req.body.clientId;
  if (!clientId) throw new AppError('clientId required', 400);

  // One active will per client max
  const existing = await Will.findOne({ client: clientId, status: { $nin: ['revoked'] } });
  if (existing) throw new AppError('Client already has an active will. Amend the existing one.', 409);

  // BUG-06 FIX: when a client creates their own will, fall back to their assignedAdvisor,
  // not req.user._id — that would make the client their own advisor.
  const advisorId = req.body.advisorId ||
    (req.user.role !== 'client' ? req.user._id : null) ||
    req.user.assignedAdvisor ||
    null;

  const will = await Will.create({
    client:   clientId,
    advisor:  advisorId,
    willType: req.body.willType || 'simple_will',
    reviewDueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days
  });

  // Update client onboarding
  await User.findByIdAndUpdate(clientId, { $set: { 'onboardingStep': Math.max(3, 3) } });

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'will.created', resourceId: will._id, description: `Will created for client ${clientId}` });

  res.status(201).json({ success: true, data: { will } });
};

// ── GET /wills — list (admin: all; client: own) ──
const listWills = async (req, res) => {
  const { page = 1, limit = 20, status, advisorId } = req.query;

  let filter = {};
  if (req.user.role === 'client') filter.client = req.user._id;
  if (status)   filter.status   = status;
  if (advisorId && req.user.role !== 'client') filter.advisor = advisorId;

  const [wills, total] = await Promise.all([
    paginate(
      Will.find(filter)
        .populate('client', 'firstName lastName clientId email')
        .populate('advisor', 'firstName lastName')
        .sort('-updatedAt'),
      { page: +page, limit: +limit }
    ),
    Will.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: { wills, total, page: +page, pages: Math.ceil(total / limit) },
  });
};

// ── GET /wills/:id ──
const getWill = async (req, res) => {
  const will = await Will.findById(req.params.id)
    .populate('client', 'firstName lastName clientId email phone profile')
    .populate('advisor', 'firstName lastName email')
    .populate('statusHistory.changedBy', 'firstName lastName');

  if (!will) throw new AppError('Will not found', 404);

  // Clients can only see their own
  if (req.user.role === 'client' && !will.client._id.equals(req.user._id)) {
    throw new AppError('Not authorised to view this will', 403);
  }

  res.json({ success: true, data: { will } });
};

// ── PATCH /wills/:id — update will content ──
const updateWill = async (req, res) => {
  const will = await Will.findById(req.params.id);
  if (!will) throw new AppError('Will not found', 404);

  if (req.user.role === 'client' && !will.client.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }
  if (['executed', 'revoked'].includes(will.status)) {
    throw new AppError('Cannot edit an executed or revoked will', 400);
  }

  const allowed = ['willType', 'assets', 'beneficiaries', 'executor', 'guardianForMinors',
    'funeralWishes', 'specificBequests', 'residualEstate', 'clientNotes',
    'declarationAccuracy', 'declarationLegal', 'declarationNDPA'];

  allowed.forEach(field => {
    if (req.body[field] !== undefined) will[field] = req.body[field];
  });

  let justSubmitted = false;
  if (req.body.declarationAccuracy && req.body.declarationLegal && req.body.declarationNDPA) {
    will.declarationSignedAt = new Date();
    if (will.status === 'draft') { will.status = 'submitted'; justSubmitted = true; }
  }

  // Increment version
  will.currentVersion += 1;

  await will.save();

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'will.updated', resourceId: will._id, description: `Will updated — version ${will.currentVersion}` });

  // ── Smooth flow: the moment the questionnaire is submitted, auto-generate
  // draft v1 from the client's answers so BOTH the client (Will Status page +
  // dashboard link) and the admin (Workflow modal) immediately have a document.
  // The service skips if a draft already exists; failure never blocks submission.
  if (justSubmitted) {
    try {
      const User = require('../models/User');
      const { autoDraftWill } = require('../services/willDraftService');
      const clientDoc = await User.findById(will.client._id || will.client);
      if (clientDoc) await autoDraftWill(clientDoc, clientDoc._id);
    } catch (e) { logger.error('Auto-draft on submission failed (submission unaffected): ' + e.message); }
  }

  res.json({ success: true, data: { will } });
};

// ── PATCH /wills/:id/status — admin pipeline management ──
const updateWillStatus = async (req, res) => {
  const { status, note } = req.body;
  const will = await Will.findById(req.params.id).populate('client', 'firstName lastName email');
  if (!will) throw new AppError('Will not found', 404);

  const prevStatus = will.status;
  will.status = status;
  will.statusHistory.push({ status, changedBy: req.user._id, note });

  if (status === 'approved') {
    will.advisorApprovedAt = new Date();
    will.advisorApprovedBy = req.user._id;
  }
  if (status === 'executed') {
    will.executedAt = new Date();
  }

  await will.save();
  // In-app notification
  if(will.client) await willStatusChanged(will.client._id||will.client, status, will._id);

  // Notify client by email — best-effort: an SMTP failure must never block the status change
  try {
    await sendEmail({
      to: will.client.email,
      ...templates.willStatusUpdate(will.client.firstName, status, note),
    });
  } catch (e) { logger.error('Will status email failed:', e.message); }

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'will.status_changed', resourceId: will._id, description: `Status: ${prevStatus} → ${status}. Note: ${note || 'none'}` });

  res.json({ success: true, data: { will } });
};

// ── POST /wills/:id/flag — flag will for review ──
const flagWill = async (req, res) => {
  const { reason } = req.body;
  const will = await Will.findById(req.params.id);
  if (!will) throw new AppError('Will not found', 404);

  will.isFlagged = true;
  will.flagReason = reason;
  will.flaggedBy = req.user._id;
  will.flaggedAt = new Date();
  await will.save();

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'will.flagged', resourceId: will._id, description: `Will flagged: ${reason}` });

  res.json({ success: true, message: 'Will flagged for review' });
};

// ── POST /wills/:id/note — admin adds internal note ──
const addNote = async (req, res) => {
  const { note } = req.body;
  const will = await Will.findByIdAndUpdate(
    req.params.id,
    { $push: { adminNotes: { note, addedBy: req.user._id } } },
    { new: true }
  );
  if (!will) throw new AppError('Will not found', 404);
  res.json({ success: true, message: 'Note added' });
};

// ── GET /wills/stats — admin dashboard stats ──
const getStats = async (req, res) => {
  const [statusCounts, avgDuration, overdue] = await Promise.all([
    Will.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Will.aggregate([
      { $match: { status: 'executed', executedAt: { $exists: true } } },
      { $project: { days: { $divide: [{ $subtract: ['$executedAt', '$createdAt'] }, 86400000] } } },
      { $group: { _id: null, avg: { $avg: '$days' } } },
    ]),
    Will.countDocuments({ reviewDueDate: { $lt: new Date() }, status: { $nin: ['executed', 'revoked'] } }),
  ]);

  const stats = statusCounts.reduce((acc, s) => ({ ...acc, [s._id]: s.count }), {});
  const total = Object.values(stats).reduce((a, b) => a + b, 0);

  res.json({
    success: true,
    data: {
      total,
      byStatus: stats,
      avgCompletionDays: avgDuration[0]?.avg?.toFixed(1) || null,
      overdueCount: overdue,
    },
  });
};


// ── POST /wills/:id/sign — client reviews and signs → will becomes executed ──
const signWill = async (req, res) => {
  const { signatureName, agreed } = req.body;
  const will = await Will.findById(req.params.id).populate('client', 'firstName lastName email');
  if (!will) throw new AppError('Will not found', 404);

  // Only the will's owner may sign it
  if (req.user.role !== 'client' || !will.client._id.equals(req.user._id)) {
    throw new AppError('Only the will owner can sign this will', 403);
  }
  // Must be advisor-approved first
  if (!['approved', 'awaiting_signature'].includes(will.status)) {
    throw new AppError(`This will cannot be signed yet — current status: ${will.status}. Your advisor must approve it first.`, 400);
  }
  if (!agreed) throw new AppError('You must confirm you have reviewed the will', 400);
  const expected = `${will.client.firstName} ${will.client.lastName}`.toLowerCase().replace(/\s+/g, ' ').trim();
  const given = (signatureName || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!given || given !== expected) {
    throw new AppError(`Signature must exactly match your legal name on file: ${will.client.firstName} ${will.client.lastName}`, 400);
  }

  will.clientSignedAt = new Date();
  will.clientSignatureRef = `typed:${signatureName.trim()}`;
  // Optional witnesses (Nigerian wills require two for formal execution —
  // captured here so the executed record is complete)
  if (Array.isArray(req.body.witnesses)) {
    will.witnesses = req.body.witnesses
      .filter(w => w && w.name && String(w.name).trim())
      .slice(0, 2)
      .map(w => ({ name: String(w.name).trim().slice(0, 120), phone: String(w.phone || '').trim().slice(0, 30) }));
  }
  const prev = will.status;
  will.status = 'executed';
  will.executedAt = new Date();
  will.statusHistory.push({ status: 'executed', changedBy: req.user._id, note: 'Signed by client' });
  await will.save();

  await willStatusChanged(will.client._id, 'executed', will._id);
  try {
    await sendEmail({ to: will.client.email, ...templates.willStatusUpdate(will.client.firstName, 'executed', 'Your will has been signed and is now executed. A copy is stored securely in your vault.') });
  } catch (e) { /* email best-effort */ }

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'will.signed', resourceId: will._id, description: `Client signed — ${prev} → executed` });

  res.json({ success: true, message: 'Your will has been signed and executed.', data: { will } });
};


// ── POST /wills/:id/draft — admin uploads a drafted will (versioned, never deletes old) ──
const cloudinary = require('../config/cloudinary');
const _streamUpload = (buffer, options) => new Promise((resolve, reject) => {
  const s = cloudinary.uploader.upload_stream(options, (err, result) => err ? reject(err) : resolve(result));
  s.end(buffer);
});

const uploadDraft = async (req, res) => {
  if (!req.file) throw new AppError('Attach the drafted will file (PDF or Word)', 400);
  const will = await Will.findById(req.params.id).populate('client', 'firstName lastName email');
  if (!will) throw new AppError('Will not found', 404);

  const result = await _streamUpload(req.file.buffer, {
    folder: `gcg-will-drafts/${will.client._id}`,
    resource_type: 'auto',
    use_filename: true,
  });

  const versionNo = (will.versions?.length || 0) + 1;
  will.versions.push({
    version: versionNo,
    draftUrl: result.secure_url,
    notes: req.body.notes || undefined,
    createdBy: req.user._id,
  });
  await will.save();

  // Tell the client a draft is ready — in-app + email (best effort)
  await willStatusChanged(will.client._id, `draft v${versionNo} ready`, will._id);
  try {
    await sendEmail({
      to: will.client.email,
      ...templates.willStatusUpdate(will.client.firstName, 'drafted',
        `Version ${versionNo} of your drafted will is ready to read on your Will Status page.${req.body.notes ? ' Note from your advisor: ' + req.body.notes : ''}`),
    });
  } catch (e) { logger.error('Draft email failed:', e.message); }

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'will.draft_uploaded', resourceId: will._id, description: `Draft v${versionNo} uploaded` });

  res.status(201).json({ success: true, message: `Draft v${versionNo} uploaded`, data: { version: will.versions[will.versions.length - 1] } });
};


// ── POST /wills/:id/request-changes — client asks for corrections to the draft ──
const requestChanges = async (req, res) => {
  const { message } = req.body;
  if (!message || !String(message).trim()) throw new AppError('Please describe the change you need', 400);

  const will = await Will.findById(req.params.id).populate('client', 'firstName lastName email assignedAdvisor');
  if (!will) throw new AppError('Will not found', 404);
  if (req.user.role !== 'client' || !will.client._id.equals(req.user._id)) {
    throw new AppError('Only the will owner can request changes', 403);
  }
  if (!['approved', 'awaiting_signature', 'review'].includes(will.status)) {
    throw new AppError('Changes can be requested once a draft is under review or approved', 400);
  }

  const note = `CLIENT CHANGE REQUEST: ${String(message).trim().slice(0, 1000)}`;
  const prev = will.status;
  if (will.status !== 'review') {
    will.status = 'review'; // back to the legal team
  }
  will.statusHistory.push({ status: 'review', changedBy: req.user._id, note });
  await will.save();

  // Tell the assigned advisor (or leave for the workflow board if none)
  const advisorId = will.client.assignedAdvisor;
  if (advisorId) {
    const { notify } = require('../services/notificationService');
    await notify({ recipient: advisorId, type: 'will_status', title: 'Change request from client',
      body: `${will.client.firstName} ${will.client.lastName}: "${String(message).trim().slice(0, 140)}"`, link: '/admin/workflow' });
  }

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'will.change_requested', resourceId: will._id, description: note.slice(0, 200) });

  res.json({ success: true, message: 'Change request sent — your legal team will update the draft and you will be notified.', data: { status: will.status, previous: prev } });
};


// ── GET /wills/:id/draft/:version/file — stream a drafted-will version (auth'd, proxied) ──
const { _proxyFile } = require('./documentController');
const streamDraft = async (req, res) => {
  const will = await Will.findById(req.params.id).populate('client', 'firstName lastName');
  if (!will) throw new AppError('Will not found', 404);
  if (req.user.role === 'client' && !will.client._id.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }
  const v = (will.versions || []).find(x => String(x.version) === String(req.params.version));
  if (!v || !v.draftUrl) throw new AppError('Draft version not found', 404);
  const name = `Will-Draft-v${v.version}-${will.client.lastName || 'client'}${v.draftUrl.endsWith('.html') ? '.html' : '.pdf'}`;
  await _proxyFile(v.draftUrl, res, { filename: name, inline: true });
};


// ── POST /wills/:id/approve-draft — client accepts a drafted version ──
// Explicit review gate: the client confirms the draft is correct BEFORE signing.
const approveDraft = async (req, res) => {
  const will = await Will.findById(req.params.id).populate('client', 'firstName lastName email assignedAdvisor');
  if (!will) throw new AppError('Will not found', 404);
  if (req.user.role !== 'client' || !will.client._id.equals(req.user._id)) {
    throw new AppError('Only the will owner can approve their draft', 403);
  }
  if (!will.versions || will.versions.length === 0) {
    throw new AppError('There is no draft to approve yet', 400);
  }
  if (['executed', 'revoked'].includes(will.status)) {
    throw new AppError('This will can no longer be approved', 400);
  }

  const latest = will.versions[will.versions.length - 1];
  will.clientApprovedAt = new Date();
  will.clientApprovedVersion = latest.version;
  will.status = 'awaiting_signature';
  will.statusHistory.push({
    status: 'awaiting_signature',
    changedBy: req.user._id,
    note: `Client approved draft v${latest.version} — ready to sign`,
  });
  await will.save();

  // Tell the advisor the client has signed off on the draft
  const advisorId = will.client.assignedAdvisor;
  if (advisorId) {
    try {
      const { notify } = require('../services/notificationService');
      await notify({ recipient: advisorId, type: 'will_status', title: 'Client approved their draft',
        body: `${will.client.firstName} ${will.client.lastName} approved draft v${latest.version}.`, link: '/admin/workflow' });
    } catch (e) { logger.error('Advisor notify failed: ' + e.message); }
  }

  await logWill({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip,
    action: 'will.draft_approved', resourceId: will._id, description: `Client approved draft v${latest.version}` });

  res.json({ success: true, message: `Draft v${latest.version} approved — you can now sign your will.`,
    data: { status: will.status, approvedVersion: latest.version } });
};

module.exports = { createWill, listWills, getWill, updateWill, updateWillStatus, flagWill, addNote, getStats , signWill , uploadDraft , requestChanges , streamDraft , approveDraft };
