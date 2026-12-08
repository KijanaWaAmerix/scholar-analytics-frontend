/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Library (teacher page)
   Connected to: /api/library/class/:class/subject/:subject
   The teacher writes the book name and ticks one or two learners
   from the class list. Returned books go to the librarian to check.
═══════════════════════════════════════════════════════════ */

const user = requireAuth(['admin', 'teacher']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

let students = [];
let loans = [];
const picked = new Set();

const path = () => `/library/class/${$('libClass').value}/subject/${$('libSubject').value}`;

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

const renderStudents = () => {
  const q = $('libFind').value.trim().toLowerCase();
  const rows = students.filter((s) => !q || String(s.fullName).toLowerCase().includes(q));
  $('libStudents').innerHTML = rows.length
    ? rows.map((s, i) => `<label class="lib-stu"><span class="n">${i + 1}</span>
        <input type="checkbox" value="${s._id}" ${picked.has(s._id) ? 'checked' : ''}/> ${esc(s.fullName)}</label>`).join('')
    : '<p class="lib-empty">No learners found.</p>';
  $('libPicked').textContent = picked.size ? `(${picked.size} chosen)` : '(none chosen)';
};

const renderLoans = () => {
  if (!loans.length) {
    $('libLoans').innerHTML = '<tr><td colspan="5" class="lib-empty">No books are out for this class and subject.</td></tr>';
    return;
  }
  const count = {};
  loans.forEach((l) => { count[l.key] = (count[l.key] || 0) + 1; });
  const sorted = loans.slice().sort((a, b) => a.title.localeCompare(b.title) || a.studentName.localeCompare(b.studentName));
  $('libLoans').innerHTML = sorted.map((l) => {
    const mine = user.role === 'admin' || l.issuedBy === String(user._id || user.id);
    const act = l.status === 'issued'
      ? `<button class="lib-btn go" data-back="${l.id}">Returned</button>${mine ? `<button class="lib-btn no" data-undo="${l.id}">Undo</button>` : ''}`
      : '<small>With the librarian</small>';
    return `<tr>
      <td>${esc(l.title)} <small>(${count[l.key]} of 2)</small></td>
      <td>${esc(l.studentName)}</td>
      <td>${fmt(l.issuedOn)}</td>
      <td><span class="lib-tag ${l.status === 'issued' ? 'out' : 'wait'}">${l.status === 'issued' ? 'With learner' : 'Waiting for librarian'}</span></td>
      <td>${act}</td></tr>`;
  }).join('');
};

const loadShelf = async () => {
  $('libWork').hidden = true;
  if (!$('libClass').value || !$('libSubject').value) return;
  picked.clear();
  $('libLoans').innerHTML = '<tr><td colspan="5" class="lib-empty">Loading…</td></tr>';
  $('libWork').hidden = false;
  const [shelf] = await Promise.all([API.get(path()), loadStudents()]);
  if (!shelf?.ok) { showToast(shelf?.data?.message || 'Could not load the library.', 'error'); return; }
  loans = shelf.data.loans || [];
  renderStudents();
  renderLoans();
};

$('libClass').addEventListener('change', async () => { await loadSubjects(); });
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

$('libGive').addEventListener('click', async () => {
  const title = $('libTitle').value.trim();
  if (title.length < 2) { showToast('Write the name of the book.', 'warning'); return; }
  if (!picked.size) { showToast('Tick the learner from the class list.', 'warning'); return; }
  $('libGive').disabled = true;
  const r = await API.post(`${path()}/loans`, { title, studentIds: [...picked] });
  $('libGive').disabled = false;
  if (!r?.ok) { showToast(r?.data?.message || 'Could not give the book.', 'error'); return; }
  showToast('Book given.', 'success');
  $('libTitle').value = '';
  await loadShelf();
});

$('libLoans').addEventListener('click', async (e) => {
  const back = e.target.closest('[data-back]');
  const undo = e.target.closest('[data-undo]');
  if (back) {
    const r = await API.post(`${path()}/loans/${back.dataset.back}/return`, {});
    if (!r?.ok) { showToast(r?.data?.message || 'Could not send it back.', 'error'); return; }
    showToast('Sent to the librarian to check.', 'success');
    loadShelf();
  } else if (undo) {
    if (!confirm('Remove this book from the learner? Use this only if it was given by mistake.')) return;
    const r = await API.delete(`${path()}/loans/${undo.dataset.undo}`);
    if (!r?.ok) { showToast(r?.data?.message || 'Could not remove it.', 'error'); return; }
    showToast('Removed.', 'success');
    loadShelf();
  }
});

loadClasses();
