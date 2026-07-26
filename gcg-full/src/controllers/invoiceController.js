const { invoiceCreated } = require('../services/notificationService');
const Invoice = require('../models/Invoice');
const User = require('../models/User');
const { logInvoice } = require('../services/auditService');
const { sendEmail, templates } = require('../services/emailService');
const { AppError } = require('../middleware/errorHandler');

// ── POST /invoices — admin creates invoice ──
const createInvoice = async (req, res) => {
  const { clientId, lineItems, dueDate, willId, notes } = req.body;

  const client = await User.findById(clientId);
  if (!client) throw new AppError('Client not found', 404);

  const subtotal = lineItems.reduce((sum, item) => {
    item.total = item.quantity * item.unitPrice;
    return sum + item.total;
  }, 0);

  const vatPct = 7.5;
  const vatAmount = +(subtotal * vatPct / 100).toFixed(2);
  const total = +(subtotal + vatAmount).toFixed(2);

  const invoice = await Invoice.create({
    client: clientId, will: willId, lineItems, subtotal, vatPct, vatAmount, total,
    dueDate: new Date(dueDate), createdBy: req.user._id, notes, status: 'pending',
  });

  // Send invoice email
  await sendEmail({
    to: client.email,
    ...templates.invoiceIssued(client.firstName, invoice.invoiceNumber, `₦${total.toLocaleString()}`, new Date(dueDate).toDateString(), `${process.env.CLIENT_URL}/portal`),
  });

  await logInvoice({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'invoice.created', resourceId: invoice._id, description: `Invoice ${invoice.invoiceNumber} — ₦${total} for ${client.email}` });

  await invoiceCreated(clientId, total, invoice._id);
  res.status(201).json({ success: true, data: { invoice } });
};

// ── GET /invoices ──
const listInvoices = async (req, res) => {
  const { page = 1, limit = 20, status, clientId } = req.query;

  const filter = {};
  if (req.user.role === 'client') filter.client = req.user._id;
  else if (clientId) filter.client = clientId;
  if (status) filter.status = status;

  const [invoices, total] = await Promise.all([
    Invoice.find(filter)
      .populate('client', 'firstName lastName clientId email')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(+limit),
    Invoice.countDocuments(filter),
  ]);

  res.json({ success: true, data: { invoices, total, page: +page, pages: Math.ceil(total / limit) } });
};

// ── GET /invoices/:id ──
const getInvoice = async (req, res) => {
  const invoice = await Invoice.findById(req.params.id).populate('client', 'firstName lastName clientId email phone');
  if (!invoice) throw new AppError('Invoice not found', 404);

  if (req.user.role === 'client' && !invoice.client._id.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  res.json({ success: true, data: { invoice } });
};

// ── PATCH /invoices/:id/mark-paid — admin marks as paid ──
const markPaid = async (req, res) => {
  const { paymentMethod, paymentReference, note } = req.body;
  const invoice = await Invoice.findById(req.params.id).populate('client', 'firstName lastName email');
  if (!invoice) throw new AppError('Invoice not found', 404);
  if (invoice.status === 'paid') throw new AppError('Invoice already paid', 400);

  // Only accept values the schema allows — an unknown value must produce a clear
  // 400, never a raw Mongoose validation 500 ("`x` is not a valid enum value").
  const ALLOWED = Invoice.schema.path('paymentMethod').enumValues || [];
  if (paymentMethod && !ALLOWED.includes(paymentMethod)) {
    throw new AppError(`Unsupported payment method "${paymentMethod}". Allowed: ${ALLOWED.join(', ')}`, 400);
  }

  invoice.status = 'paid';
  invoice.paidAt = new Date();
  if (paymentMethod) invoice.paymentMethod = paymentMethod;
  invoice.paymentReference = paymentReference;
  invoice.paymentNote = note;
  await invoice.save();

  await logInvoice({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip, action: 'invoice.paid', resourceId: invoice._id, description: `Invoice ${invoice.invoiceNumber} marked paid` });

  res.json({ success: true, data: { invoice } });
};

// ── POST /invoices/:id/remind — send payment reminder ──
const sendReminder = async (req, res) => {
  const invoice = await Invoice.findById(req.params.id).populate('client', 'firstName lastName email');
  if (!invoice) throw new AppError('Invoice not found', 404);
  if (['paid', 'cancelled'].includes(invoice.status)) throw new AppError('Cannot send reminder for this invoice', 400);

  await sendEmail({
    to: invoice.client.email,
    ...templates.invoiceIssued(
      invoice.client.firstName,
      invoice.invoiceNumber,
      `₦${invoice.total.toLocaleString()}`,
      invoice.dueDate.toDateString(),
      `${process.env.CLIENT_URL}/portal`,
    ),
  });

  invoice.remindersSent += 1;
  invoice.lastReminderAt = new Date();
  await invoice.save();

  res.json({ success: true, message: 'Reminder sent' });
};

// ── GET /invoices/finance-summary — admin dashboard ──
const financeSummary = async (req, res) => {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [monthly, outstanding, ytd, byStatus] = await Promise.all([
    Invoice.aggregate([{ $match: { status: 'paid', paidAt: { $gte: startOfMonth } } }, { $group: { _id: null, total: { $sum: '$total' } } }]),
    Invoice.aggregate([{ $match: { status: { $in: ['pending', 'overdue'] } } }, { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }]),
    Invoice.aggregate([{ $match: { status: 'paid', paidAt: { $gte: new Date(now.getFullYear(), 0, 1) } } }, { $group: { _id: null, total: { $sum: '$total' } } }]),
    Invoice.aggregate([{ $group: { _id: '$status', count: { $sum: 1 }, total: { $sum: '$total' } } }]),
  ]);

  res.json({
    success: true,
    data: {
      monthlyRevenue:   monthly[0]?.total || 0,
      outstandingTotal: outstanding[0]?.total || 0,
      outstandingCount: outstanding[0]?.count || 0,
      ytdRevenue:       ytd[0]?.total || 0,
      byStatus:         byStatus.reduce((a, i) => ({ ...a, [i._id]: { count: i.count, total: i.total } }), {}),
    },
  });
};

module.exports = { createInvoice, listInvoices, getInvoice, markPaid, sendReminder, financeSummary };
