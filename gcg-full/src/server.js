require('dotenv').config();
const express    = require('express');
const helmet     = require('helmet');
const cors       = require('cors');
const morgan     = require('morgan');
const rateLimit  = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const path       = require('path');

const connectDB  = require('./config/database');
const logger     = require('./utils/logger');
const { errorHandler, notFound } = require('./middleware/errorHandler');

// ── Routes ──
const authRoutes     = require('./routes/auth');
const clientRoutes   = require('./routes/clients');
const willRoutes     = require('./routes/wills');
const { docRouter, invRouter } = require('./routes/documents');
const auditRoutes    = require('./routes/audit');
const notifRoutes    = require('./routes/notifications');
const callRoutes     = require('./routes/callRequests');
const productRoutes  = require('./routes/products');
const propertyRoutes = require('./routes/properties');
const orderRoutes    = require('./routes/orders');
const paymentRoutes  = require('./routes/payments');
const uploadRoutes   = require('./routes/uploads');
const viewRoutes     = require('./routes/views');

const app = express();
app.set('trust proxy', 1);
// Use Node's simple query parser: `?a[$ne]=x` stays a string instead of
// becoming a Mongo operator object. Paired with the sanitiser below.
app.set('query parser', 'simple');
// Cache-busting version for static assets — changes on every server (re)start so a
// zip swap + restart guarantees browsers fetch fresh js/css instead of stale copies.
const ASSET_V = Date.now().toString(36);
const { BUILD_ID } = require('./utils/build');
app.use((req, res, next) => { res.locals.assetV = ASSET_V; res.locals.buildId = BUILD_ID; next(); }); // Render/Heroku等 — required for secure cookies + correct req.ip behind the proxy

// ══════════════════════════════════════════
//  PAYSTACK WEBHOOK — registered BEFORE body parsers
//  express.json() would consume the body stream; we need the raw
//  bytes intact so HMAC-SHA512 verification matches Paystack's signature.
// ══════════════════════════════════════════
const { webhook: paystackWebhook } = require('./controllers/paystackController');
app.post(
  `${'/api/v1'}/payments/webhook`,
  express.raw({ type: 'application/json' }),
  paystackWebhook,
);

// ══════════════════════════════════════════
//  VIEW ENGINE (EJS)
// ══════════════════════════════════════════
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ── EJS options: allow includes from partials ──
app.set('view options', { rmWhitespace: false });

// ══════════════════════════════════════════
//  STATIC FILES  (CSS, JS, images)
// ══════════════════════════════════════════
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' })); // safe: asset URLs carry ?v= version

// NOTE: uploaded files (documents + images) are stored on Cloudinary CDN.
// No local /uploads directory is served — all file URLs are Cloudinary CDN URLs.

// ══════════════════════════════════════════
//  SECURITY MIDDLEWARE
// ══════════════════════════════════════════
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc:     ["'self'"],
      scriptSrc:      ["'self'", "'unsafe-inline'", 'https://js.paystack.co', 'https://accounts.google.com'],
      scriptSrcAttr:  ["'unsafe-inline'"],   // allows onclick="..." attributes
      styleSrc:       ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://accounts.google.com'],
      fontSrc:        ['https://fonts.gstatic.com'],
      connectSrc:     ["'self'", 'https://api.paystack.co', 'https://accounts.google.com'],
      imgSrc:         ["'self'", 'data:', 'blob:', 'https:'],
      frameSrc:       ['https://checkout.paystack.com', 'https://accounts.google.com'],
    },
  },
}));

// CORS — only needed for external clients hitting /api/v1 directly
const allowedOrigins = [
  process.env.CLIENT_URL,
  process.env.ADMIN_URL,
  'http://localhost:5000',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow same-origin requests (no Origin header) and whitelisted origins
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error(`CORS blocked: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting — applied to API routes only, not page routes or static files
// General API: 500 req / 15 min per IP (generous for dashboard with multiple parallel calls)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      500,
  standardHeaders: true,
  legacyHeaders:   false,
  message: { success: false, message: 'Too many requests. Please try again later.' },
  skip: (req) => !req.path.startsWith('/api/'),
});

app.use(apiLimiter);

// ══════════════════════════════════════════
//  BODY PARSING
// ══════════════════════════════════════════
app.use(cookieParser());
app.use(express.json({ limit: '1mb' })); // 10kb rejected larger carts / multi-beneficiary wills with 413
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Strip Mongo operator keys ($ne, $gt, $where…) from query/body/params
const { sanitizeRequest } = require('./middleware/sanitize');
app.use(sanitizeRequest);

// ══════════════════════════════════════════
//  LOGGING
// ══════════════════════════════════════════
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('combined', {
    stream: { write: (msg) => logger.http(msg.trim()) },
    skip:   (req)  => req.url === '/health',
  }));
}

// ══════════════════════════════════════════
//  HEALTH CHECK
// ══════════════════════════════════════════
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Green Courage Global',
    version: '1.0.0',
    environment: process.env.NODE_ENV,
    timestamp: new Date().toISOString(),
  });
});

// ══════════════════════════════════════════
//  API ROUTES  (/api/v1/*)
// ══════════════════════════════════════════
const API = '/api/v1';

app.use(`${API}/auth`,       authRoutes);
app.use(`${API}/clients`,    clientRoutes);
app.use(`${API}/wills`,      willRoutes);
app.use(`${API}/documents`,  docRouter);
app.use(`${API}/invoices`,   invRouter);
app.use(`${API}/audit`,      auditRoutes);
app.use(`${API}/notifications`, notifRoutes);
app.use(`${API}/call-requests`, callRoutes);
app.use(`${API}/products`,   productRoutes);
app.use(`${API}/properties`, propertyRoutes);
app.use(`${API}/orders`,     orderRoutes);
app.use(`${API}/payments`,   paymentRoutes);
app.use(`${API}/uploads/images`, uploadRoutes);

app.get(API, (req, res) => {
  res.json({ name: 'Green Courage Global API', version: 'v1', status: 'online' });
});

// ══════════════════════════════════════════
//  VIEW ROUTES  (EJS pages served at / /login /dashboard etc.)
//  IMPORTANT: must come AFTER API routes
// ══════════════════════════════════════════
app.use('/', viewRoutes);

// ══════════════════════════════════════════
//  ERROR HANDLING
// ══════════════════════════════════════════
app.use(notFound);
app.use(errorHandler);

// ══════════════════════════════════════════
//  START
// ══════════════════════════════════════════
const PORT = parseInt(process.env.PORT) || 5000;

const start = async () => {
  await connectDB();
  app.listen(PORT, () => {
    logger.info(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    logger.info(`  Green Courage Global`);
    logger.info(`  http://localhost:${PORT}          ← Frontend`);
    logger.info(`  http://localhost:${PORT}/api/v1   ← API`);
    logger.info(`  Environment: ${process.env.NODE_ENV || 'development'}`);
  logger.info(`  Build: ${BUILD_ID}`);
    logger.info(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  });
};

start().catch((err) => {
  logger.error('Fatal startup error:', err);
  process.exit(1);
});

// Graceful shutdown
const shutdown = async (signal) => {
  logger.info(`${signal} received — shutting down gracefully`);
  const mongoose = require('mongoose');
  await mongoose.connection.close();
  logger.info('MongoDB connection closed');
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => { logger.error('Unhandled rejection:', reason); });
process.on('uncaughtException',  (err)    => { logger.error('Uncaught exception:', err); process.exit(1); });

module.exports = app;
