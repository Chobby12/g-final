const express = require('express');
const router = express.Router();
const { createWill, listWills, getWill, updateWill, updateWillStatus, flagWill, addNote, getStats, signWill, uploadDraft, requestChanges, streamDraft, approveDraft } = require('../controllers/willController');
const { authenticate, requireAdmin, requireVerified } = require('../middleware/auth');
const { validate, rules } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/errorHandler');
const upload = require('../middleware/upload');
const { body } = require('express-validator');

router.get('/stats',             authenticate, requireAdmin, asyncHandler(getStats));
router.get('/',                  authenticate, rules.pagination, validate, asyncHandler(listWills));
router.post('/',                 authenticate, requireVerified, asyncHandler(createWill));
router.get('/:id',               authenticate, asyncHandler(getWill));
router.patch('/:id',             authenticate, requireVerified, asyncHandler(updateWill));
router.patch('/:id/status',      authenticate, requireAdmin, rules.willStatus, validate, asyncHandler(updateWillStatus));
router.post('/:id/sign',         authenticate, requireVerified, asyncHandler(signWill));
router.post('/:id/request-changes', authenticate, requireVerified, asyncHandler(requestChanges));
router.post('/:id/approve-draft',   authenticate, requireVerified, asyncHandler(approveDraft));
router.get('/:id/draft/:version/file', authenticate, asyncHandler(streamDraft));
router.post('/:id/draft',        authenticate, requireAdmin, upload.single('file'), asyncHandler(uploadDraft));
router.post('/:id/flag',         authenticate, requireAdmin, [body('reason').trim().notEmpty()], validate, asyncHandler(flagWill));
router.post('/:id/note',         authenticate, requireAdmin, [body('note').trim().notEmpty()], validate, asyncHandler(addNote));

module.exports = router;
