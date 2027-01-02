/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Record of Work (teacher's weekly logbook)
   File: js/record-of-work.js

   One weekly record per class (grade + learning area + stream + week).
   The teacher adds lessons Monday to Friday: strand, sub-strand, the
   work actually covered and a reflection. Records are kept in this
   browser only (localStorage), never on the server, and can be
   downloaded as PDF or Word at any time.
═══════════════════════════════════════════════════════════ */

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const gradeRank = (g) => (Number(g) === 0 ? -2 : Number(g) === -1 ? -1 : Number(g));
const gradeName = (g) => (Number(g) === 0 ? 'PP1' : Number(g) === -1 ? 'PP2' : `Grade ${g}`);

const TITLE_KEY = 'sa_record_title_v1';                 /* teacher's own details */
let userId = 'anon';
try { userId = JSON.parse(localStorage.getItem('sa_user') || 'null')?._id || 'anon'; } catch { /* skip */ }
const BOOKS_KEY = `sa_record_books_v2_${userId}`;       /* weekly records, this device only */

let designs = [];
let books = [];            /* { id, designKey, grade, area, stream, term, weekNo, weekStart, entries[] } */
let activeId = null;
let selectedDay = '';
let editingId = null;
let topicGroups = [];

const showError = (message) => { $('rwError').textContent = message || ''; };
const activeBook = () => books.find((b) => b.id === activeId) || null;
const designOf = (key) => designs.find((d) => d.key === key);
const currentDesign = () => designOf(activeBook()?.designKey);
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/* ── Dates (all arithmetic in UTC so the day never shifts) ── */
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const mondayOf = (iso) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
const fmt = (iso, opts) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
const dateLabel = (iso) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
const weekDays = (weekStart) => [0, 1, 2, 3, 4].map((n) => addDays(weekStart, n));
const weekRange = (weekStart) => `${dateLabel(weekStart)} – ${dateLabel(addDays(weekStart, 4))} ${weekStart.slice(0, 4)}`;

/* ── Storage (this device only) ──────────────────────────── */
const loadBooks = () => {
  try { const v = JSON.parse(localStorage.getItem(BOOKS_KEY)); return Array.isArray(v) ? v : []; } catch { return []; }
};
const saveBooks = () => {
  try { localStorage.setItem(BOOKS_KEY, JSON.stringify(books)); return true; }
  catch { showError('This browser could not keep your record (private window or storage full). Download it now so nothing is lost.'); return false; }
};

/* ── Teacher's own details ───────────────────────────────── */
const loadTitle = () => { try { return JSON.parse(localStorage.getItem(TITLE_KEY)) || {}; } catch { return {}; } };
const saveTitle = () => {
  try {
    localStorage.setItem(TITLE_KEY, JSON.stringify({
      school: $('rwSchool').value.trim(), teacher: $('rwTeacher').value.trim(), tsc: $('rwTsc').value.trim(),
    }));
  } catch { /* private window: skip */ }
};
const readTitle = () => ({
  school : $('rwSchool').value.trim(),
  teacher: $('rwTeacher').value.trim(),
  tsc    : $('rwTsc').value.trim(),
});
const titleProblem = (t) => {
  if (!t.school)  return 'Please enter the school name.';
  if (!t.teacher) return 'Please enter the name of the teacher.';
  return '';
};

/* ── Designs: grade, learning area, strand, sub-strand ───── */
const loadDesigns = async () => {
  const res = await API.get('/schemes/designs');
  if (!res?.ok) {
    showError(res?.data?.message || 'Could not load the curriculum designs. Please try again.');
    return;
  }
  designs = res.data.designs || [];
  if (!designs.length) {
    $('rwGrade').innerHTML = '<option value="">No designs available</option>';
    return;
  }
  const grades = [...new Set(designs.map((d) => String(d.grade)))].sort((a, b) => gradeRank(a) - gradeRank(b));
  $('rwGrade').innerHTML = grades.map((g) => `<option value="${esc(g)}">${esc(gradeName(g))}</option>`).join('');
  fillAreas();
  renderBooks();
  if (activeBook()) fillStrands();
};

const fillAreas = () => {
  const grade = $('rwGrade').value;
  $('rwArea').innerHTML = designs
    .filter((d) => String(d.grade) === grade)
    .map((d) => `<option value="${esc(d.key)}">${esc(d.learningArea)}</option>`)
    .join('');
};

const fillStrands = () => {
  const design = currentDesign();
  const seen = [];
  (design?.subStrands || []).forEach((s) => { if (!seen.some((g) => g.id === s.strandId)) seen.push({ id: s.strandId, name: s.strand }); });
  $('rwStrand').innerHTML = seen.map((g) => `<option value="${esc(g.id)}">${esc(g.id)} ${esc(g.name)}</option>`).join('');
  $('rwStrand').disabled = !seen.length;
  fillSubs();
};

const fillSubs = () => {
  const design = currentDesign();
  const strandId = $('rwStrand').value;
  const subs = (design?.subStrands || []).filter((s) => s.strandId === strandId);
  $('rwSub').innerHTML = subs.map((s) => `<option value="${esc(s.id)}">${esc(s.id)} ${esc(s.name)}</option>`).join('');
  $('rwSub').disabled = !subs.length;
  fillTopics();
};

/* Topics inside the sub-strand (optional helper: picking one starts the "Work covered" text) */
const fillTopics = async () => {
  const design = currentDesign();
  const subId = $('rwSub').value;
  topicGroups = [];
  const box = $('rwTopic');
  if (!design || !subId) { box.innerHTML = '<option value="">Choose a sub-strand first</option>'; box.disabled = true; return; }
  box.innerHTML = '<option value="">Loading topics…</option>';
  box.disabled = true;
  const res = await API.post('/schemes/topics', { designKey: design.key, subStrandId: subId });
  if ($('rwSub').value !== subId || currentDesign() !== design) return;        /* the teacher has moved on */
  topicGroups = res?.ok ? (res.data.groups || []) : [];
  box.innerHTML = '<option value="">Other: I will type it below</option>' +
    topicGroups.map((g, i) => `<option value="${i}">${esc(g.label)}</option>`).join('');
  box.disabled = false;
};

/* ── List of weekly records ──────────────────────────────── */
const bookTitle = (b) => `${gradeName(b.grade)}${b.stream ? ` ${b.stream}` : ''} ${b.area}`;

const renderBooks = () => {
  const list = [...books].sort((a, b) => b.weekStart.localeCompare(a.weekStart) || bookTitle(a).localeCompare(bookTitle(b)));
  $('rwBooks').innerHTML = list.length
    ? list.map((b) => `
      <div class="rw-book">
        <div><strong>${esc(bookTitle(b))}</strong>
          <span>${b.weekNo ? `Week ${esc(b.weekNo)} · ` : ''}${esc(weekRange(b.weekStart))} · Term ${esc(b.term)} · ${b.entries.length} ${b.entries.length === 1 ? 'lesson' : 'lessons'}</span></div>
        <button type="button" class="btn btn-primary btn-sm" data-open="${esc(b.id)}"><i class="fas fa-folder-open"></i> Open</button>
      </div>`).join('')
    : '<div class="rw-empty">No weekly records yet. Start one above.</div>';
};

const showList = () => {
  activeId = null;
  resetForm();
  showError('');
  $('rwEditView').style.display = 'none';
  $('rwListView').style.display = '';
  renderBooks();
  window.scrollTo({ top: 0 });
};

const startBook = (data) => {
  const weekStart = mondayOf(data.weekDate);
  const existing = books.find((b) => b.designKey === data.designKey && b.stream.toLowerCase() === data.stream.toLowerCase() && b.weekStart === weekStart);
  if (existing) return openBook(existing.id);
  const book = {
    id: uid(), designKey: data.designKey, grade: data.grade, area: data.area, stream: data.stream,
    term: data.term, weekNo: data.weekNo, weekStart, entries: [],
  };
  books.push(book);
  if (!saveBooks()) { /* error shown; keep working in memory */ }
  openBook(book.id);
};

const openBook = (id) => {
  activeId = id;
  const book = activeBook();
  if (!book) return showList();
  showError('');
  $('rwListView').style.display = 'none';
  $('rwEditView').style.display = '';
  $('rwBookTitle').textContent = bookTitle(book);
  $('rwBookWeek').innerHTML = `<i class="fas fa-calendar-week"></i> ${book.weekNo ? `Week ${esc(book.weekNo)} · ` : ''}${esc(weekRange(book.weekStart))} · Term ${esc(book.term)}`;
  const today = todayIso();
  selectedDay = weekDays(book.weekStart).includes(today) ? today : book.weekStart;
  resetForm();
  renderDays();
  renderEntries();
  fillStrands();
  const last = book.entries[book.entries.length - 1];
  if (last) {                                   /* carry on from the last sub-strand taught */
    $('rwStrand').value = last.strandId;
    fillSubs();
    $('rwSub').value = last.subId;
  }
  window.scrollTo({ top: 0 });
};

/* ── Days and entries ────────────────────────────────────── */
const renderDays = () => {
  const book = activeBook();
  if (!book) return;
  $('rwDays').innerHTML = weekDays(book.weekStart).map((d) => {
    const n = book.entries.filter((e) => e.date === d).length;
    return `<button type="button" class="rw-day${d === selectedDay ? ' is-active' : ''}" data-day="${d}" role="tab" aria-selected="${d === selectedDay}">
      ${esc(fmt(d, { weekday: 'short' }))}<small>${esc(fmt(d, { day: 'numeric', month: 'short' }))}${n ? ` · ${n}` : ''}</small></button>`;
  }).join('');
};

const sortedEntries = (book) => [...book.entries].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);

const renderEntries = () => {
  const book = activeBook();
  if (!book) return;
  const list = sortedEntries(book);
  $('rwCount').textContent = list.length ? `(${list.length} ${list.length === 1 ? 'lesson' : 'lessons'})` : '';
  $('rwBody').innerHTML = list.length
    ? list.map((e) => `
      <tr>
        <td style="white-space:nowrap;">${esc(dateLabel(e.date))}</td>
        <td>${esc(e.strand)}<br><small>${esc(e.subStrand)}</small></td>
        <td>${esc(e.work)}</td>
        <td>${esc(e.reflection)}</td>
        <td class="rw-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-edit="${esc(e.id)}" aria-label="Edit lesson"><i class="fas fa-pen"></i></button>
          <button type="button" class="btn btn-secondary btn-sm" data-del="${esc(e.id)}" aria-label="Delete lesson"><i class="fas fa-trash"></i></button>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="5" class="rw-empty">No lessons yet this week. Choose a day above and add what you taught.</td></tr>';
};

const resetForm = () => {
  editingId = null;
  $('rwWork').value = '';
  $('rwWork').dataset.fromTopic = '0';
  $('rwReflection').value = '';
  $('rwTopic').value = '';
  $('rwFormTitle').textContent = 'What did you teach?';
  $('rwAddText').textContent = 'Add lesson';
  $('rwCancel').style.display = 'none';
};

const addEntry = () => {
  showError('');
  const book = activeBook();
  const design = currentDesign();
  const work = $('rwWork').value.trim();
  if (!book || !design) return showError('The curriculum designs are not loaded yet. Please wait a moment and try again.');
  if (!$('rwSub').value) return showError('Please choose the strand and the sub-strand.');
  if (!work) { $('rwWork').focus(); return showError('Please write the work covered.'); }

  const strandId = $('rwStrand').value;
  const sub = design.subStrands.find((s) => s.id === $('rwSub').value);
  const data = {
    date: selectedDay, strandId,
    strand: `${strandId} ${sub?.strand || ''}`.trim(),
    subId: sub?.id || '',
    subStrand: `${sub?.id || ''} ${sub?.name || ''}`.trim(),
    work,
    reflection: $('rwReflection').value.trim(),
  };

  if (editingId) {
    const target = book.entries.find((e) => e.id === editingId);
    if (target) Object.assign(target, data);
  } else {
    book.entries.push({ id: uid(), at: Date.now(), ...data });
  }
  saveBooks();
  resetForm();
  renderDays();
  renderEntries();
  $('rwWork').focus();
};

const startEdit = (id) => {
  const book = activeBook();
  const e = book?.entries.find((x) => x.id === id);
  if (!e) return;
  editingId = id;
  selectedDay = e.date;
  renderDays();
  $('rwStrand').value = e.strandId;
  fillSubs();
  $('rwSub').value = e.subId;
  $('rwWork').value = e.work;
  $('rwReflection').value = e.reflection;
  $('rwFormTitle').textContent = `Edit this lesson (${dateLabel(e.date)})`;
  $('rwAddText').textContent = 'Save changes';
  $('rwCancel').style.display = 'inline-flex';
  $('rwWork').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

/* ── The document ────────────────────────────────────────── */
const buildSpec = (t, book) => {
  const grade = `${gradeName(book.grade)}${book.stream ? ` ${book.stream}` : ''}`;
  const year = book.weekStart.slice(0, 4);
  return {
    orientation: 'portrait',
    title      : 'RECORD OF WORK COVERED',
    subtitle   : `${grade} ${book.area} – ${book.weekNo ? `WEEK ${book.weekNo} – ` : ''}TERM ${book.term} – ${year}`.toUpperCase(),
    meta: [
      [['SCHOOL', t.school]],
      [['TEACHER', t.teacher],           ['TSC NO.', t.tsc]],
      [['LEARNING AREA', book.area],     ['GRADE', grade]],
      [['TERM', `Term ${book.term}`],    ['WEEK', `${book.weekNo ? `Week ${book.weekNo}: ` : ''}${weekRange(book.weekStart)}`]],
    ],
    columns: [
      { header: 'Date',                 width: 12 },
      { header: 'Strand / Sub-strand',  width: 21 },
      { header: 'Work covered',         width: 26 },
      { header: 'Reflection',           width: 26 },
      { header: 'Signature',            width: 15 },
    ],
    rows: sortedEntries(book).map((e) => [dateLabel(e.date), `${e.strand}\n${e.subStrand}`, e.work, e.reflection, '']),
    extra: {
      columns: [
        { header: '',          width: 30 },
        { header: 'Comments',  width: 48 },
        { header: 'Signature', width: 22 },
      ],
      rows: [
        ['SUBJECT HEAD', '', ''],
        ['HEAD OF DEPARTMENT', '', ''],
        ['DEPUTY PRINCIPAL / PRINCIPAL', '', ''],
      ],
    },
  };
};

const download = async (format, button) => {
  showError('');
  const book = activeBook();
  const t = readTitle();
  const problem = titleProblem(t);
  if (problem) { showError(problem); $('rwSchool').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (!book || !book.entries.length) return showError('Add at least one lesson first.');
  if (!(window.jspdf?.jsPDF && window.docx && window.DocExport)) {
    return showError('The download tools did not load. Check your internet connection and refresh the page.');
  }

  saveTitle();
  const specs = [buildSpec(t, book)];
  const base = ['Record_of_Work', DocExport.safeName(gradeName(book.grade) + (book.stream ? ` ${book.stream}` : '')), DocExport.safeName(book.area),
    book.weekNo ? `Week${book.weekNo}` : book.weekStart, `Term${book.term}`].join('_');

  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Please wait…';
  try {
    await new Promise((r) => setTimeout(r, 30));
    if (format === 'pdf')       { DocExport.downloadPdf(specs, base); showToast('PDF downloaded.', 'success'); }
    else if (format === 'docx') { await DocExport.downloadDocx(specs, base); showToast('Word file downloaded.', 'success'); }
    else                        { DocExport.printPdf(specs); }
  } catch (err) {
    console.error(err);
    showError('Could not create the file. Please try again.');
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
};

/* ── Wiring ──────────────────────────────────────────────── */
(() => {
  const saved = loadTitle();
  $('rwSchool').value  = saved.school  || '';
  $('rwTeacher').value = saved.teacher || '';
  $('rwTsc').value     = saved.tsc     || '';
  $('rwWeekDate').value = todayIso();
  try {
    const school = JSON.parse(localStorage.getItem('sa_school') || 'null');
    const name = school?.schoolName || school?.name;
    if (!$('rwSchool').value && name) $('rwSchool').value = name;
    const user = JSON.parse(localStorage.getItem('sa_user') || 'null');
    if (!$('rwTeacher').value && user?.fullName) $('rwTeacher').value = user.fullName;
  } catch { /* skip */ }
})();

$('rwGrade').addEventListener('change', fillAreas);
$('rwStrand').addEventListener('change', fillSubs);
$('rwSub').addEventListener('change', fillTopics);
$('rwTopic').addEventListener('change', () => {
  const raw = $('rwTopic').value;
  const group = raw === '' ? null : topicGroups[Number(raw)];
  if (group && (!$('rwWork').value.trim() || $('rwWork').dataset.fromTopic === '1')) {
    $('rwWork').value = group.label;
    $('rwWork').dataset.fromTopic = '1';
  }
});
$('rwWork').addEventListener('input', () => { $('rwWork').dataset.fromTopic = '0'; });

$('rwStart').addEventListener('click', () => {
  showError('');
  const design = designOf($('rwArea').value);
  const weekDate = $('rwWeekDate').value;
  if (!design) return showError('Please choose the grade and the learning area.');
  if (!weekDate) return showError('Please choose a date in the week.');
  startBook({
    designKey: design.key, grade: design.grade, area: design.learningArea,
    stream: $('rwStream').value.trim(), term: $('rwTerm').value,
    weekNo: $('rwWeekNo').value.trim(), weekDate,
  });
});
$('rwBooks').addEventListener('click', (ev) => {
  const open = ev.target.closest('[data-open]');
  if (open) openBook(open.dataset.open);
});
$('rwBack').addEventListener('click', showList);
$('rwNext').addEventListener('click', () => {
  const b = activeBook();
  if (!b) return;
  startBook({
    designKey: b.designKey, grade: b.grade, area: b.area, stream: b.stream, term: b.term,
    weekNo: b.weekNo && /^\d+$/.test(b.weekNo) ? String(Number(b.weekNo) + 1) : '',
    weekDate: addDays(b.weekStart, 7),
  });
});
$('rwDelBook').addEventListener('click', () => {
  const b = activeBook();
  if (!b) return;
  if (!window.confirm('Delete this whole weekly record from this phone? Download it first if you still need it.')) return;
  books = books.filter((x) => x.id !== b.id);
  saveBooks();
  showList();
});
$('rwDays').addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-day]');
  if (!btn) return;
  selectedDay = btn.dataset.day;
  if (editingId) resetForm();
  renderDays();
});
$('rwAdd').addEventListener('click', addEntry);
$('rwCancel').addEventListener('click', resetForm);
$('rwBody').addEventListener('click', (ev) => {
  const edit = ev.target.closest('[data-edit]');
  const del  = ev.target.closest('[data-del]');
  const book = activeBook();
  if (edit) return startEdit(edit.dataset.edit);
  if (del && book && window.confirm('Delete this lesson?')) {
    book.entries = book.entries.filter((e) => e.id !== del.dataset.del);
    if (editingId === del.dataset.del) resetForm();
    saveBooks();
    renderDays();
    renderEntries();
  }
});
document.querySelectorAll('[data-fmt]').forEach((b) => b.addEventListener('click', () => download(b.dataset.fmt, b)));
['rwSchool', 'rwTeacher', 'rwTsc'].forEach((id) => $(id).addEventListener('change', saveTitle));

books = loadBooks();
renderBooks();
loadDesigns();
