/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Library desk (librarian only)
   Connected to: /api/library/options, /overview, and the batch calls
   The librarian issues numbered books to a class, then receives them
   back by number and sees issued versus returned.
═══════════════════════════════════════════════════════════ */

const user = requireAuth(['librarian']);
if (!user) throw new Error('Not authenticated');

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const tail = (no) => Number((String(no).match(/(\d+)(?:\s*\/\s*\d{4})?\s*$/) || [])[1]) || 0;

$('deskWho').textContent = user.fullName || '';
$('deskLogout').addEventListener('click', () => { Auth.clearSession(); window.location.href = 'login.html'; });

let classes = [];
let batches = [];
const open = new Set();   /* batches the librarian has opened */

/* ───── numbers typed or generated ───── */
const numbersFromForm = () => {
  const list = $('isList').value.split(',').map((x) => x.trim()).filter(Boolean);
  if (list.length) return { numbers: list };
  return { prefix: $('isPrefix').value, year: $('isYear').value, from: $('isFrom').value, to: $('isTo').value };
};

const previewNumbers = () => {
  const n = numbersFromForm();
  const el = $('isPreview');
  if (n.numbers) { el.textContent = `${n.numbers.length} books: ${n.numbers.slice(0, 4).join(', ')}${n.numbers.length > 4 ? ' …' : ''}`; return; }
  const a = Number(n.from), b = Number(n.to), pre = String(n.prefix || '').trim().toUpperCase();
  if (!pre || !a || !b || b < a) { el.textContent = 'Fill in the code and the numbers to see the books.'; return; }
  const yr = n.year ? `/${n.year}` : '';
  el.textContent = `${b - a + 1} books: ${pre} ${a}${yr} … ${pre} ${b}${yr}`;
};
['isPrefix', 'isYear', 'isFrom', 'isTo', 'isList'].forEach((id) => $(id).addEventListener('input', previewNumbers));

/* ───── class and subject ───── */
const loadOptions = async () => {
  const r = await API.get('/library/options');
  classes = r?.data?.classes || [];
  $('isClass').innerHTML = '<option value="">Choose class</option>'
    + classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
};
$('isClass').addEventListener('change', () => {
  const c = classes.find((x) => x.id === $('isClass').value);
  $('isSubject').disabled = !c;
  $('isSubject').innerHTML = '<option value="">Choose subject</option>'
    + (c ? c.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('') : '');
});

$('issueForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = $('isClass').value, s = $('isSubject').value, title = $('isTitle').value.trim();
  if (!c || !s) { showToast('Choose the class and the subject.', 'warning'); return; }
  if (title.length < 2) { showToast('Write the name of the book.', 'warning'); return; }
  $('isGo').disabled = true;
  const r = await API.post(`/library/class/${c}/subject/${s}/batches`, { title, ...numbersFromForm() });
  $('isGo').disabled = false;
  if (!r?.ok) { showToast(r?.data?.message || 'Could not issue the books.', 'error'); return; }
  showToast(r.data.message || 'Books issued.', 'success');
  open.add(r.data.batch?.id);
  load();
});

/* ───── issued versus returned ───── */
const holders = (c) => c.holders.map((h) => esc(h.studentName)).join(', ') || '—';
const tag = (c) => ({
  issued: '<span class="lib-tag out">With teacher</span>',
  allocated: '<span class="lib-tag out">With learner</span>',
  return_pending: '<span class="lib-tag wait">Sent back, check it</span>',
  received: '<span class="lib-tag good">Received</span>',
}[c.status]);

const render = () => {
  const q = $('deskFind').value.trim().toLowerCase();
  const total = batches.reduce((n, b) => n + b.summary.pending, 0);
  $('deskPending').textContent = total;
  const shown = batches.filter((b) => !q
    || `${b.className} ${b.subjectName} ${b.title}`.toLowerCase().includes(q)
    || b.copies.some((c) => `${c.no} ${c.holders.map((h) => h.studentName).join(' ')}`.toLowerCase().includes(q)));
  if (!shown.length) { $('deskBatches').innerHTML = '<p class="lib-empty">No books issued yet. Use the form above.</p>'; return; }

  $('deskBatches').innerHTML = shown.map((b) => {
    const s = b.summary;
    const isOpen = open.has(b.id) || s.pending > 0 || q;
    const rows = b.copies.slice().sort((x, y) => tail(x.no) - tail(y.no)).map((c) => `<tr>
        <td>${c.status === 'received' ? '' : `<input type="checkbox" data-pick="${esc(c.no)}"${c.status === 'return_pending' ? ' checked' : ''}/>`}</td>
        <td><b>${esc(c.no)}</b></td><td>${holders(c)}</td><td>${tag(c)}</td></tr>`).join('');
    const missing = b.copies.filter((c) => c.status !== 'received').length;
    return `<div class="lib-batch" data-key="${b.classId}/${b.subjectId}/${b.id}">
      <div class="lib-batch-head"><h4>${esc(b.title)}</h4><small>${esc(b.className)} · ${esc(b.subjectName)} · issued ${fmt(b.issuedOn)}</small></div>
      <div class="lib-chips">
        <span class="lib-chip">Issued ${s.total}</span>
        <span class="lib-chip good">Received back ${s.received}</span>
        <span class="lib-chip ${missing ? 'bad' : 'good'}">Not yet back ${s.outstanding}</span>
        <span class="lib-chip">With learners ${s.allocated} (${s.learners} learners)</span>
        <span class="lib-chip">With teacher ${s.free}</span>
        <span class="lib-chip warn">Waiting to be checked ${s.pending}</span>
      </div>
      <div class="lib-bar"><button class="lib-btn" data-toggle="1">${isOpen ? 'Hide the books' : 'Show the books'}</button></div>
      <div ${isOpen ? '' : 'hidden'} data-body="1">
        <div class="lib-table-wrap"><table class="lib-table">
          <thead><tr><th></th><th>Book no.</th><th>Learner(s)</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="lib-bar">
          <button class="lib-btn" data-sel="waiting">Tick the books waiting to be checked</button>
          <button class="lib-btn" data-sel="all">Tick all not yet back</button>
          <button class="lib-btn go" data-ok="1">Received (counted)</button>
          <button class="lib-btn no" data-no="1">Not returned</button>
        </div>
      </div></div>`;
  }).join('');
};

const load = async () => {
  const r = await API.get('/library/overview');
  if (!r?.ok) { showToast(r?.data?.message || 'Could not load the library.', 'error'); return; }
  batches = r.data.batches || [];
  render();
};
$('deskFind').addEventListener('input', render);

$('deskBatches').addEventListener('click', async (e) => {
  const card = e.target.closest('[data-key]');
  if (!card) return;
  const [classId, subjectId, batchId] = card.dataset.key.split('/');
  const b = batches.find((x) => x.id === batchId);
  const ticked = () => [...card.querySelectorAll('input[data-pick]:checked')].map((x) => x.dataset.pick);

  if (e.target.closest('[data-toggle]')) {
    const body = card.querySelector('[data-body]');
    body.hidden = !body.hidden;
    if (body.hidden) open.delete(batchId); else open.add(batchId);
    e.target.closest('[data-toggle]').textContent = body.hidden ? 'Show the books' : 'Hide the books';
    return;
  }
  const sel = e.target.closest('[data-sel]');
  if (sel) {
    const want = new Set(b.copies.filter((c) => (sel.dataset.sel === 'waiting' ? c.status === 'return_pending' : c.status !== 'received')).map((c) => c.no));
    card.querySelectorAll('input[data-pick]').forEach((x) => { x.checked = want.has(x.dataset.pick); });
    return;
  }
  const base = `/library/class/${classId}/subject/${subjectId}/batches/${batchId}`;
  if (e.target.closest('[data-ok]')) {
    const numbers = ticked();
    if (!numbers.length) { showToast('Tick the books you have received.', 'warning'); return; }
    const r = await API.post(`${base}/receive`, { numbers });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not receive them.', 'error'); return; }
    showToast(r.data.message || 'Received.', 'success');
    open.add(batchId); load();
  } else if (e.target.closest('[data-no]')) {
    const numbers = ticked();
    if (!numbers.length) { showToast('Tick the books that were not returned.', 'warning'); return; }
    const note = prompt('Why is it not accepted? (optional, for example: torn cover)');
    if (note === null) return;
    const r = await API.post(`${base}/reject`, { numbers, note });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not send it back.', 'error'); return; }
    showToast('Sent back to the teacher.', 'success');
    open.add(batchId); load();
  }
});

loadOptions();
load();
