const express = require('express');
const router  = express.Router();

// ── Auth page data ────────────────────────────────────────
// These variables are needed by auth-header.ejs (title, leftQuote, leftSub, leftBadges).
// They MUST come from res.render() — EJS include() does not share const-declared
// variables from the parent template scope.

const LOCK_SVG    = '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const SHIELD_SVG  = '<svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
const CLOCK_SVG   = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';

const AUTH_PAGES = {
  login: {
    title:      'Sign In',
    leftQuote:  'Welcome back. Your <em>legacy</em> is in safe hands.',
    leftSub:    'Access your secure estate planning portal. Documents, will status, and advisor updates — all in one place.',
    leftBadges: [
      { icon: SHIELD_SVG, text: 'Two-factor authentication enabled by default' },
      { icon: LOCK_SVG,   text: 'Protected with 256-bit encryption' },
      { icon: CLOCK_SVG,  text: 'Session expires automatically after 30 minutes' },
    ],
  },
  register: {
    title:      'Create Account',
    leftQuote:  'Protecting what matters most — your <em>family</em>, your <em>legacy</em>, your <em>future.</em>',
    leftSub:    'Join thousands of individuals and families who trust Green Courage Global to plan and preserve their estate.',
    leftBadges: [
      { icon: LOCK_SVG,   text: '256-bit end-to-end encryption on all data' },
      { icon: SHIELD_SVG, text: 'NDPA compliant · GDPR-standard privacy' },
      { icon: CLOCK_SVG,  text: 'Full audit trail with timestamped actions' },
    ],
  },
  otp: {
    title:      'Verify Identity',
    leftQuote:  'One last step before your <em>legacy</em> is in safe hands.',
    leftSub:    'We have sent a 6-digit verification code to your phone and email to confirm your identity securely.',
    leftBadges: [
      { icon: SHIELD_SVG, text: 'OTP codes expire in 10 minutes' },
      { icon: LOCK_SVG,   text: 'Never share your code with anyone' },
      { icon: CLOCK_SVG,  text: 'Codes are single-use and time-limited' },
    ],
  },
  forgot_password: {
    title:      'Forgot Password',
    leftQuote:  'Regain access to your <em>estate</em> planning portal.',
    leftSub:    'Enter your registered email address and we will send you a secure password reset link.',
    leftBadges: [
      { icon: LOCK_SVG,   text: 'Link expires after 1 hour' },
      { icon: SHIELD_SVG, text: 'Secure single-use reset token' },
      { icon: CLOCK_SVG,  text: 'Check your spam folder if not received' },
    ],
  },
  reset_password: {
    title:      'Reset Password',
    leftQuote:  'Secure your account and protect your <em>legacy</em>.',
    leftSub:    'Create a strong new password to regain access to your estate planning portal.',
    leftBadges: [
      { icon: LOCK_SVG,   text: 'Use at least 8 characters with a number' },
      { icon: SHIELD_SVG, text: 'Avoid reusing previous passwords' },
      { icon: CLOCK_SVG,  text: 'All active sessions will be signed out' },
    ],
  },
};

// ── Public pages ─────────────────────────────────────────
router.get('/',               (req, res) => res.render('pages/home'));
// ── Public info pages ──
router.get('/about',    (req, res) => res.render('pages/about'));
router.get('/services', (req, res) => res.render('pages/services'));
router.get('/contact',  (req, res) => res.render('pages/contact'));
router.get('/legal',    (req, res) => res.render('pages/legal'));

router.get('/login',          (req, res) => res.render('pages/login',           AUTH_PAGES.login));
router.get('/register',       (req, res) => res.render('pages/register',        AUTH_PAGES.register));
router.get('/otp',            (req, res) => res.render('pages/otp',             { ...AUTH_PAGES.otp, isDev: process.env.NODE_ENV !== 'production' }));
router.get('/forgot-password',(req, res) => res.render('pages/forgot_password', AUTH_PAGES.forgot_password));
router.get('/reset-password', (req, res) => res.render('pages/reset_password',  AUTH_PAGES.reset_password));

// ── Client portal pages ──────────────────────────────────
// title and activePage passed here so portal-header.ejs can use them via locals
router.get('/dashboard',  (req, res) => res.render('pages/dashboard',  { title: 'Dashboard',        activePage: 'dashboard'  }));
router.get('/onboarding', (req, res) => res.render('pages/onboarding', { title: 'My Will',           activePage: 'onboarding' }));
router.get('/vault',      (req, res) => res.render('pages/vault',      { title: 'Document Vault',    activePage: 'vault'      }));
router.get('/will-status',(req, res) => res.render('pages/will_status',{ title: 'Will Status',       activePage: 'will-status'}));
router.get('/billing',    (req, res) => res.render('pages/billing',    { title: 'Billing',           activePage: 'billing'    }));
router.get('/security',   (req, res) => res.render('pages/security',   { title: 'Security Settings', activePage: 'security'   }));
router.get('/activate',   (req, res) => res.render('pages/activate',   { title: 'Activate Subscription', activePage: '' }));

// ── Shop pages ────────────────────────────────────────────
router.get('/shop',              (req, res) => res.render('pages/shop',            { title: 'Pharmacy & Supplements', activePage: 'shop'    }));
router.get('/shop/product/:id',  (req, res) => res.render('pages/shop_product',    { title: 'Product',                activePage: 'shop'    }));
router.get('/shop/cart',         (req, res) => res.render('pages/shop_cart',       { title: 'Cart & Checkout',         activePage: 'cart'    }));
router.get('/shop/orders',       (req, res) => res.render('pages/shop_orders',     { title: 'My Orders',              activePage: 'orders'  }));

// ── Real estate pages ─────────────────────────────────────
router.get('/estate',             (req, res) => res.render('pages/estate',          { title: 'Real Estate',     activePage: 'estate'  }));
router.get('/estate/property/:id',(req, res) => res.render('pages/estate_property', { title: 'Property Details',activePage: 'estate'  }));

// ── Seller dashboard ──────────────────────────────────────
router.get('/seller', (req, res) => res.render('pages/seller_dashboard', { title: 'Seller Dashboard', activePage: 'seller' }));

// ══════════════════════════════════════════════════════════
//  ADMIN PANEL
// ══════════════════════════════════════════════════════════
router.get('/admin',           (req, res) => res.render('pages/admin_dashboard', { title: 'Dashboard',        activePage: 'dashboard' }));
router.get('/admin/clients',   (req, res) => res.render('pages/admin_clients',   { title: 'Client Management',activePage: 'clients'   }));
router.get('/admin/kyc',       (req, res) => res.render('pages/admin_kyc',       { title: 'KYC & Compliance', activePage: 'kyc'       }));
router.get('/admin/workflow',  (req, res) => res.render('pages/admin_workflow',  { title: 'Will Workflow',    activePage: 'workflow'  }));
router.get('/admin/documents', (req, res) => res.render('pages/admin_documents', { title: 'Document Vault',   activePage: 'documents' }));
router.get('/admin/shop',      (req, res) => res.render('pages/admin_shop',      { title: 'Marketplace',      activePage: 'shop'      }));
router.get('/admin/finance',   (req, res) => res.render('pages/admin_finance',   { title: 'Finance',          activePage: 'finance'   }));

module.exports = router;
