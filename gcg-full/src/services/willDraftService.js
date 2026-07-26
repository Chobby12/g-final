// ── Will draft service: auto-generates a legal-style draft from the client's data ──
// Used on questionnaire submission (primary) and on KYC approval (safety net).
const Will = require('../models/Will');
// ── Auto-generate a drafted will document from the client's questionnaire ──
const cloudinary = require('../config/cloudinary');
const { willStatusChanged } = require('../services/notificationService');
const { sendEmail: _sendEmail, templates: _templates } = require('../services/emailService');
const _logger = require('../utils/logger');

const _uploadHtml = (html, folder) => new Promise((resolve, reject) => {
  const s = cloudinary.uploader.upload_stream(
    { folder, resource_type: 'raw', public_id: `will-draft-${Date.now()}.html` },
    (err, result) => err ? reject(err) : resolve(result)
  );
  s.end(Buffer.from(html, 'utf8'));
});

const _naira = n => '\u20a6' + (n || 0).toLocaleString('en-NG');

async function autoDraftWill(client, adminId, opts = {}) {
  const will = await Will.findOne({ client: client._id }).sort('-updatedAt');
  if (!will) return; // nothing to draft yet — client hasn't completed the questionnaire
  // Skip if a draft exists, UNLESS a regeneration was explicitly requested
  // (e.g. the client uploaded new supporting documents).
  if (will.versions && will.versions.length > 0 && !opts.regenerate) return;
  // Never regenerate a will the client has already signed
  if (['executed', 'revoked'].includes(will.status)) return;

  // Supporting documents the client has uploaded — listed as a schedule in the will
  let docs = [];
  try {
    const Document = require('../models/Document');
    docs = await Document.find({ client: client._id, isDeleted: false })
      .select('originalName category status createdAt')
      .sort('createdAt');
  } catch (e) { /* schedule is best-effort */ }

  const esc = s => String(s || '').replace(/[<>&]/g, ch => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[ch]));
  const assets = will.assets || [];
  const benefs = (will.beneficiaries || []).filter(b => !b.isContingent);
  const contingent = (will.beneficiaries || []).filter(b => b.isContingent);
  const ex = will.executor || {};
  const fullName = `${client.firstName} ${client.lastName}`;

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Last Will and Testament — ${esc(fullName)} (DRAFT)</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; max-width: 720px; margin: 40px auto; padding: 0 24px; color: #1a1a1a; line-height: 1.75; }
  .draft-banner { background:#fdf6e7; border:1.5px solid #e5c980; border-radius:8px; padding:12px 18px; font-size:14px; color:#7a5a1e; margin-bottom:32px; font-family: Arial, sans-serif; }
  h1 { text-align:center; font-size:26px; letter-spacing:.04em; } h2 { font-size:17px; margin-top:34px; border-bottom:1px solid #ccc; padding-bottom:6px; }
  .sig { margin-top:60px; } .sig-line { border-top:1px solid #333; width:280px; margin-top:48px; padding-top:6px; font-size:13px; }
  table { width:100%; border-collapse:collapse; font-size:14.5px; } td, th { border:1px solid #ccc; padding:8px 12px; text-align:left; }
</style></head><body>
<div class="draft-banner"><strong>DRAFT ${new Date().toLocaleDateString('en-NG',{day:'numeric',month:'long',year:'numeric'})}</strong> — Prepared by Green Courage Global for review. This document is not executed until reviewed, approved and signed.</div>
<h1>Last Will and Testament<br>of ${esc(fullName)}</h1>
<p>I, <strong>${esc(fullName)}</strong>${client.clientId ? ' (Client ID: ' + esc(client.clientId) + ')' : ''}, being of sound mind and disposing memory, do hereby make, publish and declare this to be my Last Will and Testament, revoking all wills and codicils previously made by me.</p>
<h2>Article I — Declarations</h2>
<p>I declare that the information I have provided to Green Courage Global concerning my estate is accurate to the best of my knowledge${will.declarationSignedAt ? ', as affirmed on ' + new Date(will.declarationSignedAt).toLocaleDateString('en-NG',{day:'numeric',month:'long',year:'numeric'}) : ''}.</p>
<h2>Article II — Assets</h2>
${assets.length ? '<table><tr><th>Description</th><th>Type</th><th>Estimated Value</th></tr>' + assets.map(a => '<tr><td>' + esc(a.description) + '</td><td>' + esc((a.type||'').replace(/_/g,' ')) + '</td><td>' + (a.estimatedValue ? _naira(a.estimatedValue) : '—') + '</td></tr>').join('') + '</table>' : '<p><em>Asset schedule to be completed with your advisor.</em></p>'}
<h2>Article III — Beneficiaries</h2>
${benefs.length ? '<table><tr><th>Name</th><th>Relationship</th><th>Allocation</th></tr>' + benefs.map(b => '<tr><td>' + esc(b.firstName + ' ' + b.lastName) + '</td><td>' + esc(b.relationship) + '</td><td>' + (b.allocationPct||0) + '%</td></tr>').join('') + '</table>' : '<p><em>Beneficiary schedule to be completed with your advisor.</em></p>'}
${contingent.length ? '<p>Contingent beneficiar' + (contingent.length===1?'y':'ies') + ': ' + contingent.map(b => esc(b.firstName + ' ' + b.lastName) + ' (' + esc(b.relationship) + ')').join(', ') + '.</p>' : ''}
<h2>Article IV — Executor</h2>
<p>${ex.type === 'personal'
  ? 'I appoint <strong>' + esc((ex.firstName||'') + ' ' + (ex.lastName||'')) + '</strong> (' + esc(ex.relationship||'personal executor') + ') as the Executor of this Will.'
  : 'I appoint <strong>Green Courage Global</strong> to act as professional Executor of this Will.'}</p>
<h2>Article V — Schedule of Supporting Documents</h2>
${docs.length ? '<p>The following documents have been lodged with Green Courage Global in support of this Will:</p><table><tr><th>Document</th><th>Type</th><th>Status</th><th>Lodged</th></tr>' + docs.map(d => '<tr><td>' + esc(d.originalName) + '</td><td>' + esc(String(d.category || '').replace(/_/g,' ')) + '</td><td>' + esc(d.status) + '</td><td>' + new Date(d.createdAt).toLocaleDateString('en-NG') + '</td></tr>').join('') + '</table>' : '<p><em>No supporting documents lodged at the time of drafting.</em></p>'}
<h2>Article VI — Residuary Estate</h2>
<p>All the rest, residue and remainder of my estate, I give to my beneficiaries in the proportions set out in Article III.</p>
<div class="sig">
  <div class="sig-line">Testator: ${esc(fullName)}</div>
  <div class="sig-line">Witness 1</div>
  <div class="sig-line">Witness 2</div>
</div>
</body></html>`;

  const result = await _uploadHtml(html, `gcg-will-drafts/${client._id}`);

  const nextVersion = (will.versions?.length || 0) + 1;
  will.versions.push({
    version: nextVersion,
    draftUrl: result.secure_url,
    notes: opts.reason || (nextVersion === 1
      ? 'Initial draft auto-generated from your questionnaire'
      : 'Draft regenerated'),
    createdBy: adminId,
  });
  if (will.status === 'submitted') {
    will.status = 'review';
    will.statusHistory.push({ status: 'review', changedBy: adminId, note: 'Drafting started (auto)' });
  }
  await will.save();

  await willStatusChanged(client._id, `draft v${nextVersion} ready`, will._id);
  try {
    await _sendEmail({ to: client.email, ..._templates.willStatusUpdate(client.firstName, 'drafted',
      nextVersion === 1
        ? 'The first draft of your will has been prepared and is ready to read on your Will Status page.'
        : `Version ${nextVersion} of your will has been prepared, reflecting your latest documents. It is ready to read on your Will Status page.`) });
  } catch (e) { _logger.error('Draft email failed:', e.message); }
}


module.exports = { autoDraftWill };
