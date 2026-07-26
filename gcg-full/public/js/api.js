
/* ── XSS: escape any user-controlled text before it enters innerHTML ──
   Client-supplied values (names, filenames, product titles, notes) are rendered
   inside admin templates; without escaping, a malicious client could execute
   script in an ADMIN's authenticated session (privilege escalation). */
function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
window.esc = esc;

/* For user text placed inside a JS string inside an HTML attribute
   (e.g. onclick="fn('HERE')"). The browser HTML-decodes the attribute BEFORE
   the JS parser sees it, so we JS-escape first, then HTML-escape the result. */
function escAttr(v) {
  if (v === null || v === undefined) return '';
  const js = String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[\r\n]/g, ' ');
  return js.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
window.escAttr = escAttr;

/*
 * SECURITY: Tokens are stored in httpOnly cookies — JavaScript on this page
 * cannot read them. The browser sends them automatically on every same-origin
 * request. This eliminates the XSS token-theft risk that localStorage carries.
 *
 * What we DO store in localStorage: the user's display data (name, clientId,
 * role). This is non-sensitive — it is only used to populate the UI before
 * the first API call returns. The server re-validates the token on every
 * request; if the display data is stale, the next /auth/me call corrects it.
 *
 * Cookie config (set by authController.js):
 *   gcg_access  — httpOnly, sameSite=strict, secure=true(prod), maxAge 7d
 *   gcg_refresh — httpOnly, sameSite=strict, secure=true(prod), maxAge 30d
 *
 * CSRF: sameSite=strict already blocks cross-site requests from forging
 * cookies. No separate CSRF token is required for same-origin apps.
 */

const BASE_URL = '/api/v1';

/* ── Input sanitizer ─────────────────────────────── */
function _esc(str) {
  const d = document.createElement('div');
  d.appendChild(document.createTextNode(String(str || '')));
  return d.innerHTML;
}

/* ── Validators ──────────────────────────────────── */
function _validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
function _validPhone(p) { return /^\+?[0-9\s\-()\\u202F]{7,20}$/.test(p); }

/* ── Session ─────────────────────────────────────────
   Tokens live in httpOnly cookies — never readable here.
   We only cache the user object (display data) in localStorage.
─────────────────────────────────────────────────── */
const _session = {
  get user() {
    try { return JSON.parse(localStorage.getItem('gcg_user')); }
    catch { return null; }
  },

  /* Called after successful OTP verification — stores user for UI, not tokens */
  setUser(user) {
    localStorage.setItem('gcg_user', JSON.stringify(user));
  },

  /* Called on logout or 401 — clears UI cache and one-time OTP state */
  clear() {
    ['gcg_user',
     'gcg_otp_userId', 'gcg_otp_purpose', 'gcg_otp_hint',
     'gcg_will_id'].forEach(k => {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    });
  },
};

/* ── Core fetch ──────────────────────────────────────
   credentials:'include' tells the browser to attach the
   gcg_access httpOnly cookie on every same-origin request.
   No Authorization header needed or set.
─────────────────────────────────────────────────── */
async function _fetch(path, opts = {}, retry = true) {
  const headers = { 'Content-Type': 'application/json', ...opts.headers };

  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers,
    credentials: 'include', // send gcg_access cookie automatically
  });

  if (res.status === 401 && retry) {
    const ok = await _refreshTokens();
    if (ok) return _fetch(path, opts, false);
    _session.clear();
    window.location.href = '/login';
    return null;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Error ${res.status}`);
    err.status = res.status; err.data = data; throw err;
  }
  return data;
}

/* ── Token refresh ───────────────────────────────────
   POSTs to /auth/refresh with credentials:'include'.
   The browser sends gcg_refresh cookie automatically.
   The server rotates the cookie — no token in response body.
─────────────────────────────────────────────────── */
async function _refreshTokens() {
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include', // sends gcg_refresh cookie
    });
    return res.ok;
  } catch { return false; }
}

/* ── Button loading state ────────────────────────── */
function _btnLoading(btn, loading) {
  if (!btn) return;
  if (loading) {
    btn._text = btn.textContent;
    btn.textContent = 'Please wait…';
    btn.disabled = true;
  } else {
    btn.textContent = btn._text || 'Submit';
    btn.disabled = false;
  }
}

/* ── Populate sidebar / greeting from cached user ── */
function _fillUserInfo() {
  const u = _session.user;
  if (!u) return;
  const nameEl  = document.getElementById('sidebar-user-name');
  const idEl    = document.getElementById('sidebar-user-id');
  const initEl  = document.getElementById('sidebar-user-initial');
  const greetEl = document.getElementById('dash-greeting');
  if (nameEl)  nameEl.textContent  = `${u.firstName} ${u.lastName}`;
  if (idEl)    idEl.textContent    = u.clientId || '';
  if (initEl)  initEl.textContent  = (u.firstName || '?')[0].toUpperCase();
  if (greetEl) greetEl.textContent = `Good day, ${u.firstName} 👋`;
}

/* ═══════════════════════════════════════════════════
   PUBLIC NAMESPACE — GCG
═══════════════════════════════════════════════════ */
const GCG = {
  _fetch,
  session: _session,
  btnLoading: _btnLoading,

  /* Portal / admin pages call this on load.
     Checks cached user for instant redirect — actual auth
     enforced by the httpOnly cookie on every API call. */
  requireAuth() {
    if (!_session.user) {
      window.location.href = '/login';
      return false;
    }
    _fillUserInfo();
    return true;
  },

  /* ── Auth ── */
  AuthAPI: {
    register:  body => _fetch('/auth/register',      { method: 'POST', body: JSON.stringify(body) }),
    login:     body => _fetch('/auth/login',          { method: 'POST', body: JSON.stringify(body) }),
    google:    credential => _fetch('/auth/google',    { method: 'POST', body: JSON.stringify({ credential }) }),
    verifyOTP: body => _fetch('/auth/verify-otp',     { method: 'POST', body: JSON.stringify(body) }),
    resendOTP: body => _fetch('/auth/resend-otp',     { method: 'POST', body: JSON.stringify(body) }),
    forgotPassword: email => _fetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
    resetPassword:  body  => _fetch('/auth/reset-password',  { method: 'POST', body: JSON.stringify(body) }),

    async logout() {
      try {
        // Cookie sent automatically — no need to pass refreshToken in body
        await _fetch('/auth/logout', { method: 'POST' });
      } catch { /* server clears cookies regardless */ }
      _session.clear();
      window.location.href = '/login';
    },
  },

  /* ── Client ── */
  ClientAPI: {
    getMe:         ()     => _fetch('/auth/me'),
    updateProfile: body   => _fetch('/clients/me/profile', { method: 'PATCH', body: JSON.stringify(body) }),
  },

  /* ── Wills ── */
  WillAPI: {
    getMyWills: ()        => _fetch('/wills'),
    create:     body      => _fetch('/wills',       { method: 'POST',  body: JSON.stringify(body) }),
    update:     (id,body) => _fetch(`/wills/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    sign:       (id,body) => _fetch(`/wills/${id}/sign`, { method: 'POST', body: JSON.stringify(body) }),
    requestChanges: (id,body) => _fetch(`/wills/${id}/request-changes`, { method: 'POST', body: JSON.stringify(body) }),
    approveDraft:   (id)      => _fetch(`/wills/${id}/approve-draft`, { method: 'POST' }),
  },

  /* ── Documents ── */
  NotificationAPI: {
    list:    ()   => _fetch('/notifications'),
    count:   ()   => _fetch('/notifications/count'),
    markRead:(id) => _fetch(`/notifications/${id}/read`, { method:'PATCH' }),
    readAll: ()   => _fetch('/notifications/read-all', { method:'PATCH' }),
  },

  CallAPI: {
    schedule: (body) => _fetch('/call-requests', { method:'POST', body: JSON.stringify(body) }),
    mine:     ()     => _fetch('/call-requests/mine'),
  },

  DocumentAPI: {
    list:   ()  => _fetch('/documents'),
    delete: id  => _fetch(`/documents/${id}`, { method: 'DELETE' }),
    viewUrl: id => _fetch(`/documents/${id}/view-url`),

    async upload(formData) {
      // Must use raw fetch (not _fetch) for multipart — but still include cookies.
      const doFetch = () => fetch(`${BASE_URL}/documents`, {
        method: 'POST',
        credentials: 'include', // httpOnly cookie sent automatically
        body: formData,
        // Do NOT set Content-Type — browser sets it with boundary for multipart
      });

      let res = await doFetch();

      // If the access token expired (401), refresh once and retry — otherwise the
      // upload would intermittently fail on sessions where the token has lapsed.
      if (res.status === 401) {
        const refreshed = await _refreshTokens();
        if (refreshed) res = await doFetch();
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const e = new Error(data.message || 'Upload failed');
        e.status = res.status; throw e;
      }
      return data;
    },

    async download(id, name) {
      // The backend 302-redirects to a signed Cloudinary URL. We must NOT fetch()+blob()
      // it, because the browser blocks reading a cross-origin (Cloudinary) response body
      // due to CORS. Instead, navigate to the same-origin /download route via a hidden
      // anchor — the browser follows the redirect as a top-level navigation, which is
      // not CORS-restricted, and the Content-Disposition: attachment header triggers the save.
      const a = document.createElement('a');
      a.href = `${BASE_URL}/documents/${id}/download`;
      if (name) a.download = name;
      a.target = '_blank';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    },
  },

  /* ── Invoices ── */
  InvoiceAPI: {
    list: () => _fetch('/invoices'),
  },
};

/* ── E-Commerce APIs ── */
GCG.ProductAPI = {
  list:    (p={})    => GCG._fetch(`/products?${new URLSearchParams(p)}`),
  get:     id        => GCG._fetch(`/products/${id}`),
  create:  body      => GCG._fetch('/products',       { method:'POST',  body:JSON.stringify(body) }),
  update:  (id,body) => GCG._fetch(`/products/${id}`, { method:'PATCH', body:JSON.stringify(body) }),
  remove:  id        => GCG._fetch(`/products/${id}`, { method:'DELETE' }),
  mine:    (p={})    => GCG._fetch(`/products/seller/mine?${new URLSearchParams(p)}`),
  pending: ()        => GCG._fetch('/products/admin/pending'),
  approve: (id,app)  => GCG._fetch(`/products/${id}/approve`, { method:'PATCH', body:JSON.stringify({ approve:app }) }),
  review:  (id,body) => GCG._fetch(`/products/${id}/reviews`, { method:'POST',  body:JSON.stringify(body) }),
};

GCG.PropertyAPI = {
  list:    (p={})    => GCG._fetch(`/properties?${new URLSearchParams(p)}`),
  get:     id        => GCG._fetch(`/properties/${id}`),
  create:  body      => GCG._fetch('/properties',       { method:'POST',  body:JSON.stringify(body) }),
  update:  (id,body) => GCG._fetch(`/properties/${id}`, { method:'PATCH', body:JSON.stringify(body) }),
  remove:  id        => GCG._fetch(`/properties/${id}`, { method:'DELETE' }),
  mine:    ()        => GCG._fetch('/properties/seller/mine'),
  pending: ()        => GCG._fetch('/properties/admin/pending'),
  approve: (id,app)  => GCG._fetch(`/properties/${id}/approve`, { method:'PATCH', body:JSON.stringify({ approve:app }) }),
};

GCG.OrderAPI = {
  list:         (p={}) => GCG._fetch(`/orders?${new URLSearchParams(p)}`),
  get:          id     => GCG._fetch(`/orders/${id}`),
  create:       body   => GCG._fetch('/orders',              { method:'POST',  body:JSON.stringify(body) }),
  updateStatus: (id,b) => GCG._fetch(`/orders/${id}/status`, { method:'PATCH', body:JSON.stringify(b) }),
  stats:        ()     => GCG._fetch('/orders/stats'),
};

GCG.PaymentAPI = {
  initialize: body => GCG._fetch('/payments/initialize', { method:'POST', body:JSON.stringify(body) }),
  verify:     ref  => GCG._fetch('/payments/verify',     { method:'POST', body:JSON.stringify({ reference:ref }) }),
};

/* ── Cart ────────────────────────────────────────────
   Cart items are non-sensitive (product IDs + quantities).
   localStorage is fine here — no auth tokens involved.
─────────────────────────────────────────────────── */
GCG.Cart = GCG.Cart || {
  _key: 'gcg_cart',
  get()             { try { return JSON.parse(localStorage.getItem(this._key)) || []; } catch { return []; } },
  save(c)           { localStorage.setItem(this._key, JSON.stringify(c)); },
  count()           { return this.get().reduce((s,i) => s + i.quantity, 0); },
  total()           { return this.get().reduce((s,i) => s + i.price * i.quantity, 0); },
  clear()           { localStorage.removeItem(this._key); },
  remove(productId) { const c = this.get().filter(i => i.productId !== productId); this.save(c); return c; },
  add(item) {
    const cart = this.get();
    const idx  = cart.findIndex(c => c.productId === item.productId);
    if (idx >= 0) {
      cart[idx].quantity = item.quantity != null ? item.quantity : cart[idx].quantity + 1;
    } else {
      cart.push({ ...item, quantity: item.quantity || 1 });
    }
    this.save(cart); return cart;
  },
  updateQty(productId, qty) {
    const c = this.get();
    const i = c.findIndex(x => x.productId === productId);
    if (i >= 0) c[i].quantity = Math.max(1, qty);
    this.save(c); return c;
  },
};

/* ── Image Upload API ────────────────────────────────
   Multipart upload — raw fetch with credentials:'include'
   so the httpOnly gcg_access cookie is sent.
─────────────────────────────────────────────────── */
GCG.ImageAPI = {
  async upload(files, entityType = 'img') {
    const formData = new FormData();
    Array.from(files).forEach(f => formData.append('images', f));
    formData.append('entityType', entityType);

    const res = await fetch(`${BASE_URL}/uploads/images`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
      // No Content-Type header — browser sets multipart/form-data with boundary
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.message || 'Upload failed');
      e.status = res.status; throw e;
    }
    return data;
  },

  // Delete by Cloudinary public_id (returned from upload as publicIds[])
  async delete(publicId) {
    const res = await fetch(`${BASE_URL}/uploads/images/${encodeURIComponent(publicId)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Delete failed');
    return data;
  },
};
