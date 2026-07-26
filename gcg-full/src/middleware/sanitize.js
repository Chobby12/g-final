// ── Query/body sanitisation against NoSQL operator injection ──
// Express's default query parser (qs) turns `?field[$ne]=x` into an OBJECT,
// which lands directly inside Mongo filters as an operator. This strips any
// key beginning with '$' (Mongo operators) or containing '.' (path traversal
// into sub-documents) from query, body and params — recursively.
const scrub = (value, depth = 0) => {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(v => scrub(v, depth + 1));
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (k.startsWith('$') || k.includes('.')) continue; // drop operator / dotted keys
    clean[k] = scrub(v, depth + 1);
  }
  return clean;
};

const sanitizeRequest = (req, res, next) => {
  // req.query is a getter in Express 5 — mutate in place rather than reassign
  if (req.query && typeof req.query === 'object') {
    const cleaned = scrub(req.query);
    for (const k of Object.keys(req.query)) if (!(k in cleaned)) delete req.query[k];
    for (const [k, v] of Object.entries(cleaned)) {
      try { req.query[k] = v; } catch (e) { /* read-only getter — parser already simple */ }
    }
  }
  if (req.body && typeof req.body === 'object') req.body = scrub(req.body);
  if (req.params && typeof req.params === 'object') req.params = scrub(req.params);
  next();
};

// Escape user text before it goes into a $regex so a crafted pattern can't
// hang the database (ReDoS) or change matching semantics.
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { sanitizeRequest, escapeRegex };
