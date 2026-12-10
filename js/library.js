/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Library (teacher page)
   Connected to: /api/library/class/:class/subject/:subject
   The librarian issues numbered books to the class. The teacher ticks
   one or two learners from the class list and gives them a copy by
   number, then sends the copies back for the librarian to receive.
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

/* Which numbers each learner holds now, across every batch of this subject */
const holdings = () => {
  const map = {};
  batches.forEach((b) => b.copies.forEach((c) => c.holders.forEach((h) => {
    (map[h.studentId] = map[h.studentId] || []).push(c.no);
  })));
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

const statusTag = (c) => ({
  issued: '<span class="lib-tag out">With teacher</span>',
  allocated: '<span class="lib-tag out">With learner</span>',
  return_pending: '<span class="lib-tag wait">Waiting for librarian</span>',
  received: '<span class="lib-tag out">Received</span>',
}[c.status] || '');

const renderBatches = () => {
  $('libNone').hidden = batches.length > 0;
  $('libGiveCard').hidden = batches.length === 0;
  $('libBatches').innerHTML = batches.map((b) => {
    const s = b.summary;
    const free = b.copies.filter((c) => c.status === 'issued').sort((x, y) => tail(x.no) - tail(y.no));
    const room = b.copies.filter((c) => c.status === 'allocated' && c.holders.length < 2);
    const options = `<option value="">Next free copy${free[0] ? ` (${esc(free[0].no)})` : ''}</option>`
      + free.map((c) => `<option value="${esc(c.no)}">${esc(c.no)}</option>`).join('')
      + (room.length ? `<optgroup label="Share a copy already given to one learner">${room.map((c) => `<option value="${esc(c.no)}">${esc(c.no)} (${esc(c.holders[0].studentName)})</option>`).join('')}</optgroup>` : '');
    const rows = b.copies.slice().sort((x, y) => tail(x.no) - tail(y.no)).map((c) => {
      const names = c.holders.map((h) => {
        const mine = user.role === 'admin' || h.givenBy === myId;
        const undo = c.status === 'allocated' && mine ? ` <button class="lib-btn no" data-undo="${esc(c.no)}" data-stu="${h.studentId}" data-batch="${b.id}" title="Given by mistake">Undo</button>` : '';
        return `${esc(h.studentName)}${undo}`;
      }).join('<br>') || '<small>—</small>';
      const first = c.holders[0];
      const can = c.status === 'issued' || c.status === 'allocated';
      return `<tr><td>${can ? `<input type="checkbox" data-pick="${esc(c.no)}" data-batch="${b.id}"/>` : ''}</td>
        <td><b>${esc(c.no)}</b></td><td>${names}</td><td>${first ? fmt(first.givenOn) : ''}</td><td>${statusTag(c)}</td></tr>`;
    }).join('');
    return `<div class="analytics-card lib-batch" data-batch="${b.id}">
      <div class="lib-batch-head"><h4>${esc(b.title)}</h4><small>Issued ${fmt(b.issuedOn)} by ${esc(b.issuedByName)}</small></div>
      <div class="lib-chips">
        <span class="lib-chip">Issued ${s.total}</span>
        <span class="lib-chip good">With learners ${s.allocated} (${s.learners} learners)</span>
        <span class="lib-chip">Free with you ${s.free}</span>
        <span class="lib-chip warn">Waiting for librarian ${s.pending}</span>
      </div>
      <div class="lib-copy-pick">
        <select data-copy="${b.id}">${options}</select>
        <button class="btn-primary" data-give="${b.id}"><i class="fas fa-check"></i> Give book</button>
      </div>
      <div class="lib-table-wrap"><table class="lib-table">
        <thead><tr><th></th><th>Book no.</th><th>Learner</th><th>Given</th><th>Status</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="lib-bar">
        <button class="lib-btn" data-all="${b.id}">Select all</button>
        <button class="lib-btn go" data-back="${b.id}">Send selected back to the librarian</button>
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
  const give = e.target.closest('[data-give]');
  const back = e.target.closest('[data-back]');
  const all  = e.target.closest('[data-all]');
  const undo = e.target.closest('[data-undo]');
  const card = e.target.closest('[data-batch]');

  if (give) {
    if (!picked.size) { showToast('Tick the learner from the class list first.', 'warning'); return; }
    const copyNo = card.querySelector(`[data-copy="${give.dataset.give}"]`).value;
    give.disabled = true;
    const r = await API.post(`${path()}/batches/${give.dataset.give}/give`, { studentIds: [...picked], copyNo });
    give.disabled = false;
    if (!r?.ok) { showToast(r?.data?.message || 'Could not give the book.', 'error'); return; }
    showToast(r.data.message || 'Book given.', 'success');
    await loadShelf();
  } else if (all) {
    const boxes = card.querySelectorAll('input[data-pick]');
    const every = [...boxes].every((x) => x.checked);
    boxes.forEach((x) => { x.checked = !every; });
  } else if (back) {
    const numbers = [...card.querySelectorAll('input[data-pick]:checked')].map((x) => x.dataset.pick);
    if (!numbers.length) { showToast('Tick the books you are taking back.', 'warning'); return; }
    if (!confirm(`Send ${numbers.length} book(s) back to the librarian?`)) return;
    const r = await API.post(`${path()}/batches/${back.dataset.back}/return`, { numbers });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not send them back.', 'error'); return; }
    showToast(r.data.message || 'Sent to the librarian.', 'success');
    await loadShelf();
  } else if (undo) {
    if (!confirm('Remove this learner from the book? Use this only if it was given by mistake.')) return;
    const r = await API.post(`${path()}/batches/${undo.dataset.batch}/undo`, { no: undo.dataset.undo, studentId: undo.dataset.stu });
    if (!r?.ok) { showToast(r?.data?.message || 'Could not remove it.', 'error'); return; }
    showToast('Removed.', 'success');
    await loadShelf();
  }
});

loadClasses();
