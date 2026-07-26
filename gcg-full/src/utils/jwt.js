const jwt = require('jsonwebtoken');
const logger = require('./logger');

const signAccessToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    issuer: 'green-courage-global',
    audience: 'gcg-platform',
  });
};

const signRefreshToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
    issuer: 'green-courage-global',
    audience: 'gcg-platform',
  });
};

const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_SECRET, {
      issuer: 'green-courage-global',
      audience: 'gcg-platform',
    });
  } catch (err) {
    logger.debug('Access token verification failed:', err.message);
    return null;
  }
};

const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_REFRESH_SECRET, {
      issuer: 'green-courage-global',
      audience: 'gcg-platform',
    });
  } catch (err) {
    logger.debug('Refresh token verification failed:', err.message);
    return null;
  }
};

const createTokenPair = (user) => {
  const payload = {
    id:       user._id,
    clientId: user.clientId,
    email:    user.email,
    role:     user.role,
  };
  return {
    accessToken:  signAccessToken(payload),
    refreshToken: signRefreshToken({ id: user._id }),
  };
};

module.exports = { signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken, createTokenPair };
