/* eslint-disable no-console */
// ─────────────────────────────────────────────────────────────
//  GCG DOCTOR — run `npm run doctor` whenever something breaks.
//  Checks YOUR machine's setup and says exactly what's wrong.
// ─────────────────────────────────────────────────────────────
require('dotenv').config();
const fs = require('fs');
const net = require('net');
const path = require('path');

const results = [];
const ok = (label, extra = '') => results.push(['✓', label, extra]);
const bad = (label, fix) => results.push(['✗', label, fix]);
const warn = (label, fix) => results.push(['!', label, fix]);

(async () => {
  console.log('\n══════════ GCG DOCTOR ══════════\n');
  try { console.log('  Build in this folder: ' + require('./build').BUILD_ID + '\n'); } catch (e) {}

  // 1. Node version
  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (major >= 18) ok(`Node ${process.versions.node}`);
  else bad(`Node ${process.versions.node} is too old`, 'Install Node 18 or newer from nodejs.org');

  // 2. node_modules
  if (fs.existsSync(path.join(__dirname, '../../node_modules/express'))) ok('Dependencies installed');
  else bad('node_modules missing or incomplete', 'Run: npm install');

  // 3. .env file + required keys
  const envPath = path.join(__dirname, '../../.env');
  if (!fs.existsSync(envPath)) {
    bad('.env file is MISSING', 'Copy .env.example to .env and fill in your real values. This is the #1 cause of "everything broke" after replacing the project folder — the .env is never inside the zip.');
  } else {
    ok('.env file exists');
    const checks = [
      ['MONGODB_URI', v => v && v.startsWith('mongodb'), 'Set your MongoDB connection string'],
      ['JWT_SECRET', v => v && v.length >= 20, 'Set a random string of at least 20 characters'],
      ['JWT_REFRESH_SECRET', v => v && v.length >= 20, 'Set a random string of at least 20 characters'],
      ['PAYSTACK_SECRET_KEY', v => v && v.startsWith('sk_'), 'Must start with sk_ (from dashboard.paystack.com → Settings → API Keys)'],
      ['PAYSTACK_PUBLIC_KEY', v => v && v.startsWith('pk_'), 'Must start with pk_'],
      ['CLOUDINARY_CLOUD_NAME', v => !!v, 'From cloudinary.com console'],
      ['CLOUDINARY_API_KEY', v => !!v, 'From cloudinary.com console'],
      ['CLOUDINARY_API_SECRET', v => !!v, 'From cloudinary.com console'],
    ];
    checks.forEach(([key, test, fix]) => {
      const v = process.env[key];
      if (test(v)) ok(`${key} is set`);
      else bad(`${key} is missing or invalid`, fix);
    });
    if (!process.env.GOOGLE_CLIENT_ID) warn('GOOGLE_CLIENT_ID not set', 'Google Sign-In button will be hidden (optional feature)');
    if (!process.env.SMTP_HOST && process.env.NODE_ENV === 'production') warn('SMTP not configured', 'In production, OTP emails will not send. In development they print to this terminal instead.');
  }

  // 4. MongoDB reachability — the most common total-failure cause
  if (process.env.MONGODB_URI) {
    try {
      const mongoose = require('mongoose');
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
      ok('MongoDB is reachable', mongoose.connection.host);
      await mongoose.disconnect();
    } catch (e) {
      bad('CANNOT CONNECT TO MONGODB — the server will not start without it', process.env.MONGODB_URI.includes('localhost') || process.env.MONGODB_URI.includes('127.0.0.1')
        ? 'Your local MongoDB is not running. Start it (Windows: run `mongod` in another terminal, or start the MongoDB service), then try again.'
        : 'Atlas is unreachable. Check: (1) your internet, (2) Atlas → Network Access → your current IP is whitelisted (or 0.0.0.0/0 for testing), (3) username/password in the URI.');
    }
  }

  // 5. Port availability
  const port = process.env.PORT || 5000;
  await new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', (e) => {
      if (e.code === 'EADDRINUSE') bad(`Port ${port} is already in use`, 'Another server is running. Close the other terminal, or stop it (Windows: `taskkill /F /IM node.exe`), then restart.');
      else warn(`Port ${port} check inconclusive`, e.code);
      resolve();
    });
    srv.once('listening', () => { ok(`Port ${port} is free`); srv.close(resolve); });
    srv.listen(port);
  });

  // ── Summary ──
  console.log('');
  results.forEach(([mark, label, extra]) => {
    console.log(` ${mark} ${label}${extra ? ' — ' + extra : ''}`);
  });
  const fails = results.filter(r => r[0] === '✗');
  console.log('\n────────────────────────────────');
  if (fails.length === 0) {
    console.log('ALL CHECKS PASSED ✓  Your environment is healthy.');
    console.log('Start the server:  npm run dev   (then hard-refresh the browser: Ctrl+Shift+R)');
    console.log('If a page still misbehaves, open F12 → Console and copy the first red line.');
  } else {
    console.log(`${fails.length} PROBLEM(S) FOUND — fix the ✗ items above in order, then run this again.`);
  }
  console.log('════════════════════════════════\n');
  process.exit(fails.length ? 1 : 0);
})();
