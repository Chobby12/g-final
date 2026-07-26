const nodemailer = require('nodemailer');
const logger = require('../utils/logger');

let transporter;

const getTransporter = () => {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host:   process.env.SMTP_HOST,
    port:   parseInt(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
  return transporter;
};

// ── Base HTML wrapper ──
const wrapHTML = (content) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: 'Georgia', serif; background: #f7f4ee; margin: 0; padding: 0; }
    .wrapper { max-width: 560px; margin: 40px auto; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); }
    .header { background: #1a2e1e; padding: 32px 40px; text-align: center; }
    .header h1 { font-family: 'Georgia', serif; color: #c9a84c; font-size: 22px; font-weight: 400; letter-spacing: 0.05em; margin: 0; }
    .header p { color: rgba(247,244,238,0.5); font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; margin: 6px 0 0; font-family: Arial, sans-serif; }
    .body { padding: 36px 40px; color: #2d3a2e; line-height: 1.7; font-size: 15px; }
    .body p { margin: 0 0 16px; }
    .otp-box { background: #f7f4ee; border: 1px solid #e8e4db; border-radius: 10px; padding: 24px; text-align: center; margin: 24px 0; }
    .otp-box .code { font-family: 'Courier New', monospace; font-size: 38px; font-weight: 700; letter-spacing: 12px; color: #1a2e1e; }
    .otp-box .expires { font-size: 12px; color: #6b7c6e; margin-top: 8px; font-family: Arial, sans-serif; }
    .btn { display: inline-block; background: #4a7c54; color: #fff; padding: 13px 28px; border-radius: 8px; text-decoration: none; font-family: Arial, sans-serif; font-size: 14px; font-weight: 600; margin: 8px 0; }
    .divider { height: 1px; background: #e8e4db; margin: 24px 0; }
    .footer { background: #f7f4ee; padding: 20px 40px; text-align: center; font-family: Arial, sans-serif; font-size: 11px; color: #6b7c6e; line-height: 1.6; }
    .footer a { color: #4a7c54; text-decoration: none; }
    .security-note { background: #fff8e7; border-left: 3px solid #c9a84c; padding: 12px 16px; border-radius: 0 6px 6px 0; font-family: Arial, sans-serif; font-size: 13px; color: #5a4a1e; margin: 16px 0; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <h1>Green Courage Global</h1>
      <p>Estate Planning & Legacy Management</p>
    </div>
    <div class="body">${content}</div>
    <div class="footer">
      <p>© ${new Date().getFullYear()} Green Courage Global Limited. All rights reserved.</p>
      <p>Lagos, Nigeria · <a href="https://greencourage.ng">greencourage.ng</a></p>
      <p style="margin-top:12px;font-size:10px;color:#9aaa9d;">This email contains confidential information. If you received it in error, please contact us immediately.</p>
    </div>
  </div>
</body>
</html>`;

// ── Email templates ──
const templates = {
  otpVerify: (name, otp) => ({
    subject: 'Verify your Green Courage account',
    html: wrapHTML(`
      <p>Hello <strong>${name}</strong>,</p>
      <p>Welcome to Green Courage Global. To complete your registration, please verify your account using the code below:</p>
      <div class="otp-box">
        <div class="code">${otp}</div>
        <div class="expires">This code expires in 10 minutes</div>
      </div>
      <div class="security-note">
        🔒 We will never ask for this code by phone or email. Do not share it with anyone.
      </div>
      <p>If you did not create an account with us, please ignore this email.</p>
    `),
  }),

  otpLogin: (name, otp) => ({
    subject: 'Your Green Courage login code',
    html: wrapHTML(`
      <p>Hello <strong>${name}</strong>,</p>
      <p>Your one-time login code is:</p>
      <div class="otp-box">
        <div class="code">${otp}</div>
        <div class="expires">This code expires in 10 minutes</div>
      </div>
      <div class="security-note">
        🔒 Do not share this code with anyone — including Green Courage staff.
      </div>
    `),
  }),

  passwordReset: (name, resetUrl) => ({
    subject: 'Reset your Green Courage password',
    html: wrapHTML(`
      <p>Hello <strong>${name}</strong>,</p>
      <p>We received a request to reset your password. Click the button below to set a new password — this link is valid for 1 hour.</p>
      <p style="text-align:center;margin:28px 0;">
        <a href="${resetUrl}" class="btn">Reset My Password</a>
      </p>
      <p>If you didn't request a password reset, you can safely ignore this email. Your password won't change.</p>
    `),
  }),

  welcomeOnboarding: (name, clientId) => ({
    subject: `Welcome to Green Courage — Account ${clientId} created`,
    html: wrapHTML(`
      <p>Dear <strong>${name}</strong>,</p>
      <p>Your Green Courage account has been successfully created. Your unique client reference is:</p>
      <div class="otp-box">
        <div class="code" style="font-size:24px;letter-spacing:4px;">${clientId}</div>
        <div class="expires">Keep this reference safe — you'll need it in correspondence with us</div>
      </div>
      <p>To get started with securing your legacy, please complete your onboarding questionnaire in your client portal. The process takes approximately 15 minutes.</p>
      <div class="divider"></div>
      <p><strong>What happens next?</strong></p>
      <p>1. Complete your personal information questionnaire<br>
         2. Declare your assets<br>
         3. Name your beneficiaries<br>
         4. Upload supporting documents<br>
         5. Our legal team will review and prepare your will</p>
      <p style="text-align:center;margin-top:24px;">
        <a href="${process.env.CLIENT_URL}/portal" class="btn">Go to My Portal</a>
      </p>
    `),
  }),

  willStatusUpdate: (name, status, note) => ({
    subject: `Your will status has been updated — ${status}`,
    html: wrapHTML(`
      <p>Dear <strong>${name}</strong>,</p>
      <p>We have an update on your estate planning case:</p>
      <div class="otp-box" style="text-align:left;padding:20px 24px;">
        <p style="margin:0;"><strong>New Status:</strong> <span style="color:#4a7c54;">${status}</span></p>
        ${note ? `<p style="margin:8px 0 0;color:#6b7c6e;">${note}</p>` : ''}
      </div>
      <p>Log in to your portal to view full details and any required actions.</p>
      <p style="text-align:center;margin-top:24px;">
        <a href="${process.env.CLIENT_URL}/portal" class="btn">View My Case</a>
      </p>
    `),
  }),

  kycRequired: (name, reason) => ({
    subject: 'Action required: KYC verification needed',
    html: wrapHTML(`
      <p>Dear <strong>${name}</strong>,</p>
      <p>Your account requires additional verification before we can proceed with your estate plan.</p>
      <div class="security-note" style="border-color:#e5534b;background:#fff5f5;">
        ⚠️ ${reason}
      </div>
      <p>Please log in to your portal and upload the required documents as soon as possible to avoid delays.</p>
      <p style="text-align:center;margin-top:24px;">
        <a href="${process.env.CLIENT_URL}/portal" class="btn">Upload Documents</a>
      </p>
    `),
  }),

  invoiceIssued: (name, invoiceNumber, amount, dueDate, paymentLink) => ({
    subject: `Invoice ${invoiceNumber} — Green Courage Global`,
    html: wrapHTML(`
      <p>Dear <strong>${name}</strong>,</p>
      <p>Please find below the details of your invoice:</p>
      <div class="otp-box" style="text-align:left;padding:20px 24px;">
        <p style="margin:0 0 8px;"><strong>Invoice:</strong> ${invoiceNumber}</p>
        <p style="margin:0 0 8px;"><strong>Amount:</strong> ${amount}</p>
        <p style="margin:0;"><strong>Due Date:</strong> ${dueDate}</p>
      </div>
      <p style="text-align:center;margin-top:24px;">
        <a href="${paymentLink}" class="btn">Pay Now</a>
      </p>
      <p>For bank transfer details or any queries, please contact your assigned advisor.</p>
    `),
  }),

  // ── E-COMMERCE TEMPLATES ──────────────────────────────

  orderConfirmation: (name, order) => {
    const isProduct = order.orderType === 'products';
    const itemsHTML = isProduct
      ? `<table style="width:100%;border-collapse:collapse;margin:16px 0;">
          <tr style="background:#f7f4ee;"><th style="text-align:left;padding:8px 12px;font-size:13px;font-weight:600;color:#2d3a2e;">Item</th><th style="text-align:right;padding:8px 12px;font-size:13px;font-weight:600;color:#2d3a2e;">Qty</th><th style="text-align:right;padding:8px 12px;font-size:13px;font-weight:600;color:#2d3a2e;">Amount</th></tr>
          ${(order.items||[]).map(i=>`<tr style="border-bottom:1px solid #e8e4db;"><td style="padding:10px 12px;font-size:13px;color:#2d3a2e;">${i.name}</td><td style="padding:10px 12px;text-align:right;font-size:13px;color:#6b7c6e;">×${i.quantity}</td><td style="padding:10px 12px;text-align:right;font-size:13px;font-weight:600;color:#1a2e1e;">₦${(i.total||0).toLocaleString('en-NG')}</td></tr>`).join('')}
          <tr style="background:#f7f4ee;"><td colspan="2" style="padding:10px 12px;font-size:14px;font-weight:600;color:#1a2e1e;">Total</td><td style="padding:10px 12px;text-align:right;font-size:16px;font-weight:700;color:#1a2e1e;">₦${(order.total||0).toLocaleString('en-NG')}</td></tr>
        </table>`
      : `<div class="otp-box" style="text-align:left;padding:20px 24px;">
          <p style="margin:0 0 8px;"><strong>Property:</strong> ${order.propertyTitle||'Property'}</p>
          <p style="margin:0 0 8px;"><strong>Deposit Paid:</strong> ₦${(order.depositAmount||order.total||0).toLocaleString('en-NG')}</p>
          <p style="margin:0;font-size:12px;color:#6b7c6e;">Our team will contact you within 24 hours to proceed with the full transaction.</p>
        </div>`;

    return {
      subject: `Order confirmed — ${order.orderNumber}`,
      html: wrapHTML(`
        <p>Dear <strong>${name}</strong>,</p>
        <p>Your order has been received and payment confirmed. Here are your order details:</p>
        <div class="otp-box" style="text-align:left;padding:16px 20px;margin-bottom:0;">
          <p style="margin:0 0 6px;font-size:13px;"><strong>Order Reference:</strong> <span style="font-family:'Courier New',monospace;color:#1a2e1e;">${order.orderNumber}</span></p>
          <p style="margin:0;font-size:12px;color:#6b7c6e;">Keep this reference for any queries</p>
        </div>
        ${itemsHTML}
        ${isProduct && order.deliveryAddress ? `
        <div class="divider"></div>
        <p><strong>Delivery Address:</strong><br>
        ${order.deliveryAddress.name}<br>
        ${order.deliveryAddress.address}, ${order.deliveryAddress.city}, ${order.deliveryAddress.state}</p>` : ''}
        <div class="security-note">
          📦 ${isProduct ? 'Your order will be processed and dispatched within 1–3 business days.' : '🏠 A Green Courage property advisor will contact you within 24 hours.'}
        </div>
        <p style="text-align:center;margin-top:24px;">
          <a href="${process.env.CLIENT_URL||'http://localhost:5000'}/shop/orders" class="btn">Track My Order</a>
        </p>
      `),
    };
  },

  orderStatusUpdate: (name, order, newStatus, note) => {
    const statusMessages = {
      confirmed:  { emoji:'✅', title:'Order Confirmed',       body:'Your order has been confirmed and is being prepared.' },
      processing: { emoji:'⚙️', title:'Order Being Processed', body:'We are preparing your items for dispatch.' },
      shipped:    { emoji:'🚚', title:'Order Shipped',          body:'Your order is on its way!' },
      delivered:  { emoji:'🎉', title:'Order Delivered',        body:'Your order has been delivered. We hope you enjoy your purchase!' },
      cancelled:  { emoji:'❌', title:'Order Cancelled',        body:'Your order has been cancelled. If you did not request this, please contact us immediately.' },
      refunded:   { emoji:'💰', title:'Refund Initiated',       body:'A refund has been initiated for your order. It may take 3–5 business days to reflect.' },
    };
    const msg = statusMessages[newStatus] || { emoji:'📋', title:`Order Update: ${newStatus}`, body:'Your order status has been updated.' };
    return {
      subject: `${msg.emoji} ${msg.title} — ${order.orderNumber}`,
      html: wrapHTML(`
        <p>Dear <strong>${name}</strong>,</p>
        <p>${msg.body}</p>
        <div class="otp-box" style="text-align:left;padding:16px 20px;">
          <p style="margin:0 0 6px;"><strong>Order:</strong> <span style="font-family:'Courier New',monospace;">${order.orderNumber}</span></p>
          <p style="margin:0 0 6px;"><strong>Status:</strong> <span style="color:#4a7c54;font-weight:600;">${newStatus.charAt(0).toUpperCase()+newStatus.slice(1)}</span></p>
          ${note ? `<p style="margin:6px 0 0;color:#6b7c6e;font-size:13px;">${note}</p>` : ''}
        </div>
        <p style="text-align:center;margin-top:24px;">
          <a href="${process.env.CLIENT_URL||'http://localhost:5000'}/shop/orders" class="btn">View Order Details</a>
        </p>
      `),
    };
  },

  propertyDepositReceived: (name, property, depositAmount, orderNumber) => ({
    subject: `Property deposit confirmed — ${property.title}`,
    html: wrapHTML(`
      <p>Dear <strong>${name}</strong>,</p>
      <p>We have received your commitment deposit for the following property:</p>
      <div class="otp-box" style="text-align:left;padding:20px 24px;">
        <p style="margin:0 0 8px;"><strong>Property:</strong> ${property.title}</p>
        <p style="margin:0 0 8px;"><strong>Location:</strong> ${property.location?.city||''}, ${property.location?.state||''}</p>
        <p style="margin:0 0 8px;"><strong>Deposit Paid:</strong> ₦${Number(depositAmount).toLocaleString('en-NG')}</p>
        <p style="margin:0;font-family:'Courier New',monospace;font-size:13px;">Ref: ${orderNumber}</p>
      </div>
      <div class="security-note">
        🏠 A Green Courage property advisor will contact you within 24 hours to discuss next steps and arrange a viewing.
      </div>
      <p>If you have any questions, please contact your advisor or reply to this email.</p>
      <p style="text-align:center;margin-top:24px;">
        <a href="${process.env.CLIENT_URL||'http://localhost:5000'}/shop/orders" class="btn">View My Orders</a>
      </p>
    `),
  }),

  listingApproved: (sellerName, listingType, listingName, listingUrl) => ({
    subject: `Your ${listingType} listing has been approved — now live`,
    html: wrapHTML(`
      <p>Dear <strong>${sellerName}</strong>,</p>
      <p>Great news! Your ${listingType} listing has been reviewed and approved by our team. It is now live on the Green Courage marketplace.</p>
      <div class="otp-box" style="text-align:left;padding:20px 24px;">
        <p style="margin:0 0 6px;font-size:15px;"><strong>${listingName}</strong></p>
        <p style="margin:0;font-size:13px;color:#6b7c6e;">Status: <span style="color:#4a7c54;font-weight:600;">✅ Live</span></p>
      </div>
      <p style="text-align:center;margin-top:24px;">
        <a href="${listingUrl}" class="btn">View My Listing</a>
      </p>
      <p>Buyers can now find and purchase your listing. You will be notified by email when you receive an order.</p>
    `),
  }),

  listingRejected: (sellerName, listingType, listingName, reason) => ({
    subject: `Action needed: Your ${listingType} listing requires changes`,
    html: wrapHTML(`
      <p>Dear <strong>${sellerName}</strong>,</p>
      <p>Thank you for submitting your ${listingType} listing. After review, our team has requested some changes before it can go live.</p>
      <div class="otp-box" style="text-align:left;padding:20px 24px;">
        <p style="margin:0 0 6px;font-size:15px;"><strong>${listingName}</strong></p>
        <p style="margin:0;font-size:13px;color:#6b7c6e;">Status: <span style="color:#e5534b;font-weight:600;">Changes Required</span></p>
      </div>
      ${reason ? `
      <div class="security-note" style="border-color:#e5534b;background:#fff5f5;">
        <strong>Reason:</strong> ${reason}
      </div>` : ''}
      <p>Please log in to your seller dashboard, update your listing and resubmit for review.</p>
      <p style="text-align:center;margin-top:24px;">
        <a href="${process.env.CLIENT_URL||'http://localhost:5000'}/seller" class="btn">Update My Listing</a>
      </p>
    `),
  }),
};

// ── Send function ──
const sendEmail = async ({ to, ...template }) => {
  if (process.env.NODE_ENV === 'development') {
    logger.info(`[DEV EMAIL] To: ${to} | Subject: ${template.subject}`);
    // Extract and print OTP code clearly so it's easy to find in terminal
    const otpMatch = template.html && template.html.match(/\b(\d{6})\b/);
    if (otpMatch) {
      logger.info(`┌─────────────────────────────┐`);
      logger.info(`│  OTP CODE: ${otpMatch[1]}          │`);
      logger.info(`└─────────────────────────────┘`);
    }
    return { messageId: 'dev-mode-no-send' };
  }

  try {
    const info = await getTransporter().sendMail({
      from: process.env.EMAIL_FROM,
      to,
      subject: template.subject,
      html: template.html,
    });
    logger.info(`Email sent to ${to}: ${info.messageId}`);
    return info;
  } catch (err) {
    logger.error(`Email send failed to ${to}:`, err.message);
    throw err;
  }
};

module.exports = { sendEmail, templates };
