/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Library (teacher page)
   Connected to: /api/library/class/:class/subject/:subject
   The librarian issues books to the class (a name and a count). The teacher
   ticks one or two learners from the class list and writes the book number
   as he gives the book, then ticks the returns at the end of the year.
═══════════════════════════════════════════════════════════ */

const user = requireAuth(['admin', 'teacher']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const myId = String(user._id || user.id);

let students = [];
let batches = [];
const picked = new Set();

const path = () => `/library/class/${$('libClass').value}/subject/${$('libSubject').value}`;
const tail = (no) => Number((String(no).match(/(\d+)(?:\s*\/\s*\d{4})?\s*$/) || [])[1]) || 0;

const loadClasses = async () => {
  const r = await API.get('/classes');
  const list = r?.data?.classes || [];
  $('libClass').innerHTML = '<option value="">Choose class</option>'
    + list.map((c) => `<option value="${c._id}">${esc(c.name)}</option>`).join('');
};

const loadSubjects = async () => {
  const id = $('libClass').value;
  $('libSubject').innerHTML = '<option value="">Choose subject</option>';
  $('libSubject').disabled = !id;
  $('libWork').hidden = true;
  if (!id) return;
  const r = await API.get(`/subjects?class=${id}`);
  const list = r?.data?.subjects || [];
  $('libSubject').innerHTML = '<option value="">Choose subject</option>'
    + list.map((s) => `<option value="${s._id}">${esc(s.name)}</option>`).join('');
};

const loadStudents = async () => {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const params = new URLSearchParams({ page, limit: 200, class: $('libClass').value, status: 'active' });
    const r = await API.get(`/students?${params}`);
    if (!r?.ok) { showToast(r?.data?.message || 'Could not load the class list.', 'error'); break; }
    all.push(...(r.data.students || []));
    if (page >= (r.data.pagination?.pages || 1)) break;
  }
  students = all.sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
};

/* Which book numbers each learner holds now, across every batch of this subject */
const holdings = () => {
  const map = {};
  batches.forEach((b) => b.loans.forEach((l) => {
    if (l.status !== 'returned') (map[l.studentId] = map[l.studentId] || []).push(l.code);
  }));
  return map;
};

const renderStudents = () => {
  const q = $('libFind').value.trim().toLowerCase();
  const held = holdings();
  const rows = students.filter((s) => !q || String(s.fullName).toLowerCase().includes(q));
  $('libStudents').innerHTML = rows.length
    ? rows.map((s, i) => `<label class="lib-stu"><span class="n">${i + 1}</span>
        <input type="checkbox" value="${s._id}" ${picked.has(s._id) ? 'checked' : ''}/> ${esc(s.fullName)}
        ${held[s._id] ? `<span class="lib-held">has ${esc(held[s._id].join(', '))}</span>` : ''}</label>`).join('')
    : '<p class="lib-empty">No learners found.</p>';
  $('libPicked').textContent = picked.size ? `(${picked.size} chosen)` : '(none chosen)';
};

const STATUS = {
  out: '<span class="lib-tag out">With learner</span>',
  pending: '<span class="lib-tag wait">Waiting for librarian</span>',
  returned: '<span class="lib-tag good">Returned</span>',
};

/* After MAT 24/2025 the next suggestion is MAT 25/2025 */
const nextCode = (code) => {
  const m = String(code || '').match(/^(.*?)(\d+)(\s*\/.*)?$/);
  return m ? `${m[1]}${Number(m[2]) + 1}${m[3] || ''}` : '';
};
const suggest = {};   /* batch id → next number to offer */

const renderBatches = () => {
  $('libNone').hidden = batches.length > 0;
  $('libGiveCard').hidden = batches.length === 0;
  $('libBatches').innerHTML = batches.map((b) => {
    const s = b.summary;
    if (!(b.id in suggest)) {
      const last = b.loans.slice().sort((x, y) => String(y.givenOn).localeCompare(String(x.givenOn)))[0];
      suggest[b.id] = last ? nextCode(last.code) : '';
    }
    const rows = b.loans.slice().sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }) || x.studentName.localeCompare(y.studentName)).map((l) => {
      const mine = user.role === 'admin' || l.givenBy === myId;
      const undo = l.status === 'out' && mine ? ` <button class="lib-btn no" data-undo="${l.id}" data-batch="${b.id}" title="Given by mistake">Undo</button>` : '';
      return `<tr><td>${l.status === 'out' ? `<input type="checkbox" data-pick="${l.id}"/>` : ''}</td>
        <td><b>${esc(l.code)}</b></td><td>${esc(l.studentName)}</td><td>${fmt(l.givenOn)}</td><td>${STATUS[l.status] || ''}${undo}</td></tr>`;
    }).join('') || '<tr><td colspan="5" class="lib-empty">No books given out yet.</td></tr>';
    return `<div class="analytics-card lib-batch" data-batch="${b.id}">
      <div class="lib-batch-head"><h4>${esc(b.title)}</h4><small>Issued ${fmt(b.issuedOn)} by ${esc(b.issuedByName)}</small></div>
      <div class="lib-chips">
        <span class="lib-chip">Issued ${s.issued}</span>
        <span class="lib-chip good">Given out ${s.given} (${s.learners} learners)</span>
        <span class="lib-chip">Not yet given ${s.notGiven}</span>
        <span class="lib-chip warn">Waiting for librarian ${s.pending}</span>
        <span class="lib-chip good">Returned ${s.returned}</span>
      </div>
      <div class="lib-copy-pick">
        <input type="text" data-code="${b.id}" maxlength="24" placeholder="Book number, e.g. MAT 24/2025" value="${esc(suggest[b.id])}"/>
        <button class="btn-primary" data-give="${b.id}"><i class="fas fa-check"></i> Give book</button>
      </div>
      <div class="lib-table-wrap"><table class="lib-table">
        <thead><tr><th></th><th>Book number</th><th>Learner</th><th>Given</th><th>Status</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="lib-bar">
        <button class="lib-btn" data-all="1">Tick all</button>
        <button class="lib-btn go" data-back="${b.id}">Returned: send the ticked ones to the librarian</button>
        <button class="lib-btn dl" data-print="${b.id}">Print my list</button>
        <button class="lib-btn dl" data-pdf="${b.id}">Download PDF</button>
      </div></div>`;
  }).join('');
};

const loadShelf = async () => {
  $('libWork').hidden = true;
  if (!$('libClass').value || !$('libSubject').value) return;
  picked.clear();
  $('libWork').hidden = false;
  $('libBatches').innerHTML = '<p class="lib-empty">Loading…</p>';
  const [shelf] = await Promise.all([API.get(path()), loadStudents()]);
  if (!shelf?.ok) { showToast(shelf?.data?.message || 'Could not load the library.', 'error'); return; }
  batches = shelf.data.batches || [];
  renderStudents();
  renderBatches();
};

$('libClass').addEventListener('change', loadSubjects);
$('libSubject').addEventListener('change', loadShelf);
$('libFind').addEventListener('input', renderStudents);

$('libStudents').addEventListener('change', (e) => {
  const box = e.target;
  if (!box.matches('input[type="checkbox"]')) return;
  if (box.checked) {
    if (picked.size >= 2) { box.checked = false; showToast('A book can be shared by two learners at most.', 'warning'); return; }
    picked.add(box.value);
  } else picked.delete(box.value);
  $('libPicked').textContent = picked.size ? `(${picked.size} chosen)` : '(none chosen)';
});

$('libBatches').addEventListener('click', async (e) => {
  const give  = e.target.closest('[data-give]');
  const back  = e.target.closest('[data-back]');
  const all   = e.target.closest('[data-all]');
  const undo  = e.target.closest('[data-undo]');
  const print = e.target.closest('[data-print]');
  const pdf   = e.target.closest('[data-pdf]');
  const card  = e.target.closest('[data-batch]');
  if (!card) return;
  const batchId = card.dataset.batch;

  if (give) {
    if (!picked.size) { showToast('Tick the learner from the class list first.', 'warning'); return; }
    const code = card.querySelector(`[data-code="${batchId}"]`).value.trim();
    if (!code) { showToast('Write the number printed on the book.', 'warning'); return; }
    give.disabled = true;
    const r = await API.post(`${path()}/batches/${batchId}/give`, { studentIds: [...picked], code });
    give.disabled = false;
    if (!r?.ok) { showToast(r?.data?.message || 'Could not give the book.', 'error'); return; }
    showToast(r.data.message || 'Book given.', 'success');
    suggest[batchId] = nextCode(code);
    await loadShelf();
  } else if (all) {
    const boxes = card.querySelectorAll('input[data-pick]');
    const every = [...boxes].every((x) => x.checked);
    boxes.forEach((x) => { x.checked = !every; });
  } else if (back) {
    const loanIds = [...card.querySelectorAll('input[data-pick]:checked')].map((x) => x.dataset.pick);
    if (!loanIds.length) { showToast('Tick the learners who returned their books.', 'warning'); return; }
    if (!confirm(`Send ${loanIds.length} returned book(s) to the librarian to check?`)) return;
    const r = await API.post(`${path()}/batches/${batchId}/return`, { loanIds });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not send them back.', 'error'); return; }
    showToast(r.data.message || 'Sent to the librarian.', 'success');
    await loadShelf();
  } else if (undo) {
    if (!confirm('Remove this entry? Use this only if the book was given by mistake.')) return;
    const r = await API.post(`${path()}/batches/${batchId}/undo`, { loanId: undo.dataset.undo });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not remove it.', 'error'); return; }
    showToast('Removed.', 'success');
    await loadShelf();
  } else if (print || pdf) {
    const r = await API.post(`${path()}/batches/${batchId}/snapshot`, { kind: 'issued' });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not make the list.', 'error'); return; }
    showToast('List saved in the cloud.', 'success');
    if (print) LibraryPrint.print(r.data.snapshot); else LibraryPrint.pdf(r.data.snapshot);
  }
});

loadClasses();
