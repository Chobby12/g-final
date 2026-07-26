const Property = require('../models/Property');
const { AppError } = require('../middleware/errorHandler');
const { escapeRegex } = require('../middleware/sanitize');

// ── GET /properties ──
const listProperties = async (req, res) => {
  const { page = 1, limit = 12, type, listingType, city, state,
          minPrice, maxPrice, bedrooms, sort = '-createdAt', featured } = req.query;

  const filter = { isApproved: true, isActive: true, status: 'available' };
  if (type)        filter.type = type;
  if (listingType) filter.listingType = listingType;
  if (city)        filter['location.city'] = { $regex: escapeRegex(city), $options: 'i' };
  if (state)       filter['location.state'] = { $regex: escapeRegex(state), $options: 'i' };
  if (featured)    filter.isFeatured = true;
  if (bedrooms)    filter.bedrooms = { $gte: +bedrooms };
  if (minPrice || maxPrice) {
    filter.price = {};
    if (minPrice) filter.price.$gte = +minPrice;
    if (maxPrice) filter.price.$lte = +maxPrice;
  }

  const [properties, total] = await Promise.all([
    Property.find(filter)
      .populate('seller', 'firstName lastName')
      .sort(sort)
      .skip((+page - 1) * +limit)
      .limit(+limit),
    Property.countDocuments(filter),
  ]);

  res.json({ success: true, data: { properties, total, page: +page, pages: Math.ceil(total / +limit) } });
};

// ── GET /properties/:id ──
const getProperty = async (req, res) => {
  const property = await Property.findByIdAndUpdate(
    req.params.id,
    { $inc: { views: 1 } },
    { new: true }
  ).populate('seller', 'firstName lastName email phone');

  if (!property || !property.isActive) throw new AppError('Property not found', 404);
  if (!property.isApproved) throw new AppError('Property not found', 404);

  res.json({ success: true, data: { property } });
};

// ── POST /properties ──
const createProperty = async (req, res) => {
  const property = await Property.create({
    ...req.body,
    seller: req.user._id,
    isApproved: ['admin','super_admin'].includes(req.user.role),
  });
  res.status(201).json({ success: true, data: { property } });
};

// ── PATCH /properties/:id ──
const updateProperty = async (req, res) => {
  const property = await Property.findById(req.params.id);
  if (!property) throw new AppError('Property not found', 404);

  if (!['admin','super_admin'].includes(req.user.role) &&
      !property.seller.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }

  const allowed = ['title','description','price','depositAmount','priceNegotiable',
    'status','images','thumbnail','videoUrl','amenities','bedrooms','bathrooms',
    'toilets','floors','areaSqm','furnished','isActive','isFeatured','contactName',
    'contactPhone','contactEmail'];
  allowed.forEach(f => { if (req.body[f] !== undefined) property[f] = req.body[f]; });

  if (['admin','super_admin'].includes(req.user.role) && req.body.isApproved !== undefined) {
    property.isApproved = req.body.isApproved;
  }

  await property.save();
  res.json({ success: true, data: { property } });
};

// ── DELETE /properties/:id ──
const deleteProperty = async (req, res) => {
  const property = await Property.findById(req.params.id);
  if (!property) throw new AppError('Property not found', 404);

  if (!['admin','super_admin'].includes(req.user.role) &&
      !property.seller.equals(req.user._id)) {
    throw new AppError('Not authorised', 403);
  }
  property.isActive = false;
  await property.save();
  res.json({ success: true, message: 'Property removed' });
};

// ── GET /properties/seller/mine ──
const myProperties = async (req, res) => {
  const properties = await Property.find({ seller: req.user._id }).sort('-createdAt');
  res.json({ success: true, data: { properties, total: properties.length } });
};

// ── GET /properties/admin/pending ──
const pendingProperties = async (req, res) => {
  const properties = await Property.find({ isApproved: false })
    .populate('seller', 'firstName lastName email')
    .sort('-createdAt');
  res.json({ success: true, data: { properties, total: properties.length } });
};

// ── GET /properties/admin/all — every property, with optional filters (admin) ──
const allProperties = async (req, res) => {
  const { search, type, status } = req.query;
  const filter = {};
  if (type) filter.type = type;
  if (status === 'approved') filter.isApproved = true;
  else if (status === 'pending') filter.isApproved = false;
  else if (status === 'inactive') filter.isActive = false;
  if (search) filter.title = { $regex: escapeRegex(search), $options: 'i' };

  const properties = await Property.find(filter)
    .populate('seller', 'firstName lastName email')
    .sort('-createdAt')
    .limit(200);
  res.json({ success: true, data: { properties, total: properties.length } });
};

module.exports = { listProperties, getProperty, createProperty, updateProperty, deleteProperty, myProperties, pendingProperties, allProperties };
