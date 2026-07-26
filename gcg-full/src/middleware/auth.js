const { verifyAccessToken } = require('../utils/jwt');
const User = require('../models/User');
const logger = require('../utils/logger');

// ── Authenticate: require valid JWT ──
const authenticate = async (req, res, next) => {
  try {
    // httpOnly cookie is the primary token source (browser clients)
    // Authorization header is the fallback (API clients, Postman, mobile)
    let token = req.cookies?.gcg_access;
    if (!token) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.split(' ')[1];
      }
    }

    if (!token) {
      return res.status(401).json({ success: false, message: 'No token provided' });
    }

    const decoded = verifyAccessToken(token);
    if (!decoded) {
      return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    }

    const user = await User.findById(decoded.id).select('+refreshTokens');
    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    if (!user.isActive || user.isSuspended) {
      return res.status(403).json({ success: false, message: 'Account suspended. Please contact support.' });
    }

    req.user = user;
    req.token = token;
    next();
  } catch (err) {
    logger.error('Auth middleware error:', err.message);
    res.status(500).json({ success: false, message: 'Authentication error' });
  }
};

// ── Authorize: require specific roles ──
const authorize = (...roles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: `Access denied — requires role: ${roles.join(' or ')}`,
    });
  }
  next();
};

// ── Shorthand role guards ──
const requireAdmin = authorize('admin', 'super_admin');
const requireSuperAdmin = authorize('super_admin');
const requireClient = authorize('client');
const requireAny = authorize('client', 'admin', 'super_admin');

// ── requireVerified: client must have completed OTP ──
const requireVerified = (req, res, next) => {
  if (!req.user.isVerified) {
    return res.status(403).json({
      success: false,
      message: 'Please verify your account before proceeding',
      code: 'UNVERIFIED',
    });
  }
  next();
};

// ── ownsResource: client can only access their own data ──
// Usage: router.get('/:clientId/...', authenticate, ownsResource('clientId'))
const ownsResource = (paramName = 'clientId') => (req, res, next) => {
  const isAdmin = ['admin', 'super_admin'].includes(req.user.role);
  if (isAdmin) return next(); // admins can access everything

  const resourceId = req.params[paramName];
  const userId = req.user._id.toString();
  const clientId = req.user.clientId;

  if (resourceId !== userId && resourceId !== clientId) {
    return res.status(403).json({ success: false, message: 'Access denied — not your resource' });
  }
  next();
};

module.exports = { authenticate, authorize, requireAdmin, requireSuperAdmin, requireClient, requireAny, requireVerified, ownsResource };
