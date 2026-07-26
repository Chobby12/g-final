require('dotenv').config();
const mongoose = require('mongoose');
const User     = require('../models/User');
const Will     = require('../models/Will');
const Invoice  = require('../models/Invoice');
const Product  = require('../models/Product');
const Property = require('../models/Property');
const Notification = require('../models/Notification');
const logger   = require('./logger');

const seed = async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  logger.info('Connected to MongoDB — seeding...');

  // Drop and rebuild User indexes to clear stale sparse/unique state
  try { await User.collection.dropIndexes(); logger.info('Dropped User indexes'); }
  catch(e) { /* first run — collection may not exist */ }
  await User.syncIndexes();

  // Wipe existing data
  await Promise.all([
    User.deleteMany({}),
    Will.deleteMany({}),
    Invoice.deleteMany({}),
    Product.deleteMany({}),
    Property.deleteMany({}),
  ]);
  logger.info('Cleared all collections');

  // ── Admins ────────────────────────────────────────────────────
  const toby = await User.create({
    firstName: 'Toby', lastName: 'Omenyi',
    email: 'toby@mygreencourage.com',
    phone: '+2348012345678',
    password: 'Admin@1234',
    role: 'super_admin',
    isVerified: true, isActive: true,
  });
  const tunde = await User.create({
    firstName: 'Tunde', lastName: 'Adeleke',
    email: 'tunde@greencourage.ng',
    phone: '+2348098765432',
    password: 'Admin@1234',
    role: 'admin',
    isVerified: true, isActive: true,
  });
  logger.info('Created admin accounts');

  // ── Clients ───────────────────────────────────────────────────
  const clientsData = [
    { fn:'Chidi',     ln:'Okafor',   email:'chidi.okafor@gmail.com',   phone:'+2348011111111', kyc:'verified', service:'trust_will',       advisor:toby._id,  willStatus:'review'   },
    { fn:'Ngozi',     ln:'Adeyemi',  email:'ngozi.adeyemi@gmail.com',  phone:'+2348022222222', kyc:'verified', service:'will',             advisor:tunde._id, willStatus:'executed' },
    { fn:'Emeka',     ln:'Obi',      email:'emeka.obi@gmail.com',      phone:'+447911111111',  kyc:'pending',  service:'diaspora_estate',  advisor:toby._id,  willStatus:'draft'    },
    { fn:'Funke',     ln:'Bello',    email:'funke.bello@gmail.com',    phone:'+18321111111',   kyc:'flagged',  service:'trust_will',       advisor:tunde._id, willStatus:'approved' },
    { fn:'Kemi',      ln:'Adesanya', email:'kemi.adesanya@gmail.com',  phone:'+2348033333333', kyc:'verified', service:'will',             advisor:toby._id,  willStatus:'executed' },
    { fn:'Babatunde', ln:'Fashola',  email:'b.fashola@gmail.com',      phone:'+2348044444444', kyc:'verified', service:'corporate_legacy', advisor:tunde._id, willStatus:'review'   },
    { fn:'Amara',     ln:'Diallo',   email:'amara.diallo@gmail.com',   phone:'+33611111111',   kyc:'pending',  service:'will',             advisor:toby._id,  willStatus:'draft'    },
  ];

  const clients = [];
  for (const d of clientsData) {
    try {
      const c = await User.create({
        firstName: d.fn, lastName: d.ln, email: d.email, phone: d.phone,
        password: 'Client@1234', role: 'client',
        hasPaid: true, subscriptionExpiry: new Date(Date.now() + 365*24*60*60*1000),
        isVerified: true, isActive: true,
        kycStatus: d.kyc, serviceType: d.service,
        assignedAdvisor: d.advisor,
        onboardingComplete: d.kyc === 'verified',
        onboardingStep: d.kyc === 'verified' ? 5 : 2,
        profile: {
          dateOfBirth: new Date('1985-06-15'), nationality: 'Nigerian',
          maritalStatus: 'married', address: { city: 'Lagos', country: 'Nigeria' },
          children: 2, dependents: 2,
        },
      });
      clients.push({ user: c, willStatus: d.willStatus, advisor: d.advisor });
    } catch(e) { logger.error(`Client failed: ${d.email} — ${e.message}`); }
  }
  logger.info(`Created ${clients.length} clients`);

  // ── Sample notifications (so the bell isn't empty on first login) ──
  await Notification.deleteMany({});
  for (const { user, advisor } of clients) {
    try {
      await Notification.create([
        { recipient: user._id, type: 'payment_confirmed', title: 'Subscription activated 🎉',
          body: 'Your ₦10,000 annual subscription is now active.', link: '/dashboard',
          isRead: false, createdAt: new Date(Date.now() - 2*60*60*1000) },
        { recipient: user._id, type: 'advisor_assigned', title: 'Advisor assigned',
          body: 'A dedicated estate advisor has been assigned to your account.', link: '/dashboard',
          isRead: false, createdAt: new Date(Date.now() - 26*60*60*1000) },
        { recipient: user._id, type: 'will_status', title: 'Will under review',
          body: 'Your advisor is reviewing your will.', link: '/will-status',
          isRead: true, readAt: new Date(), createdAt: new Date(Date.now() - 3*24*60*60*1000) },
      ]);
    } catch(e) { logger.error(`Notifications failed for ${user.email}: ${e.message}`); }
  }
  logger.info('Created sample notifications');

  // ── Wills ─────────────────────────────────────────────────────
  for (const { user, willStatus, advisor } of clients) {
    try {
      await Will.create({
        client: user._id, advisor,
        willType: 'simple_will', status: willStatus,
        assets: [
          { type: 'real_estate', description: '3-bedroom flat, Lekki Phase 1', estimatedValue: 45000000, ownershipType: 'sole', location: 'Lagos, Nigeria' },
          { type: 'bank_account', description: 'GTBank Savings Account', estimatedValue: 2500000, institution: 'GTBank' },
        ],
        beneficiaries: [
          { firstName: 'Amaka', lastName: user.lastName, relationship: 'Spouse', allocationPct: 50 },
          { firstName: 'Chisom', lastName: user.lastName, relationship: 'Child', allocationPct: 30 },
          { firstName: 'Emeka', lastName: user.lastName, relationship: 'Child', allocationPct: 20 },
        ],
        executor: { type: 'professional' },
        declarationAccuracy: true, declarationLegal: true, declarationNDPA: true,
        declarationSignedAt: new Date(),
        reviewDueDate: new Date(Date.now() + 10 * 86400000),
        ...(willStatus === 'executed' && { executedAt: new Date(Date.now() - 5 * 86400000) }),
      });
    } catch(e) { logger.error(`Will failed for ${user.email}: ${e.message}`); }
  }
  logger.info('Created wills');

  // ── Invoices ──────────────────────────────────────────────────
  if (clients.length >= 5) {
    const invoiceData = [
      { client: clients[0].user._id, desc: 'Will & Trust Package',  amount: 285000, status: 'pending', days:  4 },
      { client: clients[1].user._id, desc: 'Will Creation',         amount: 120000, status: 'paid',    days: -6 },
      { client: clients[3].user._id, desc: 'Trust Administration',  amount: 450000, status: 'overdue', days:-14 },
      { client: clients[4].user._id, desc: 'Annual Subscription',   amount:  85000, status: 'paid',    days:-19 },
      { client: clients[2].user._id, desc: 'Diaspora Package',      amount: 320000, status: 'pending', days: 18 },
    ];
    for (const inv of invoiceData) {
      try {
        await Invoice.create({
          client: inv.client,
          lineItems: [{ description: inv.desc, quantity: 1, unitPrice: inv.amount, total: inv.amount }],
          subtotal: inv.amount,
          vatAmount: +(inv.amount * 0.075).toFixed(2),
          total: +(inv.amount * 1.075).toFixed(2),
          status: inv.status,
          dueDate: new Date(Date.now() + inv.days * 86400000),
          ...(inv.status === 'paid' && { paidAt: new Date(Date.now() - 2 * 86400000), paymentMethod: 'bank_transfer' }),
          createdBy: toby._id,
        });
      } catch(e) { logger.error(`Invoice failed: ${e.message}`); }
    }
    logger.info('Created invoices');
  }

  // ── Products ──────────────────────────────────────────────────
  const productsData = [
    { name:'Vitamin C 1000mg (90 Tablets)',   category:'supplement',   price:2500,  stock:200, description:'High-strength Vitamin C supplement for immune support and antioxidant protection. NAFDAC registered.', shortDesc:'Immune support, 1000mg, 90 tablets', manufacturer:'Emzor Pharmaceuticals',   nafdacNo:'A7-0140', unit:'tablets', isFeatured:true,  avgRating:4.8, reviewCount:214, thumbnail:'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?w=600&q=80' },
    { name:'Moringa Leaf Capsules (60 caps)', category:'herbal',       price:3800,  stock:150, description:'Pure Moringa oleifera leaf powder capsules. Rich in vitamins, minerals and amino acids.',              shortDesc:'Organic moringa, 60 capsules',       manufacturer:'Green Nature Nigeria',     nafdacNo:'A7-1234', unit:'capsules',                  avgRating:4.6, reviewCount:89,  thumbnail:'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=600&q=80' },
    { name:'Paracetamol 500mg (24 Tablets)',  category:'otc',          price:350,   stock:500, description:'Fast-acting pain relief and fever reducer. Suitable for adults and children over 12.',                 shortDesc:'Pain relief & fever, 24 tablets',   manufacturer:'May & Baker Nigeria',      nafdacNo:'A4-0022', unit:'tablets',                  avgRating:4.9, reviewCount:312, thumbnail:'https://images.unsplash.com/photo-1550572017-edd951b55104?w=600&q=80' },
    { name:'Calcium + Vitamin D3 (60 Tabs)', category:'supplement',   price:4200,  discountPrice:3500, stock:120, description:'Combined calcium and Vitamin D3 supplement for strong bones and teeth.',          shortDesc:'Bone health, 60 tablets',           manufacturer:'Fidson Healthcare',        nafdacNo:'A7-0890', unit:'tablets', isFeatured:true,  avgRating:4.7, reviewCount:156, thumbnail:'https://images.unsplash.com/photo-1628771065518-0d82f1938462?w=600&q=80' },
    { name:'Zinc 50mg Capsules (60 caps)',    category:'supplement',   price:3000,  stock:80,  description:'Zinc supplement for immune function, wound healing, and reproductive health.',                          shortDesc:'Immune & reproductive health',       manufacturer:'Greenlife Pharmaceuticals',nafdacNo:'A7-0556', unit:'capsules',                  avgRating:4.5, reviewCount:67,  thumbnail:'https://images.unsplash.com/photo-1559757148-5c350d0d3c56?w=600&q=80' },
    { name:'Baby Multivitamin Drops (30ml)',  category:'baby_care',    price:4800,  stock:60,  description:'Complete multivitamin drops for infants and toddlers aged 0–3 years.',                                  shortDesc:'Infant vitamins, 0–3 years',        manufacturer:'Sanofi Nigeria',           nafdacNo:'A7-2341', unit:'ml',                        avgRating:4.9, reviewCount:78,  thumbnail:'https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?w=600&q=80' },
    { name:'Amoxicillin 500mg (21 Capsules)',category:'prescription',  price:1800,  stock:200, description:'Broad-spectrum antibiotic for treatment of bacterial infections. Requires a valid prescription.',       shortDesc:'Antibiotic, prescription required',  manufacturer:'Neimeth International',   nafdacNo:'A4-0078', unit:'capsules', isPrescriptionRequired:true, avgRating:4.4, reviewCount:43, thumbnail:'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?w=600&q=80' },
    { name:'Garlic & Ginger Herbal Blend',    category:'herbal',       price:2200,  stock:90,  description:'Natural herbal blend of garlic and ginger extracts. Supports cardiovascular health and immunity.',     shortDesc:'Heart & immune support',            manufacturer:'Patanjali Nigeria',        nafdacNo:'A7-3312', unit:'capsules',                  avgRating:4.3, reviewCount:55,  thumbnail:'https://images.unsplash.com/photo-1615485290382-441e4d049cb5?w=600&q=80' },
    { name:'Salbutamol Inhaler 100mcg',       category:'prescription', price:2600,  stock:45,  description:'Bronchodilator inhaler for relief of asthma and bronchospasm.',                                         shortDesc:'Asthma relief inhaler',             manufacturer:'GlaxoSmithKline Nigeria',  nafdacNo:'A4-0190', unit:'pieces',  isPrescriptionRequired:true, avgRating:4.8, reviewCount:92, thumbnail:'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=600&q=80' },
    { name:'Omega-3 Fish Oil (60 Softgels)',  category:'supplement',   price:5500,  discountPrice:4800, stock:110, description:'High-potency Omega-3 fish oil with EPA and DHA for heart, brain and joint health.', shortDesc:'Heart & brain health, 60 softgels', manufacturer:'Pharma-Deko',              nafdacNo:'A7-0712', unit:'capsules', isFeatured:true,  avgRating:4.7, reviewCount:134, thumbnail:'https://images.unsplash.com/photo-1544991875-5dc1b05f1168?w=600&q=80' },
    { name:'Digital Blood Pressure Monitor',  category:'device',       price:18500, stock:30,  description:'Automatic upper arm blood pressure monitor with large display. Stores up to 60 readings.',             shortDesc:'Upper arm, 60-reading memory',       manufacturer:'Omron Healthcare',         nafdacNo:'C4-0034', unit:'pieces',                    avgRating:4.6, reviewCount:88,  thumbnail:'https://images.unsplash.com/photo-1631815588090-d4bfec5b1ccb?w=600&q=80' },
    { name:'Ibuprofen 400mg (24 Tablets)',    category:'otc',          price:550,   stock:300, description:'Anti-inflammatory pain relief for headaches, muscle pain and fever. Take with food or milk.',          shortDesc:'Anti-inflammatory, 24 tablets',     manufacturer:'Swiss Pharma Nigeria',     nafdacNo:'A4-0156', unit:'tablets',                   avgRating:4.7, reviewCount:203, thumbnail:'https://images.unsplash.com/photo-1550572017-edd951b55104?w=600&q=80' },
  ];

  let prodCount = 0;
  for (const pd of productsData) {
    try {
      await Product.create({ ...pd, seller: tunde._id, isApproved: true, isActive: true, totalSold: Math.floor(Math.random() * 200) });
      prodCount++;
    } catch(e) { logger.error(`Product failed: "${pd.name}" — ${e.message}`); }
  }
  logger.info(`Seeded ${prodCount}/${productsData.length} products`);

  // ── Properties ────────────────────────────────────────────────
  const propertiesData = [
    { title:'4-Bedroom Duplex, Lekki Phase 1',        type:'residential', listingType:'sale',     price:85000000,  depositAmount:8500000,  bedrooms:4, bathrooms:4, areaSqm:280,  description:'Stunning 4-bedroom duplex in the heart of Lekki Phase 1 with modern finishes, fitted kitchen, and 24-hour security.', location:{ address:'15 Admiralty Way', city:'Lekki', state:'Lagos', country:'Nigeria' }, amenities:['swimming_pool','gym','security','generator','cctv'], isFeatured:true,  thumbnail:'https://images.unsplash.com/photo-1580587771525-78b9dba3b914?w=800&q=80' },
    { title:'Office Space, Victoria Island',          type:'commercial',  listingType:'rent',     price:8500000,   depositAmount:4250000,  areaSqm:450,             description:'Premium open-plan office space on the 5th floor of a Grade-A building on Victoria Island.', location:{ address:'22 Sanusi Fafunwa St', city:'Victoria Island', state:'Lagos', country:'Nigeria' }, amenities:['carport','security','generator','air_conditioning','elevator'], isFeatured:true, thumbnail:'https://images.unsplash.com/photo-1497366216548-37526070297c?w=800&q=80' },
    { title:'3 Plots of Land, Epe',                  type:'land',        listingType:'sale',     price:12000000,  depositAmount:1200000,  areaSqm:1620,            description:'Three contiguous plots with Certificate of Occupancy in a fast-developing area of Epe.', location:{ address:'Km 12 Epe Expressway', city:'Epe', state:'Lagos', country:'Nigeria' }, amenities:['gate','security'], thumbnail:'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=800&q=80' },
    { title:'3-Bedroom Apartment Shortlet, Ikoyi',   type:'residential', listingType:'shortlet', price:250000,    depositAmount:500000,   bedrooms:3, bathrooms:3, areaSqm:180,  description:'Luxuriously furnished 3-bedroom apartment available for shortlet with smart TV, WiFi, and housekeeping.', location:{ address:'7 Alfred Rewane Road', city:'Ikoyi', state:'Lagos', country:'Nigeria' }, amenities:['internet','generator','air_conditioning','security'], thumbnail:'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=800&q=80' },
    { title:'5-Bedroom Mansion, Banana Island',      type:'residential', listingType:'sale',     price:450000000, depositAmount:45000000, bedrooms:5, bathrooms:6, areaSqm:650,  description:'Magnificent 5-bedroom mansion with private pool, cinema room, and smart home automation.', location:{ address:'Banana Island Estate', city:'Banana Island', state:'Lagos', country:'Nigeria' }, amenities:['swimming_pool','security','generator','air_conditioning','cctv'], isFeatured:true, thumbnail:'https://images.unsplash.com/photo-1613977257363-707ba9348227?w=800&q=80' },
    { title:'Warehouse, Apapa Industrial Layout',    type:'commercial',  listingType:'rent',     price:12000000,  depositAmount:6000000,  areaSqm:2000,            description:'Warehouse with 8-metre clear height, 3 loading bays, and 3-phase power. Ideal for logistics.', location:{ address:'Plot 14 Apapa Industrial Layout', city:'Apapa', state:'Lagos', country:'Nigeria' }, amenities:['gate','security','cctv'], thumbnail:'https://images.unsplash.com/photo-1553413077-190dd305871c?w=800&q=80' },
  ];

  let propCount = 0;
  for (const pd of propertiesData) {
    try {
      await Property.create({ ...pd, seller: tunde._id, isApproved: true, isActive: true, status: 'available' });
      propCount++;
    } catch(e) { logger.error(`Property failed: "${pd.title}" — ${e.message}`); }
  }
  logger.info(`Seeded ${propCount}/${propertiesData.length} properties`);

  logger.info('');
  logger.info('✅  Seed complete!');
  logger.info('   Super Admin : toby@mygreencourage.com / Admin@1234');
  logger.info('   Admin       : tunde@greencourage.ng   / Admin@1234');
  logger.info('   Clients     : *@gmail.com             / Client@1234');
  logger.info('');

  await mongoose.connection.close();
  process.exit(0);
};

seed().catch(err => {
  console.error('Seed failed:', err.message);
  console.error(err.stack);
  process.exit(1);
});
