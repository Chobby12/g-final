const User = require('../models/User');
const { createTokenPair, verifyRefreshToken, signAccessToken } = require('../utils/jwt');
const { sendEmail, templates } = require('../services/emailService');
const { sendOTPSMS } = require('../services/smsService');
const { logAuth } = require('../services/auditService');
const { AppError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');
const crypto = require('crypto');

// ── Cookie options ──
// httpOnly: JS on the page cannot read these cookies at all
// secure:   HTTPS only in production
// sameSite: 'strict' prevents cookies from being sent on cross-site requests (CSRF protection)
const _cookieOpts = (maxAgeDays) => ({
  httpOnly: true,
  secure:   process.env.NODE_ENV === 'production',
  // 'lax' (not 'strict'): strict drops auth cookies on top-level arrivals from
  // external sites — returning from Paystack checkout, clicking email links —
  // which made sessions vanish exactly when users came back to continue.
  // 'lax' still blocks cross-site POSTs (CSRF-safe) while keeping users signed in.
  sameSite: 'lax',
  maxAge:   maxAgeDays * 24 * 60 * 60 * 1000,
  path:     '/',
});

const _setAuthCookies = (res, tokens) => {
  res.cookie('gcg_access',  tokens.accessToken,  _cookieOpts(7));
  res.cookie('gcg_refresh', tokens.refreshToken, _cookieOpts(30));
};

const _clearAuthCookies = (res) => {
  res.clearCookie('gcg_access',  { httpOnly: true, sameSite: 'lax', path: '/' });
  res.clearCookie('gcg_refresh', { httpOnly: true, sameSite: 'lax', path: '/' });
};

// ── Helper: send OTP via email + SMS ──
const dispatchOTP = async (user, otp, purpose) => {
  const emailTemplate = purpose === 'verify'
    ? templates.otpVerify(user.firstName, otp)
    : templates.otpLogin(user.firstName, otp);

  await Promise.allSettled([
    sendEmail({ to: user.email, ...emailTemplate }),
    sendOTPSMS(user.phone, otp),
  ]);
};

// ── POST /auth/register ──
const register = async (req, res) => {
  const { firstName, lastName, email, phone, password } = req.body;

  const existing = await User.findOne({ email });
  if (existing) throw new AppError('An account with this email already exists', 409);

  const user = await User.create({ firstName, lastName, email, phone, password });

  // Generate & send OTP
  const otp = user.generateOTP('verify');
  await user.save({ validateBeforeSave: false });
  await dispatchOTP(user, otp, 'verify');

  await logAuth({ actor: user._id, actorRole: user.role, actorIp: req.ip, action: 'user.register', resourceId: user._id, description: `New client registered: ${email}` });

  logger.info(`New registration: ${user.clientId} — ${email}`);

  res.status(201).json({
    success: true,
    message: 'Account created. Please verify your account with the OTP sent to your email and phone.',
    data: {
      userId:   user._id,
      clientId: user.clientId,
      email:    user.email,
      isVerified: user.isVerified,
    },
  });
};

// ── POST /auth/verify-otp ──
const verifyOTP = async (req, res) => {
  const { userId, otp, purpose } = req.body;

  const user = await User.findById(userId).select('+otp +otpExpires +otpPurpose');
  if (!user) throw new AppError('User not found', 404);

  const { valid, reason } = user.verifyOTP(otp, purpose);
  if (!valid) throw new AppError(reason, 400);

  // Mark verified on first OTP
  if (purpose === 'verify') user.isVerified = true;
  user.clearOTP();

  const tokens = purpose === 'verify' || purpose === 'login'
    ? createTokenPair(user)
    : null;

  if (tokens) {
    user.refreshTokens = user.refreshTokens || [];
    user.refreshTokens.push(tokens.refreshToken);
    user.lastLogin = new Date();
    user.loginCount += 1;
    user.lastIp = req.ip;
    // Set httpOnly cookies — tokens never touch JavaScript
    _setAuthCookies(res, tokens);
  }

  await user.save({ validateBeforeSave: false });

  if (purpose === 'verify') {
    // Best-effort: a broken SMTP config must never fail the verification itself
    try { await sendEmail({ to: user.email, ...templates.welcomeOnboarding(user.firstName, user.clientId) }); }
    catch (e) { logger.error('Welcome email failed:', e.message); }
  }

  await logAuth({ actor: user._id, actorRole: user.role, actorIp: req.ip, action: 'user.otp_verify', resourceId: user._id, description: `OTP verified — purpose: ${purpose}` });

  res.json({
    success: true,
    message: purpose === 'verify' ? 'Account verified successfully' : 'OTP verified',
    data: {
      // Tokens are in httpOnly cookies — NOT returned in response body
      user: {
        id:         user._id,
        clientId:   user.clientId,
        firstName:  user.firstName,
        lastName:   user.lastName,
        email:      user.email,
        role:       user.role,
        isVerified: user.isVerified,
        kycStatus:  user.kycStatus,
        onboardingStep:     user.onboardingStep,
        onboardingComplete: user.onboardingComplete,
        hasPaid:            user.hasPaid,
        subscriptionExpiry: user.subscriptionExpiry,
      },
    },
  });
};

// ── POST /auth/resend-otp ──
const resendOTP = async (req, res) => {
  const { userId, purpose = 'verify' } = req.body;

  const user = await User.findById(userId).select('+otp +otpExpires +otpPurpose');
  if (!user) throw new AppError('User not found', 404);

  // Rate limit: only allow resend if previous OTP is expired or doesn't exist
  if (user.otpExpires && new Date() < user.otpExpires) {
    const secsLeft = Math.ceil((user.otpExpires - new Date()) / 1000);
    throw new AppError(`Please wait ${secsLeft} seconds before requesting a new code`, 429);
  }

  const otp = user.generateOTP(purpose);
  await user.save({ validateBeforeSave: false });
  await dispatchOTP(user, otp, purpose);

  res.json({ success: true, message: 'New OTP sent to your email and phone' });
};

// ── POST /auth/login ──
const login = async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select('+password +otp +otpExpires +otpPurpose +refreshTokens');
  if (!user) throw new AppError('Invalid email or password', 401);
  if (!user.isActive || user.isSuspended) throw new AppError('Account suspended. Contact support.', 403);

  // Google-only accounts have no password — direct them to the Google button
  if (user.authProvider === 'google' && !user.password) {
    throw new AppError('This account uses Google Sign-In. Please use the "Continue with Google" button.', 400);
  }

  const match = await user.comparePassword(password);
  if (!match) {
    await logAuth({ actorIp: req.ip, action: 'user.login', success: false, description: `Failed login attempt: ${email}` });
    throw new AppError('Invalid email or password', 401);
  }

  if (!user.isVerified) {
    // Send new OTP for unverified accounts
    const otp = user.generateOTP('verify');
    await user.save({ validateBeforeSave: false });
    await dispatchOTP(user, otp, 'verify');
    return res.status(403).json({
      success: false,
      message: 'Account not verified. A new verification code has been sent.',
      code: 'UNVERIFIED',
      data: { userId: user._id },
    });
  }

  // Issue OTP for 2FA on login
  const otp = user.generateOTP('login');
  await user.save({ validateBeforeSave: false });
  await dispatchOTP(user, otp, 'login');

  await logAuth({ actor: user._id, actorRole: user.role, actorIp: req.ip, action: 'user.login', resourceId: user._id, description: `Login initiated — OTP sent to ${email}` });

  res.json({
    success: true,
    message: 'OTP sent to your email and phone. Please verify to complete login.',
    data: { userId: user._id, requiresOTP: true },
  });
};

// ── POST /auth/refresh ──
const refresh = async (req, res) => {
  // Read from httpOnly cookie — body fallback for API clients (mobile/Postman)
  const refreshToken = req.cookies?.gcg_refresh || req.body?.refreshToken;
  if (!refreshToken) throw new AppError('No refresh token', 401);

  const decoded = verifyRefreshToken(refreshToken);
  if (!decoded) throw new AppError('Invalid refresh token', 401);

  const user = await User.findById(decoded.id).select('+refreshTokens');
  if (!user) throw new AppError('User not found', 401);

  if (!user.refreshTokens || !user.refreshTokens.includes(refreshToken)) {
    // Token reuse detected — invalidate all sessions
    user.refreshTokens = [];
    await user.save({ validateBeforeSave: false });
    _clearAuthCookies(res);
    throw new AppError('Refresh token reuse detected. Please log in again.', 401);
  }

  // Rotate refresh token
  user.refreshTokens = user.refreshTokens.filter(t => t !== refreshToken);
  const tokens = createTokenPair(user);
  user.refreshTokens.push(tokens.refreshToken);
  await user.save({ validateBeforeSave: false });

  // Set new httpOnly cookies
  _setAuthCookies(res, tokens);

  res.json({ success: true, data: { message: 'Session refreshed' } });
};

// ── POST /auth/logout ──
const logout = async (req, res) => {
  // Read from httpOnly cookie — body fallback for API clients
  const refreshToken = req.cookies?.gcg_refresh || req.body?.refreshToken;
  const user = await User.findById(req.user._id).select('+refreshTokens');
  if (user && refreshToken) {
    user.refreshTokens = (user.refreshTokens || []).filter(t => t !== refreshToken);
    await user.save({ validateBeforeSave: false });
  }
  _clearAuthCookies(res);
  await logAuth({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'user.logout', resourceId: req.user._id });
  res.json({ success: true, message: 'Logged out successfully' });
};

// ── POST /auth/forgot-password ──
const forgotPassword = async (req, res) => {
  const { email } = req.body;

  const user = await User.findOne({ email }).select('+passwordResetToken +passwordResetExpires');
  // Always return 200 to avoid email enumeration
  if (!user) return res.json({ success: true, message: 'If that email exists, a reset link has been sent.' });

  const resetToken = crypto.randomBytes(32).toString('hex');
  user.passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
  user.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
  await user.save({ validateBeforeSave: false });

  const baseUrl = process.env.CLIENT_URL || `http://localhost:${process.env.PORT || 5000}`;
  const resetUrl = `${baseUrl}/reset-password?token=${resetToken}`;
  await sendEmail({ to: user.email, ...templates.passwordReset(user.firstName, resetUrl) });

  await logAuth({ actor: user._id, actorIp: req.ip, action: 'user.password_reset', resourceId: user._id });

  res.json({ success: true, message: 'If that email exists, a reset link has been sent.' });
};

// ── POST /auth/reset-password ──
const resetPassword = async (req, res) => {
  const { token, password } = req.body;

  const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
  const user = await User.findOne({
    passwordResetToken: hashedToken,
    passwordResetExpires: { $gt: new Date() },
  }).select('+passwordResetToken +passwordResetExpires +refreshTokens');

  if (!user) throw new AppError('Reset token is invalid or has expired', 400);

  user.password = password;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  user.refreshTokens = []; // invalidate all sessions
  await user.save();

  await logAuth({ actor: user._id, actorRole: user.role, actorIp: req.ip, action: 'user.password_change', resourceId: user._id });

  res.json({ success: true, message: 'Password reset successfully. Please log in.' });
};

// ── GET /auth/me ──
const getMe = async (req, res) => {
  const user = await User.findById(req.user._id).populate('assignedAdvisor', 'firstName lastName email');
  res.json({ success: true, data: { user } });
};

// ── POST /auth/google — Google Sign-In ──
// Frontend sends the Google ID token (credential) from Google Identity Services.
// We verify it server-side against Google's tokeninfo endpoint, then find or
// create the user and issue the same httpOnly cookies as a normal login.
const https = require('https');
const _verifyGoogleToken = (idToken) => new Promise((resolve, reject) => {
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  https.get(url, (r) => {
    let raw = '';
    r.on('data', (c) => { raw += c; });
    r.on('end', () => {
      try {
        const payload = JSON.parse(raw);
        if (r.statusCode !== 200 || payload.error) return reject(new Error('Invalid Google token'));
        resolve(payload);
      } catch (e) { reject(new Error('Invalid Google response')); }
    });
  }).on('error', () => reject(new Error('Could not reach Google')));
});

const googleAuth = async (req, res) => {
  const { credential } = req.body;
  if (!credential) throw new AppError('Google credential required', 400);
  if (!process.env.GOOGLE_CLIENT_ID) {
    throw new AppError('Google Sign-In is not configured on this server (GOOGLE_CLIENT_ID missing).', 500);
  }

  const payload = await _verifyGoogleToken(credential);

  // Security checks: token must be issued for OUR client id, and email verified by Google
  if (payload.aud !== process.env.GOOGLE_CLIENT_ID) throw new AppError('Token audience mismatch', 401);
  if (payload.email_verified !== 'true' && payload.email_verified !== true) {
    throw new AppError('Google account email is not verified', 401);
  }

  const email = payload.email.toLowerCase();
  let user = await User.findOne({ email }).select('+refreshTokens +googleId');
  let isNewUser = false;

  if (!user) {
    isNewUser = true;
    user = new User({
      firstName:    payload.given_name || (payload.name || 'Google').split(' ')[0],
      lastName:     payload.family_name || (payload.name || 'User').split(' ').slice(1).join(' ') || 'User',
      email,
      authProvider: 'google',
      googleId:     payload.sub,
      isVerified:   true,          // Google has already verified this email
      role:         'client',
    });
  } else {
    // Existing account (possibly local) — link Google to it
    if (!user.googleId) user.googleId = payload.sub;
    if (user.isSuspended) throw new AppError('Account suspended. Contact support.', 403);
    user.isVerified = true; // signing in with a Google-verified email confirms ownership
  }

  const tokens = createTokenPair(user);
  user.refreshTokens = user.refreshTokens || [];
  user.refreshTokens.push(tokens.refreshToken);
  user.lastLogin = new Date();
  user.loginCount = (user.loginCount || 0) + 1;
  user.lastIp = req.ip;
  await user.save({ validateBeforeSave: false });

  _setAuthCookies(res, tokens);

  // Welcome email for brand-new accounts (same as post-OTP verification email)
  if (isNewUser) {
    try {
      await sendEmail({ to: user.email, ...templates.welcomeOnboarding(user.firstName, user.clientId) });
    } catch (e) { logger.error('Welcome email failed:', e.message); }
  }

  await logAuth({
    actor: user._id, actorRole: user.role, actorIp: req.ip,
    action: isNewUser ? 'user.google_signup' : 'user.google_login',
    resourceId: user._id,
    description: `Google Sign-In (${isNewUser ? 'new account' : 'existing account'}): ${user.email}`,
  });

  res.json({
    success: true,
    message: isNewUser ? 'Account created with Google' : 'Signed in with Google',
    data: {
      user: {
        _id: user._id, firstName: user.firstName, lastName: user.lastName,
        email: user.email, role: user.role, clientId: user.clientId,
        isVerified: user.isVerified,
        onboardingStep: user.onboardingStep, onboardingComplete: user.onboardingComplete,
        hasPaid: user.hasPaid, subscriptionExpiry: user.subscriptionExpiry,
      },
    },
  });
};

module.exports = { register, verifyOTP, resendOTP, login, refresh, logout, forgotPassword, resetPassword, getMe, googleAuth };
