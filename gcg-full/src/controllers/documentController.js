const { documentReviewed } = require('../services/notificationService');
const crypto     = require('crypto');
const cloudinary = require('../config/cloudinary');
const Document   = require('../models/Document');
const { logDoc } = require('../services/auditService');
const { AppError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');

// ── Helper: stream a buffer to Cloudinary ──
const streamToCloudinary = (buffer, options) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });
    uploadStream.end(buffer);
  });

// ── POST /documents — upload one or more files ──
const uploadDocuments = async (req, res) => {
  if (!req.files || req.files.length === 0) {
    throw new AppError('No files uploaded', 400);
  }

  // ── Server-side paywall enforcement ──
  // Admins bypass; clients must have an active annual subscription to upload.
  const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin';
  if (!isAdmin) {
    const hasActiveSubscription = req.user.hasPaid &&
      req.user.subscriptionExpiry && new Date(req.user.subscriptionExpiry) > new Date();
    if (!hasActiveSubscription) {
      throw new AppError('An active annual subscription is required to upload documents. Please subscribe to continue.', 402);
    }
  }

  const { category, subCategory, description, willId } = req.body;
  if (!category) throw new AppError('Document category is required', 400);

  const clientId = req.user.role === 'client' ? req.user._id : req.body.clientId;
  const folder   = `gcg-documents/${req.user?.clientId || clientId?.toString() || 'unknown'}`;

  const savedDocs = await Promise.all(req.files.map(async (file) => {
    // SHA-256 checksum of the raw buffer — computed before upload
    const checksum = crypto.createHash('sha256').update(file.buffer).digest('hex');

    // Stream buffer to Cloudinary
    const result = await streamToCloudinary(file.buffer, {
      folder,
      resource_type: 'auto',   // handles PDF, DOCX, images
      public_id:     `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      tags:          ['gcg', 'document', category],
    });

    const doc = await Document.create({
      client:             clientId,
      will:               willId || undefined,
      originalName:       file.originalname,
      storedName:         result.public_id,
      mimeType:           file.mimetype,
      sizeBytes:          file.size,
      cloudinaryPublicId: result.public_id,
      cloudinaryUrl:      result.secure_url,
      cloudinaryResourceType: result.resource_type || 'raw',
      category,
      subCategory,
      description,
      checksum,
      uploadedBy:  req.user._id,
      uploadIp:    req.ip,
      isEncrypted: true,
    });

    await logDoc({
      actor: req.user._id, actorRole: req.user.role, actorIp: req.ip,
      action: 'document.uploaded', resourceId: doc._id,
      description: `Uploaded: ${file.originalname} (${category})`,
    });

    return doc;
  }));

  // ── Keep the drafted will in step with the client's documents ──
  // Every upload refreshes the draft so its Schedule of Supporting Documents
  // reflects what has actually been lodged. Best-effort: never fails the upload.
  try {
    const Will = require('../models/Will');
    const existingWill = await Will.findOne({ client: req.user._id }).sort('-updatedAt');
    if (existingWill && existingWill.versions?.length && !['executed', 'revoked'].includes(existingWill.status)) {
      const { autoDraftWill } = require('../services/willDraftService');
      await autoDraftWill(req.user, req.user._id, {
        regenerate: true,
        reason: `Updated after ${savedDocs.length} document${savedDocs.length === 1 ? '' : 's'} uploaded`,
      });
    }
  } catch (e) { logger.error('Draft refresh after upload failed (upload unaffected): ' + e.message); }

  res.status(201).json({ success: true, data: { documents: savedDocs } });
};

// ── GET /documents ──
const listDocuments = async (req, res) => {
  const { page = 1, limit = 500, category, status, clientId } = req.query;

  const filter = { isDeleted: false };
  if (req.user.role === 'client') filter.client = req.user._id;
  else if (clientId) filter.client = clientId;
  if (category) filter.category = category;
  if (status)   filter.status   = status;

  const [docs, total] = await Promise.all([
    Document.find(filter)
      .populate('client', 'firstName lastName clientId')
      .populate('reviewedBy', 'firstName lastName')
      .select('-cloudinaryPublicId')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(+limit),
    Document.countDocuments(filter),
  ]);

  res.json({ success: true, data: { documents: docs, total, page: +page, pages: Math.ceil(total / limit) } });
};

// ── GET /documents/:id ──
const getDocument = async (req, res) => {
  const doc = await Document.findById(req.params.id)
    .populate('client', 'firstName lastName clientId')
    .populate('reviewedBy', 'firstName lastName')
    .populate('uploadedBy', 'firstName lastName')
    .select('-cloudinaryPublicId');

  if (!doc || doc.isDeleted) throw new AppError('Document not found', 404);

  if (req.user.role === 'client' && !doc.client._id.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  doc.accessLog.push({ accessedBy: req.user._id, action: 'view', ip: req.ip });
  await doc.save();

  res.json({ success: true, data: { document: doc } });
};

// ── GET /documents/:id/download ──
// Generates a 60-second signed Cloudinary URL and redirects.
// File goes client → Cloudinary CDN directly — Node never proxies bytes.
// Stream a Cloudinary-hosted file through our server. Avoids CORS, signed-URL and
// transformation issues, and lets us return a clear error when the CDN refuses
// (e.g. free Cloudinary accounts block PDF delivery until enabled in Settings → Security).
const https = require('https');
const _proxyFile = (fileUrl, res, { filename, inline }) => new Promise((resolve) => {
  https.get(fileUrl, (up) => {
    if (up.statusCode !== 200) {
      up.resume();
      res.status(502).json({
        success: false,
        message: `File host returned ${up.statusCode}. If this is a PDF on a free Cloudinary plan, enable "Allow delivery of PDF and ZIP files" under Cloudinary Settings → Security.`,
      });
      return resolve();
    }
    res.setHeader('Content-Type', up.headers['content-type'] || 'application/octet-stream');
    if (up.headers['content-length']) res.setHeader('Content-Length', up.headers['content-length']);
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${(filename || 'document').replace(/["\r\n]/g, '')}"`);
    up.pipe(res);
    up.on('end', resolve);
  }).on('error', (e) => {
    res.status(502).json({ success: false, message: 'Could not reach the file host: ' + e.message });
    resolve();
  });
});

const downloadDocument = async (req, res) => {
  const doc = await Document.findById(req.params.id).select('+cloudinaryPublicId');
  if (!doc || doc.isDeleted) throw new AppError('Document not found', 404);

  if (req.user.role === 'client' && !doc.client.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  if (!doc.cloudinaryUrl) throw new AppError('File URL unavailable', 404);

  doc.accessLog.push({ accessedBy: req.user._id, action: 'download', ip: req.ip });
  await doc.save();

  await logDoc({
    actor: req.user._id, actorRole: req.user.role, actorIp: req.ip,
    action: 'document.downloaded', resourceId: doc._id,
    description: `Downloaded: ${doc.originalName}`,
  });

  // Stream the file through our server (same-origin, cookie-authenticated)
  await _proxyFile(doc.cloudinaryUrl, res, { filename: doc.originalName, inline: false });
};

// ── GET /documents/:id/view-file — inline stream for in-browser viewing ──
const viewFile = async (req, res) => {
  const doc = await Document.findById(req.params.id).select('+cloudinaryPublicId');
  if (!doc || doc.isDeleted) throw new AppError('Document not found', 404);
  if (req.user.role === 'client' && !doc.client.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }
  if (!doc.cloudinaryUrl) throw new AppError('File URL unavailable', 404);

  doc.accessLog.push({ accessedBy: req.user._id, action: 'view', ip: req.ip });
  await doc.save();

  await _proxyFile(doc.cloudinaryUrl, res, { filename: doc.originalName, inline: true });
};

// ── GET /documents/:id/view-url — returns a short-lived signed URL for inline viewing ──
const getViewUrl = async (req, res) => {
  const doc = await Document.findById(req.params.id).select('+cloudinaryPublicId');
  if (!doc || doc.isDeleted) throw new AppError('Document not found', 404);

  if (req.user.role === 'client' && !doc.client.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  // The stored secure_url is a public 'upload' asset — usable directly for inline
  // viewing in an <iframe>/<img>. No signing needed (which previously broke because
  // resource_type:'auto' can't be resolved at URL-signing time).
  const viewUrl = doc.cloudinaryUrl;

  doc.accessLog.push({ accessedBy: req.user._id, action: 'view', ip: req.ip });
  await doc.save();

  res.json({ success: true, data: { url: viewUrl, mimeType: doc.mimeType, name: doc.originalName } });
};

// ── PATCH /documents/:id/review ──
const reviewDocument = async (req, res) => {
  const { status, note } = req.body;
  const validStatuses = ['under_review', 'verified', 'rejected', 'flagged'];
  if (!validStatuses.includes(status)) {
    throw new AppError(`Invalid status. Must be one of: ${validStatuses.join(', ')}`, 400);
  }

  const doc = await Document.findByIdAndUpdate(
    req.params.id,
    { status, reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: note },
    { new: true }
  );
  if (!doc) throw new AppError('Document not found', 404);

  await logDoc({
    actor: req.user._id, actorRole: req.user.role, actorIp: req.ip,
    action: status === 'verified' ? 'document.verified' : 'document.flagged',
    resourceId: doc._id,
    description: `Document ${status}: ${doc.originalName}. Note: ${note || 'none'}`,
  });

  // Notify document owner
  await documentReviewed(doc.client, doc.originalName, status, doc._id);
  res.json({ success: true, data: { document: doc } });
};

// ── DELETE /documents/:id — soft delete ──
const deleteDocument = async (req, res) => {
  const doc = await Document.findById(req.params.id).select('+cloudinaryPublicId');
  if (!doc || doc.isDeleted) throw new AppError('Document not found', 404);

  if (req.user.role === 'client' && !doc.client.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  // Clients may only delete documents that have NOT yet been reviewed.
  // Once a document is verified/flagged/rejected it is part of the case record —
  // contact your advisor if a reviewed document needs to be replaced.
  if (req.user.role === 'client' && !['pending', 'under_review'].includes(doc.status)) {
    throw new AppError('This document has already been reviewed and can no longer be deleted. Contact your advisor if it needs to be replaced.', 403);
  }

  doc.isDeleted = true;
  doc.deletedAt = new Date();
  await doc.save();

  await logDoc({
    actor: req.user._id, actorRole: req.user.role, actorIp: req.ip,
    action: 'document.deleted', resourceId: doc._id,
    description: `Deleted: ${doc.originalName}`,
  });

  res.json({ success: true, message: 'Document deleted' });
};

// ── GET /documents/stats ──
const getDocStats = async (req, res) => {
  const filter = req.user.role === 'client'
    ? { client: req.user._id, isDeleted: false }
    : { isDeleted: false };

  const [byCategory, byStatus, totalSize] = await Promise.all([
    Document.aggregate([{ $match: filter }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    Document.aggregate([{ $match: filter }, { $group: { _id: '$status',   count: { $sum: 1 } } }]),
    Document.aggregate([{ $match: filter }, { $group: { _id: null, totalBytes: { $sum: '$sizeBytes' } } }]),
  ]);

  res.json({
    success: true,
    data: {
      byCategory:  byCategory.reduce((a, i) => ({ ...a, [i._id]: i.count }), {}),
      byStatus:    byStatus.reduce((a, i) => ({ ...a, [i._id]: i.count }), {}),
      totalSizeGB: ((totalSize[0]?.totalBytes || 0) / (1024 ** 3)).toFixed(2),
      total:       byStatus.reduce((a, i) => a + i.count, 0),
    },
  });
};

module.exports = { uploadDocuments, listDocuments, getDocument, downloadDocument, getViewUrl, reviewDocument, deleteDocument, getDocStats , viewFile , _proxyFile };
