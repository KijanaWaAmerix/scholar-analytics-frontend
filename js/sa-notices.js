/* SuperAdmin — announcements + support inbox */
const saUser = Auth.getUser();
if (!saUser || saUser.role !== 'superadmin') window.location.href = 'sa-login.html';
const nameEl = document.getElementById('saAdminName');
if (nameEl) nameEl.textContent = saUser?.fullName?.split(' ')[0] || 'SuperAdmin';
document.getElementById('saLogoutBtn')?.addEventListener('click', () => { Auth.clearSession(); window.location.href = 'sa-login.html'; });

const msgOf = r => (r && r.data && r.data.message) || 'Failed';

async function loadSchoolsPick() {
  const r = await API.get('/superadmin/schools?limit=500');
  const sel = document.getElementById('anSchools');
  const list = (r.ok && (r.data.schools || [])) || [];
  sel.innerHTML = list.map(s => `<option value="${escapeHtml(s._id)}">${escapeHtml(s.schoolName || '')}</option>`).join('');
}

async function loadAnnouncements() {
  const r = await API.get('/superadmin/announcements');
  const el = document.getElementById('anList');
  const list = (r.ok && r.data.announcements) || [];
  el.innerHTML = list.length ? list.map(a => `<div style="border-top:1px solid #ddd;padding:6px 0;">
      <strong>${escapeHtml(a.title)}</strong> <em>(${escapeHtml(a.level)} · ${a.schools && a.schools.length ? a.schools.length + ' school(s)' : 'all schools'}${a.expiresAt ? ' · until ' + escapeHtml(new Date(a.expiresAt).toLocaleDateString()) : ''})</em>
      <div>${escapeHtml(a.message)}</div>
      <button class="btn-cancel" data-del="${escapeHtml(a._id)}">Remove</button></div>`).join('') : 'None.';
  el.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Remove this announcement?')) return;
    await API.delete('/superadmin/announcements/' + b.dataset.del);
    loadAnnouncements();
  }));
}

document.getElementById('anSend').addEventListener('click', async () => {
  const out = document.getElementById('anMsgOut');
  const schools = Array.from(document.getElementById('anSchools').selectedOptions).map(o => o.value);
  const r = await API.post('/superadmin/announcements', {
    title: document.getElementById('anTitle').value, message: document.getElementById('anMsg').value,
    level: document.getElementById('anLevel').value, days: Number(document.getElementById('anDays').value), schools,
  });
  out.style.color = r.ok ? '#1e7e34' : '#b3261e';
  out.textContent = r.ok ? 'Sent.' : msgOf(r);
  if (r.ok) { document.getElementById('anTitle').value = ''; document.getElementById('anMsg').value = ''; loadAnnouncements(); }
});

let st = '';
async function loadTickets() {
  const r = await API.get('/superadmin/support' + (st ? '?status=' + st : ''));
  const el = document.getElementById('tkList');
  const list = (r.ok && r.data.tickets) || [];
  el.innerHTML = list.length ? list.map(t => `<div style="border-top:1px solid #ddd;padding:8px 0;">
      <strong>${escapeHtml(t.subject)}</strong> <em>(${escapeHtml(t.status)})</em>
      <div style="font-size:0.8rem;color:var(--text-soft);">${escapeHtml((t.school && t.school.schoolName) || '')} · ${escapeHtml(t.userName || '')} · ${escapeHtml(new Date(t.createdAt).toLocaleString())}</div>
      <div>${escapeHtml(t.message)}</div>
      ${(t.replies || []).map(p => `<div style="margin-left:12px;color:#1a5276;">↳ ${escapeHtml(p.from)}: ${escapeHtml(p.text)}</div>`).join('')}
      ${t.status === 'closed' ? '' : `<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">
        <input class="input" style="flex:1;min-width:180px;" maxlength="2000" placeholder="Reply…" data-in="${escapeHtml(t._id)}"/>
        <button class="btn-cancel" data-reply="${escapeHtml(t._id)}">Reply</button>
        <button class="btn-cancel" data-close="${escapeHtml(t._id)}">Close</button></div>`}
    </div>`).join('') : 'No reports.';
  el.querySelectorAll('[data-reply]').forEach(b => b.addEventListener('click', async () => {
    const inp = el.querySelector('[data-in="' + b.dataset.reply + '"]');
    if (!inp.value.trim()) return;
    const r2 = await API.post('/superadmin/support/' + b.dataset.reply + '/reply', { text: inp.value });
    if (!r2.ok) { alert(msgOf(r2)); return; }
    loadTickets();
  }));
  el.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', async () => {
    await API.patch('/superadmin/support/' + b.dataset.close + '/close', {});
    loadTickets();
  }));
}
document.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { st = b.dataset.st; loadTickets(); }));

loadSchoolsPick(); loadAnnouncements(); loadTickets();
