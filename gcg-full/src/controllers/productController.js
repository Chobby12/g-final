const Product = require('../models/Product');
const { AppError } = require('../middleware/errorHandler');
const { logDoc } = require('../services/auditService');

// ── GET /products — browse with search + filter ──
const listProducts = async (req, res) => {
  const { page = 1, limit = 20, category, search, minPrice, maxPrice,
          sort = '-createdAt', featured, inStock } = req.query;

  const filter = { isApproved: true, isActive: true };
  if (category)  filter.category = category;
  if (featured)  filter.isFeatured = true;
  if (inStock)   filter.stock = { $gt: 0 };
  if (minPrice || maxPrice) {
    filter.price = {};
    if (minPrice) filter.price.$gte = +minPrice;
    if (maxPrice) filter.price.$lte = +maxPrice;
  }
  if (search) {
    filter.$text = { $search: search };
  }

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate('seller', 'firstName lastName')
      .select('-reviews -sideEffects -ingredients')
      .sort(sort)
      .skip((+page - 1) * +limit)
      .limit(+limit),
    Product.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: { products, total, page: +page, pages: Math.ceil(total / +limit) },
  });
};

// ── GET /products/:id ──
const getProduct = async (req, res) => {
  const product = await Product.findById(req.params.id)
    .populate('seller', 'firstName lastName email phone')
    .populate('reviews.buyer', 'firstName lastName');

  if (!product || !product.isActive) throw new AppError('Product not found', 404);
  if (!product.isApproved) throw new AppError('Product not found', 404);

  res.json({ success: true, data: { product } });
};

// ── POST /products — seller creates product ──
const createProduct = async (req, res) => {
  const product = await Product.create({
    ...req.body,
    seller: req.user._id,
    isApproved: ['admin', 'super_admin'].includes(req.user.role), // admins auto-approved
  });

  await logDoc({ actor: req.user._id, actorRole: req.user.role, actorIp: req.ip,
    action: 'product.created', resourceId: product._id,
    description: `Product created: ${product.name}` });

  res.status(201).json({ success: true, data: { product } });
};

// ── PATCH /products/:id ──
const updateProduct = async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new AppError('Product not found', 404);

  // Only seller or admin can update
  if (!['admin','super_admin'].includes(req.user.role) &&
      !product.seller.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  const allowed = ['name','description','shortDesc','price','discountPrice','stock','unit',
    'dosage','manufacturer','nafdacNo','tags','images','thumbnail','isActive','isFeatured',
    'minOrderQty','maxOrderQty','sideEffects','ingredients','expiryDate'];
  allowed.forEach(f => { if (req.body[f] !== undefined) product[f] = req.body[f]; });

  // Only admin can approve
  if (['admin','super_admin'].includes(req.user.role) && req.body.isApproved !== undefined) {
    product.isApproved = req.body.isApproved;
  }

  await product.save();
  res.json({ success: true, data: { product } });
};

// ── DELETE /products/:id — soft delete ──
const deleteProduct = async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new AppError('Product not found', 404);

  if (!['admin','super_admin'].includes(req.user.role) &&
      !product.seller.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  product.isActive = false;
  await product.save();
  res.json({ success: true, message: 'Product removed' });
};

// ── GET /products/seller/mine — seller's own products ──
const myProducts = async (req, res) => {
  const { page = 1, limit = 20, status } = req.query;
  const filter = { seller: req.user._id };
  if (status === 'pending')  filter.isApproved = false;
  if (status === 'approved') filter.isApproved = true;

  const [products, total] = await Promise.all([
    Product.find(filter).sort('-createdAt').skip((+page-1)*+limit).limit(+limit),
    Product.countDocuments(filter),
  ]);
  res.json({ success: true, data: { products, total, page: +page, pages: Math.ceil(total/+limit) } });
};

// ── POST /products/:id/reviews — buyer leaves review ──
const addReview = async (req, res) => {
  const { rating, comment } = req.body;
  const product = await Product.findById(req.params.id);
  if (!product) throw new AppError('Product not found', 404);

  // Check not already reviewed
  const already = product.reviews.find(r => r.buyer.equals(req.user._id));
  if (already) throw new AppError('You have already reviewed this product', 409);

  product.reviews.push({ buyer: req.user._id, rating: +rating, comment });
  product.reviewCount = product.reviews.length;
  product.avgRating = parseFloat((product.reviews.reduce((s,r) => s+r.rating, 0) / product.reviews.length).toFixed(1));
  await product.save();

  res.status(201).json({ success: true, message: 'Review added' });
};

// ── GET /products/admin/pending — admin: list unapproved ──
const pendingProducts = async (req, res) => {
  const products = await Product.find({ isApproved: false })
    .populate('seller', 'firstName lastName email')
    .sort('-createdAt');
  res.json({ success: true, data: { products, total: products.length } });
};

module.exports = { listProducts, getProduct, createProduct, updateProduct, deleteProduct, myProducts, addReview, pendingProducts };
