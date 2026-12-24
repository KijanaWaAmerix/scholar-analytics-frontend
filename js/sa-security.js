/* SuperAdmin — Security: change own login + audit trail / login history */
const saUser = Auth.getUser();
if (!saUser || saUser.role !== 'superadmin') window.location.href = 'sa-login.html';

const nameEl = document.getElementById('saAdminName');
if (nameEl) nameEl.textContent = saUser?.fullName?.split(' ')[0] || 'SuperAdmin';
document.getElementById('saLogoutBtn')?.addEventListener('click', () => {
  Auth.clearSession();
  window.location.href = 'sa-login.html';
});

let kind = '', page = 1, pages = 1;

async function loadAudit() {
  const body = document.getElementById('auditBody');
  try {
    const r = await API.get('/superadmin/audit?page=' + page + (kind ? '&kind=' + kind : ''));
    if (!r.ok) throw new Error((r.data && r.data.message) || 'error');
    const res = r.data;
    pages = res.pages || 1;
    const rows = res.logs || [];
    body.innerHTML = rows.length ? rows.map(l => `<tr>
      <td>${escapeHtml(new Date(l.createdAt).toLocaleString())}</td>
      <td>${escapeHtml(l.actorEmail || '')}</td>
      <td>${escapeHtml(l.action || '')}</td>
      <td>${escapeHtml(l.detail ? JSON.stringify(l.detail) : '')}${l.targetId ? ' · ' + escapeHtml(l.targetId) : ''}</td>
      <td>${escapeHtml(l.ip || '')}</td></tr>`).join('')
      : '<tr><td colspan="5">Nothing recorded yet.</td></tr>';
    document.getElementById('auditPage').textContent = 'Page ' + page + ' of ' + pages;
  } catch (e) {
    body.innerHTML = '<tr><td colspan="5">Could not load: ' + escapeHtml(e.message || 'error') + '</td></tr>';
  }
}

document.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => {
  kind = b.dataset.kind; page = 1; loadAudit();
}));
document.getElementById('auditPrev').addEventListener('click', () => { if (page > 1) { page--; loadAudit(); } });
document.getElementById('auditNext').addEventListener('click', () => { if (page < pages) { page++; loadAudit(); } });

document.getElementById('saveCreds').addEventListener('click', async () => {
  const msg = document.getElementById('credMsg');
  const body = { currentPassword: document.getElementById('curPw').value };
  const e = document.getElementById('newEmail').value.trim();
  const p = document.getElementById('newPw').value;
  if (e) body.newEmail = e;
  if (p) body.newPassword = p;
  msg.style.color = '#b3261e';
  if (!body.currentPassword) { msg.textContent = 'Enter your current password.'; return; }
  if (!e && !p) { msg.textContent = 'Enter a new email or a new password.'; return; }
  try {
    const r = await API.put('/superadmin/me', body);
    if (!r.ok) { msg.textContent = (r.data && r.data.message) || 'Could not save.'; return; }
    msg.style.color = '#1e7e34';
    msg.textContent = 'Saved. Signing you out — log in with the new details.';
    setTimeout(() => { Auth.clearSession(); window.location.href = 'sa-login.html'; }, 1500);
  } catch (err) {
    msg.textContent = err.message || 'Could not save.';
  }
});

loadAudit();
