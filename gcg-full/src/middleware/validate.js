const { body, param, query, validationResult } = require('express-validator');

// ── Handle validation errors ──
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array().map(e => ({ field: e.path, message: e.msg })),
    });
  }
  next();
};

// ── Reusable rules ──
const rules = {
  // Auth
  register: [
    body('firstName').trim().notEmpty().withMessage('First name is required').isLength({ max: 50 }),
    body('lastName').trim().notEmpty().withMessage('Last name is required').isLength({ max: 50 }),
    body('email').trim().isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('phone').trim().notEmpty().withMessage('Phone number is required')
      .matches(/^\+?[0-9\s\-()]{7,20}$/).withMessage('Invalid phone number format'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/).withMessage('Password must include uppercase, lowercase, and a number'),
    body('ndpaConsent').equals('true').withMessage('NDPA consent is required'),
  ],

  login: [
    body('email').trim().isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('password').notEmpty().withMessage('Password is required'),
  ],

  verifyOTP: [
    body('userId').notEmpty().isMongoId().withMessage('Valid userId is required'),
    body('otp').trim().isLength({ min: 6, max: 6 }).isNumeric().withMessage('OTP must be a 6-digit number'),
    body('purpose').isIn(['verify', 'login', 'reset']).withMessage('Invalid OTP purpose'),
  ],

  // BUG-01 FIX: refreshToken is optional in body — browser clients use httpOnly cookie instead.
  // The controller reads req.cookies?.gcg_refresh first, then falls back to req.body.refreshToken.
  // Requiring it here would cause 422 for every cookie-based browser refresh.
  refreshToken: [
    body('refreshToken').optional().isString(),
  ],

  passwordReset: [
    body('email').trim().isEmail().normalizeEmail().withMessage('Valid email is required'),
  ],

  newPassword: [
    body('password').isLength({ min: 8 })
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/).withMessage('Password must include uppercase, lowercase, and a number'),
    body('token').notEmpty().withMessage('Reset token is required'),
  ],

  // Onboarding — fields sent as profile.* nested object
  personalInfo: [
    body('firstName').optional().trim().notEmpty().withMessage('First name cannot be blank'),
    body('lastName').optional().trim().notEmpty().withMessage('Last name cannot be blank'),
    body('profile.dateOfBirth').optional().isISO8601().withMessage('Valid date of birth required'),
    body('profile.nationalId').optional().trim().notEmpty().withMessage('National ID cannot be blank'),
    body('profile.nationality').optional().trim().notEmpty().withMessage('Nationality cannot be blank'),
    body('profile.maritalStatus').optional().isIn(['single','married','divorced','widowed']).withMessage('Invalid marital status'),
    body('profile.address.country').optional().trim().notEmpty().withMessage('Country cannot be blank'),
    body('profile.children').optional().isInt({ min: 0 }).withMessage('Children must be a non-negative integer'),
    body('profile.dependents').optional().isInt({ min: 0 }).withMessage('Dependents must be a non-negative integer'),
    body('stepCompleted').optional().isInt({ min: 1, max: 5 }).withMessage('Invalid step number'),
  ],

  // Beneficiary
  beneficiary: [
    body('firstName').trim().notEmpty().withMessage('First name required'),
    body('lastName').trim().notEmpty().withMessage('Last name required'),
    body('relationship').trim().notEmpty().withMessage('Relationship required'),
    body('allocationPct').isFloat({ min: 1, max: 100 }).withMessage('Allocation must be between 1 and 100'),
  ],

  // Asset
  asset: [
    body('type').isIn(['real_estate','bank_account','investment','business','digital_asset','vehicle','other']).withMessage('Invalid asset type'),
    body('description').trim().notEmpty().withMessage('Asset description required'),
    body('estimatedValue').optional().isFloat({ min: 0 }).withMessage('Estimated value must be positive'),
  ],

  // Will status change
  willStatus: [
    body('status').isIn(['draft','submitted','review','approved','awaiting_signature','executed','amended','revoked']).withMessage('Invalid status'),
    body('note').optional().trim().isLength({ max: 500 }),
  ],

  // KYC action
  kycAction: [
    body('action').isIn(['verify','approve','flag','reject']).withMessage('Invalid KYC action'),
    body('reason').optional().trim().isLength({ max: 500 }),
  ],

  // Invoice
  invoice: [
    body('clientId').notEmpty().withMessage('Client ID required'),
    body('lineItems').isArray({ min: 1 }).withMessage('At least one line item required'),
    body('lineItems.*.description').trim().notEmpty().withMessage('Line item description required'),
    body('lineItems.*.unitPrice').isFloat({ min: 0 }).withMessage('Unit price must be positive'),
    body('dueDate').isISO8601().withMessage('Valid due date required'),
  ],

  // Pagination
  pagination: [
    query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be 1–100'),
  ],

  // mongoId param
  mongoId: (paramName = 'id') => [
    param(paramName).isMongoId().withMessage(`Invalid ${paramName}`),
  ],
};

module.exports = { validate, rules };
