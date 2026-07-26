const Notification = require('../models/Notification');

const notify = async ({ recipient, type, title, body, link, meta }) => {
  try { await Notification.create({ recipient, type, title, body, link, meta }); }
  catch(e) { console.error('[notify]', e.message); }
};

const willStatusChanged = (clientId, status, willId) => {
  const msgs = {
    submitted: { title:'Will submitted', body:'Your will is queued for review.' },
    review:    { title:'Will under review', body:'Your advisor is reviewing your will.' },
    approved:  { title:'Will approved 🎉', body:'Your will is approved. Awaiting signature.' },
    awaiting_signature: { title:'Signature required', body:'Please sign your will to make it legally binding.' },
    executed:  { title:'Will executed ✅', body:'Your will has been fully executed and is on file.' },
    flagged:   { title:'Action required', body:'Your advisor has flagged your will. Please check the notes.' },
  };
  const msg = msgs[status]; if(!msg) return;
  return notify({ recipient:clientId, type:'will_status', ...msg, link:'/will-status', meta:{willId,status} });
};

const documentReviewed = (clientId, docName, status, docId) =>
  notify({ recipient:clientId, type:'document_reviewed',
    title: status==='verified' ? 'Document verified ✅' : 'Document needs attention',
    body:  status==='verified' ? `"${docName}" has been verified.` : `"${docName}" was ${status}. Please check your vault.`,
    link:'/vault', meta:{docId,status} });

const invoiceCreated = (clientId, amount, invoiceId) =>
  notify({ recipient:clientId, type:'invoice_created',
    title:'New invoice from GCG',
    body:`An invoice for ₦${Number(amount).toLocaleString('en-NG')} has been issued.`,
    link:'/billing', meta:{invoiceId} });

const orderStatusUpdated = (clientId, status, orderNumber, orderId) => {
  const msgs = {
    processing:{ title:'Order being processed', body:`Order #${orderNumber} is now processing.` },
    shipped:   { title:'Order shipped 🚚', body:`Order #${orderNumber} is on its way!` },
    delivered: { title:'Order delivered ✅', body:`Order #${orderNumber} has been delivered.` },
    cancelled: { title:'Order cancelled', body:`Order #${orderNumber} has been cancelled.` },
  };
  const msg = msgs[status]; if(!msg) return;
  return notify({ recipient:clientId, type:'order_status', ...msg, link:'/shop/orders', meta:{orderId,status} });
};

const paymentConfirmed = (clientId, amount) =>
  notify({ recipient:clientId, type:'payment_confirmed',
    title:'Subscription activated 🎉',
    body:`Your ₦${Number(amount).toLocaleString('en-NG')} annual subscription is now active.`,
    link:'/dashboard' });

const kycUpdated = (clientId, status) =>
  notify({ recipient:clientId, type: status==='verified' ? 'kyc_approved' : 'kyc_flagged',
    title: status==='verified' ? 'Identity verified ✅' : 'KYC review needed',
    body:  status==='verified' ? 'Your identity has been verified.' : 'Your KYC documents need attention.',
    link:'/dashboard' });

const advisorAssigned = (clientId, advisorName) =>
  notify({ recipient:clientId, type:'advisor_assigned',
    title:'Advisor assigned', body:`${advisorName} is your dedicated estate advisor.`, link:'/dashboard' });

module.exports = { notify, willStatusChanged, documentReviewed, invoiceCreated, orderStatusUpdated, paymentConfirmed, kycUpdated, advisorAssigned };
