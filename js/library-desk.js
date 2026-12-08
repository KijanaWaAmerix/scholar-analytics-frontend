/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Library desk (librarian only)
   Connected to: GET /api/library/overview and the confirm / reject calls
═══════════════════════════════════════════════════════════ */

const user = requireAuth(['librarian']);
if (!user) throw new Error('Not authenticated');

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

$('deskWho').textContent = user.fullName || '';
$('deskLogout').addEventListener('click', () => { Auth.clearSession(); window.location.href = 'login.html'; });

let loans = [];
const base = (l) => `/library/class/${l.classId}/subject/${l.subjectId}/loans/${l.id}`;

const render = () => {
  const pending = loans.filter((l) => l.status === 'return_pending');
  $('deskPending').textContent = pending.length;
  $('deskPendingBody').innerHTML = pending.length
    ? pending.map((l) => `<tr>
        <td>${esc(l.className)}</td><td>${esc(l.subjectName)}</td><td>${esc(l.title)}</td>
        <td>${esc(l.studentName)}</td><td>${esc(l.returnSentByName || '')}</td>
        <td><button class="lib-btn go" data-ok="${l.id}">Book is back</button><button class="lib-btn no" data-no="${l.id}">Not returned</button></td></tr>`).join('')
    : '<tr><td colspan="6" class="lib-empty">Nothing waiting to be checked.</td></tr>';

  const q = $('deskFind').value.trim().toLowerCase();
  const out = loans.filter((l) => l.status === 'issued'
    && (!q || `${l.studentName} ${l.title}`.toLowerCase().includes(q)));
  $('deskOutBody').innerHTML = out.length
    ? out.map((l) => `<tr><td>${esc(l.className)}</td><td>${esc(l.subjectName)}</td><td>${esc(l.title)}</td>
        <td>${esc(l.studentName)}</td><td>${fmt(l.issuedOn)}</td></tr>`).join('')
    : '<tr><td colspan="5" class="lib-empty">No books out.</td></tr>';
};

const load = async () => {
  const r = await API.get('/library/overview');
  if (!r?.ok) { showToast(r?.data?.message || 'Could not load the library.', 'error'); return; }
  loans = r.data.loans || [];
  render();
};

$('deskFind').addEventListener('input', render);

$('deskPendingBody').addEventListener('click', async (e) => {
  const ok = e.target.closest('[data-ok]');
  const no = e.target.closest('[data-no]');
  const loan = loans.find((l) => l.id === (ok || no)?.dataset[ok ? 'ok' : 'no']);
  if (!loan) return;
  if (ok) {
    const r = await API.post(`${base(loan)}/confirm`, {});
    if (!r?.ok) { showToast(r?.data?.message || 'Could not clear it.', 'error'); return; }
    showToast(r.data.message || 'Cleared.', 'success');
  } else {
    const note = prompt('Why is it not accepted? (optional, for example: torn cover)') ?? null;
    if (note === null) return;
    const r = await API.post(`${base(loan)}/reject`, { note });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not send it back.', 'error'); return; }
    showToast('Sent back to the teacher.', 'success');
  }
  load();
});

load();
