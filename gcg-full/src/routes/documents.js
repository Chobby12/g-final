// ═══════════════════════════════════════════
// routes/documents.js
// ═══════════════════════════════════════════
const express = require('express');
const docRouter = express.Router();
const { uploadDocuments, listDocuments, getDocument, downloadDocument, viewFile, getViewUrl, reviewDocument, deleteDocument, getDocStats } = require('../controllers/documentController');
const { authenticate, requireAdmin, requireVerified } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/errorHandler');
const upload = require('../middleware/upload');
const { body } = require('express-validator');

docRouter.get('/stats',           authenticate, asyncHandler(getDocStats));
docRouter.get('/',                authenticate, asyncHandler(listDocuments));
docRouter.post('/', authenticate, requireVerified,
  upload.array('files', 20),
  [body('category').notEmpty().withMessage('Category required')],
  validate,
  asyncHandler(uploadDocuments));
docRouter.get('/:id',             authenticate, asyncHandler(getDocument));
docRouter.get('/:id/download',    authenticate, asyncHandler(downloadDocument));
docRouter.get('/:id/view-file',   authenticate, asyncHandler(viewFile));
docRouter.get('/:id/view-url',    authenticate, asyncHandler(getViewUrl));
docRouter.patch('/:id/review',    authenticate, requireAdmin, asyncHandler(reviewDocument));
docRouter.delete('/:id',          authenticate, asyncHandler(deleteDocument));

// ═══════════════════════════════════════════
// routes/invoices.js
// ═══════════════════════════════════════════
const invRouter = express.Router();
const { createInvoice, listInvoices, getInvoice, markPaid, sendReminder, financeSummary } = require('../controllers/invoiceController');
const { validate: v2, rules } = require('../middleware/validate');

invRouter.get('/finance-summary', authenticate, requireAdmin, asyncHandler(financeSummary));
invRouter.get('/',                authenticate, asyncHandler(listInvoices));
invRouter.post('/',               authenticate, requireAdmin, rules.invoice, v2, asyncHandler(createInvoice));
invRouter.get('/:id',             authenticate, asyncHandler(getInvoice));
invRouter.patch('/:id/mark-paid', authenticate, requireAdmin, asyncHandler(markPaid));
invRouter.post('/:id/remind',     authenticate, requireAdmin, asyncHandler(sendReminder));

module.exports = { docRouter, invRouter };
