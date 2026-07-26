# Green Courage Global — Backend API

Production-ready Node.js/Express REST API for the Green Courage Global estate planning platform.

---

## Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 18+ |
| Framework | Express 4 |
| Database | MongoDB + Mongoose |
| Auth | JWT (access + refresh tokens) + OTP (email + SMS) |
| Email | Nodemailer (SMTP) |
| SMS | Twilio |
| File uploads | Multer (disk storage) |
| Validation | express-validator |
| Logging | Winston |
| Security | Helmet, CORS, express-rate-limit |

---

## Project Structure

```
gcg-backend/
├── src/
│   ├── config/
│   │   └── database.js          # MongoDB connection
│   ├── controllers/
│   │   ├── authController.js    # Register, OTP, login, refresh, logout, password reset
│   │   ├── clientController.js  # Client CRUD, KYC, onboarding, admin stats
│   │   ├── willController.js    # Will CRUD, pipeline, beneficiaries, assets
│   │   ├── documentController.js# File upload, review, download, delete
│   │   └── invoiceController.js # Invoice CRUD, payments, reminders
│   ├── middleware/
│   │   ├── auth.js              # authenticate, authorize, ownsResource
│   │   ├── validate.js          # express-validator rules
│   │   ├── upload.js            # Multer config
│   │   └── errorHandler.js      # AppError, asyncHandler, global error handler
│   ├── models/
│   │   ├── User.js              # Client + admin accounts, OTP, KYC state
│   │   ├── Will.js              # Will content, pipeline, assets, beneficiaries
│   │   ├── Document.js          # Uploaded files with access logs
│   │   ├── Invoice.js           # Invoices and payment tracking
│   │   └── Audit.js             # Immutable 7-year audit trail
│   ├── routes/
│   │   ├── auth.js
│   │   ├── clients.js
│   │   ├── wills.js
│   │   ├── documents.js         # also exports invRouter
│   │   └── audit.js
│   ├── services/
│   │   ├── emailService.js      # Branded HTML email templates
│   │   ├── smsService.js        # Twilio SMS wrapper
│   │   └── auditService.js      # Audit log helper
│   └── utils/
│       ├── jwt.js               # Token creation/verification
│       ├── logger.js            # Winston logger
│       └── seed.js              # Development seed data
├── uploads/                     # Uploaded files (add to .gitignore)
├── logs/                        # Winston log files
├── .env.example                 # Environment template
├── package.json
└── README.md
```

---

## Quick Start

### 1. Install dependencies
```bash
cd gcg-backend
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
# Edit .env with your MongoDB URI, SMTP credentials, Twilio keys, etc.
```

### 3. Seed the database (development)
```bash
npm run seed
```

### 4. Start the server
```bash
npm run dev     # development (nodemon)
npm start       # production
```

The API will be available at `http://localhost:5000/api/v1`

---

## Authentication Flow

```
1. POST /auth/register        → creates account, sends OTP
2. POST /auth/verify-otp      → verifies OTP, returns JWT pair
3. POST /auth/login           → validates password, sends OTP
4. POST /auth/verify-otp      → verifies login OTP, returns JWT pair
5. POST /auth/refresh         → rotate refresh token, get new access token
6. POST /auth/logout          → invalidate refresh token
```

All protected routes require:
```
Authorization: Bearer <accessToken>
```

---

## API Reference

### Auth — `/api/v1/auth`

| Method | Route | Auth | Description |
|--------|-------|------|-------------|
| POST | `/register` | — | Register new client |
| POST | `/verify-otp` | — | Verify OTP (register or login) |
| POST | `/resend-otp` | — | Resend OTP |
| POST | `/login` | — | Login (triggers OTP) |
| POST | `/refresh` | — | Rotate tokens |
| POST | `/logout` | ✓ | Invalidate session |
| POST | `/forgot-password` | — | Send password reset email |
| POST | `/reset-password` | — | Set new password |
| GET | `/me` | ✓ | Get current user |

### Clients — `/api/v1/clients`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/` | Admin | List all clients (paginated, filterable) |
| GET | `/:id` | Admin/Self | Get client profile + will + docs + invoices |
| PATCH | `/me/profile` | Client | Update profile (onboarding steps) |
| PATCH | `/:id/kyc` | Admin | Verify/flag/reject KYC |
| PATCH | `/:id/suspend` | Admin | Suspend or reinstate account |
| PATCH | `/:id/advisor` | Admin | Assign/reassign advisor |
| GET | `/admin/stats` | Admin | Dashboard overview stats |
| GET | `/advisors` | Admin | List advisors with client counts |

### Wills — `/api/v1/wills`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/` | Admin/Client | List wills |
| POST | `/` | Client | Create will |
| GET | `/:id` | Admin/Client | Get will details |
| PATCH | `/:id` | Admin/Client | Update content (assets, beneficiaries, executor) |
| PATCH | `/:id/status` | Admin | Move through pipeline |
| POST | `/:id/flag` | Admin | Flag will for review |
| POST | `/:id/note` | Admin | Add internal note |
| GET | `/stats` | Admin | Pipeline stats for dashboard |

### Documents — `/api/v1/documents`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| POST | `/` | Client | Upload files (multipart/form-data, field: `files`) |
| GET | `/` | Admin/Client | List documents |
| GET | `/:id` | Admin/Client | Document metadata |
| GET | `/:id/download` | Admin/Client | Download file |
| PATCH | `/:id/review` | Admin | Set review status |
| DELETE | `/:id` | Admin/Client | Soft delete |
| GET | `/stats` | Admin/Client | Storage stats |

### Invoices — `/api/v1/invoices`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| POST | `/` | Admin | Create invoice |
| GET | `/` | Admin/Client | List invoices |
| GET | `/:id` | Admin/Client | Invoice detail |
| PATCH | `/:id/mark-paid` | Admin | Record payment |
| POST | `/:id/remind` | Admin | Send payment reminder email |
| GET | `/finance-summary` | Admin | Revenue dashboard data |

### Audit — `/api/v1/audit`

| Method | Route | Role | Description |
|--------|-------|------|-------------|
| GET | `/` | Admin | Query audit log (filterable by action, actor, date range) |

---

## Request Examples

### Register
```http
POST /api/v1/auth/register
Content-Type: application/json

{
  "firstName": "Chidi",
  "lastName": "Okafor",
  "email": "chidi@example.com",
  "phone": "+2348012345678",
  "password": "Secure@1234",
  "ndpaConsent": "true"
}
```

### Upload Document
```http
POST /api/v1/documents
Authorization: Bearer <token>
Content-Type: multipart/form-data

files: [file1.pdf, file2.jpg]
category: identity
description: National ID card
```

### Update Will (Onboarding Step 3 — Assets)
```http
PATCH /api/v1/wills/:id
Authorization: Bearer <token>
Content-Type: application/json

{
  "assets": [
    {
      "type": "real_estate",
      "description": "3-bedroom flat, Lekki Phase 1, Lagos",
      "estimatedValue": 45000000,
      "ownershipType": "sole",
      "location": "Lagos, Nigeria"
    },
    {
      "type": "bank_account",
      "description": "GTBank Savings Account",
      "institution": "GTBank",
      "estimatedValue": 2500000
    }
  ]
}
```

### Move Will Through Pipeline (Admin)
```http
PATCH /api/v1/wills/:id/status
Authorization: Bearer <adminToken>
Content-Type: application/json

{
  "status": "approved",
  "note": "All documents verified. Will approved for execution."
}
```

---

## Security Features

- **JWT access tokens** (7-day expiry) + **refresh tokens** (30-day, rotated on use)
- **Refresh token reuse detection** — all sessions invalidated on reuse
- **OTP 2FA** on every login (email + SMS)
- **bcrypt** password hashing (cost 12)
- **Rate limiting** — global (100 req/15min) + auth routes (10 req/15min)
- **Helmet** security headers
- **CORS** whitelist
- **Input validation** on all endpoints
- **Ownership checks** — clients can only access their own data
- **Soft deletes** for documents (data not lost)
- **7-year audit trail** with NDPA compliance notes
- **SHA-256 checksums** on uploaded files

---

## Environment Variables

See `.env.example` for all required variables. Key ones:

| Variable | Description |
|----------|-------------|
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Access token signing key (min 32 chars) |
| `JWT_REFRESH_SECRET` | Refresh token signing key (different from above) |
| `SMTP_*` | Email server credentials |
| `TWILIO_*` | SMS credentials |
| `CLIENT_URL` | Frontend URL (for CORS + email links) |

---

## Seed Accounts

After running `npm run seed`:

| Role | Email | Password |
|------|-------|----------|
| Super Admin | adaeze@greencourage.ng | Admin@1234 |
| Admin | tunde@greencourage.ng | Admin@1234 |
| Client (×7) | *@gmail.com | Client@1234 |

---

## Production Checklist

- [ ] Set `NODE_ENV=production`
- [ ] Use MongoDB Atlas with connection string
- [ ] Set strong `JWT_SECRET` and `JWT_REFRESH_SECRET` (32+ chars, different values)
- [ ] Configure real SMTP credentials (SendGrid, Mailgun, etc.)
- [ ] Configure Twilio credentials
- [ ] Set `CLIENT_URL` and `ADMIN_URL` to real domains
- [ ] Enable file encryption at rest (S3 with SSE, or custom AES wrapper)
- [ ] Add reverse proxy (nginx) with SSL termination
- [ ] Set up PM2 or Docker for process management
- [ ] Configure MongoDB backups
- [ ] Set up log aggregation (e.g. Datadog, Papertrail)
