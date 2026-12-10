/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Library desk (librarian only)
   Connected to: /api/library/options, /overview, /saved and the batch calls
   The librarian issues books to a class (a name and a count), sees the
   book numbers and learners the teachers write, receives the returns,
   and prints or downloads the lists. Every printed list is also saved
   in the cloud so it can be opened again any time.
═══════════════════════════════════════════════════════════ */

const user = requireAuth(['librarian']);
if (!user) throw new Error('Not authenticated');

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

$('deskWho').textContent = user.fullName || '';
$('deskLogout').addEventListener('click', () => { Auth.clearSession(); window.location.href = 'login.html'; });

let classes = [];
let batches = [];
const open = new Set();

/* ───── issue books: a name and a count ───── */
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
  const c = $('isClass').value, s = $('isSubject').value, title = $('isTitle').value.trim(), count = Number($('isCount').value);
  if (!c || !s) { showToast('Choose the class and the subject.', 'warning'); return; }
  if (title.length < 2) { showToast('Write the name of the book.', 'warning'); return; }
  if (!count || count < 1) { showToast('Write how many books are issued.', 'warning'); return; }
  $('isGo').disabled = true;
  const r = await API.post(`/library/class/${c}/subject/${s}/batches`, { title, count });
  $('isGo').disabled = false;
  if (!r?.ok) { showToast(r?.data?.message || 'Could not issue the books.', 'error'); return; }
  showToast(r.data.message || 'Books issued.', 'success');
  open.add(r.data.batch?.id);
  $('isTitle').value = ''; $('isCount').value = '';
  load();
});

/* ───── issued versus given versus returned ───── */
const STATUS = {
  out: '<span class="lib-tag out">With learner</span>',
  pending: '<span class="lib-tag wait">Sent back, check it</span>',
  returned: '<span class="lib-tag good">Returned</span>',
};
const byCode = (x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }) || x.studentName.localeCompare(y.studentName);

const render = () => {
  const q = $('deskFind').value.trim().toLowerCase();
  $('deskPending').textContent = batches.reduce((n, b) => n + b.summary.pending, 0);
  const shown = batches.filter((b) => !q
    || `${b.className} ${b.subjectName} ${b.title}`.toLowerCase().includes(q)
    || b.loans.some((l) => `${l.code} ${l.studentName}`.toLowerCase().includes(q)));
  if (!shown.length) { $('deskBatches').innerHTML = '<p class="lib-empty">No books issued yet. Use the form above.</p>'; return; }

  $('deskBatches').innerHTML = shown.map((b) => {
    const s = b.summary;
    const isOpen = open.has(b.id) || s.pending > 0 || q;
    const rows = b.loans.slice().sort(byCode).map((l) => `<tr>
        <td>${l.status === 'returned' ? '' : `<input type="checkbox" data-pick="${l.id}"${l.status === 'pending' ? ' checked' : ''}/>`}</td>
        <td><b>${esc(l.code)}</b></td><td>${esc(l.studentName)}</td><td>${fmt(l.givenOn)}</td><td>${STATUS[l.status] || ''}</td></tr>`).join('')
      || '<tr><td colspan="5" class="lib-empty">The teacher has not given out any books yet.</td></tr>';
    return `<div class="lib-batch" data-key="${b.classId}/${b.subjectId}/${b.id}">
      <div class="lib-batch-head"><h4>${esc(b.title)}</h4><small>${esc(b.className)} · ${esc(b.subjectName)} · issued ${fmt(b.issuedOn)}</small></div>
      <div class="lib-chips">
        <span class="lib-chip">Issued ${s.issued}</span>
        <span class="lib-chip good">Given out ${s.given} (${s.learners} learners)</span>
        <span class="lib-chip">Not yet given ${s.notGiven}</span>
        <span class="lib-chip warn">Waiting to be checked ${s.pending}</span>
        <span class="lib-chip good">Returned ${s.returned}</span>
        <span class="lib-chip ${s.notReturned ? 'bad' : 'good'}">Not returned ${s.notReturned}</span>
      </div>
      <div class="lib-bar">
        <button class="lib-btn" data-toggle="1">${isOpen ? 'Hide the list' : 'Show the list'}</button>
        <button class="lib-btn dl" data-print="issued">Print list</button>
        <button class="lib-btn dl" data-pdf="issued">PDF</button>
        <button class="lib-btn no" data-pdf="lost">Not returned list (PDF)</button>
        <button class="lib-btn no" data-csv="lost">Not returned list (Excel/CSV)</button>
        <button class="lib-btn" data-count="1">Change count</button>
      </div>
      <div ${isOpen ? '' : 'hidden'} data-body="1">
        <div class="lib-table-wrap"><table class="lib-table">
          <thead><tr><th></th><th>Book number</th><th>Learner</th><th>Given</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="lib-bar">
          <button class="lib-btn" data-sel="waiting">Tick the ones waiting to be checked</button>
          <button class="lib-btn" data-sel="all">Tick all not yet returned</button>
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

/* the list is built on the server and a copy is saved in B2, then shown here */
const makeList = async (classId, subjectId, batchId, kind) => {
  const r = await API.post(`/library/class/${classId}/subject/${subjectId}/batches/${batchId}/snapshot`, { kind });
  if (!r?.ok) { showToast(r?.data?.message || 'Could not make the list.', 'error'); return null; }
  showToast('List saved in the cloud.', 'success');
  loadSaved();
  return r.data.snapshot;
};

$('deskBatches').addEventListener('click', async (e) => {
  const card = e.target.closest('[data-key]');
  if (!card) return;
  const [classId, subjectId, batchId] = card.dataset.key.split('/');
  const b = batches.find((x) => x.id === batchId);
  const ticked = () => [...card.querySelectorAll('input[data-pick]:checked')].map((x) => x.dataset.pick);
  const base = `/library/class/${classId}/subject/${subjectId}/batches/${batchId}`;

  const tg = e.target.closest('[data-toggle]');
  if (tg) {
    const body = card.querySelector('[data-body]');
    body.hidden = !body.hidden;
    if (body.hidden) open.delete(batchId); else open.add(batchId);
    tg.textContent = body.hidden ? 'Show the list' : 'Hide the list';
    return;
  }
  const sel = e.target.closest('[data-sel]');
  if (sel) {
    const want = new Set(b.loans.filter((l) => (sel.dataset.sel === 'waiting' ? l.status === 'pending' : l.status !== 'returned')).map((l) => l.id));
    card.querySelectorAll('input[data-pick]').forEach((x) => { x.checked = want.has(x.dataset.pick); });
    return;
  }
  const pr = e.target.closest('[data-print]');
  const pd = e.target.closest('[data-pdf]');
  const cv = e.target.closest('[data-csv]');
  if (pr || pd || cv) {
    const kind = (pr || pd || cv).dataset.print || (pr || pd || cv).dataset.pdf || (pr || pd || cv).dataset.csv;
    const snap = await makeList(classId, subjectId, batchId, kind);
    if (!snap) return;
    if (pr) LibraryPrint.print(snap); else if (pd) LibraryPrint.pdf(snap); else LibraryPrint.csv(snap);
    return;
  }
  if (e.target.closest('[data-count]')) {
    const v = prompt(`How many books were issued in total? (now ${b.summary.issued})`, String(b.summary.issued));
    if (v === null) return;
    const r = await API.post(`${base}/count`, { count: Number(v) });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not change the count.', 'error'); return; }
    showToast('Count updated.', 'success'); load();
    return;
  }
  if (e.target.closest('[data-ok]')) {
    const loanIds = ticked();
    if (!loanIds.length) { showToast('Tick the books you have received.', 'warning'); return; }
    const r = await API.post(`${base}/receive`, { loanIds });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not receive them.', 'error'); return; }
    showToast(r.data.message || 'Received.', 'success');
    open.add(batchId); load();
  } else if (e.target.closest('[data-no]')) {
    const loanIds = ticked();
    if (!loanIds.length) { showToast('Tick the books that were not returned.', 'warning'); return; }
    const note = prompt('Why is it not accepted? (optional, for example: torn cover)');
    if (note === null) return;
    const r = await API.post(`${base}/reject`, { loanIds, note });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not send it back.', 'error'); return; }
    showToast('Sent back to the teacher.', 'success');
    open.add(batchId); load();
  }
});

/* ───── saved lists in the cloud ───── */
const loadSaved = async () => {
  const r = await API.get('/library/saved');
  const list = r?.data?.saved || [];
  $('deskSaved').innerHTML = list.length
    ? list.map((x) => `<tr><td>${fmt(x.createdOn)}</td><td>${x.kind === 'lost' ? 'Not returned' : 'Books issued'}</td>
        <td>${esc(x.className)} · ${esc(x.subjectName)}</td><td>${esc(x.title)}</td><td>${x.count}</td>
        <td><button class="lib-btn dl" data-open="${esc(x.name)}" data-as="pdf">PDF</button>
            <button class="lib-btn dl" data-open="${esc(x.name)}" data-as="csv">CSV</button>
            <button class="lib-btn dl" data-open="${esc(x.name)}" data-as="print">Print</button></td></tr>`).join('')
    : '<tr><td colspan="6" class="lib-empty">Lists you print or download are kept here.</td></tr>';
};
$('deskSaved').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-open]');
  if (!b) return;
  const r = await API.get(`/library/saved/${b.dataset.open}`);
  if (!r?.ok) { showToast(r?.data?.message || 'Could not open the list.', 'error'); return; }
  const snap = r.data.snapshot;
  if (b.dataset.as === 'pdf') LibraryPrint.pdf(snap); else if (b.dataset.as === 'csv') LibraryPrint.csv(snap); else LibraryPrint.print(snap);
});

loadOptions();
load();
loadSaved();
