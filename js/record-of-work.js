/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Record of Work (teacher's logbook)
   File: js/record-of-work.js

   The teacher adds an entry after each lesson: date, strand, sub-strand,
   the work actually covered, remarks. Entries live only on this page:
   nothing is saved on the server. The record is downloaded as PDF or Word.
═══════════════════════════════════════════════════════════ */

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const gradeRank = (g) => (Number(g) === 0 ? -2 : Number(g) === -1 ? -1 : Number(g));
const gradeName = (g) => (Number(g) === 0 ? 'PP1' : Number(g) === -1 ? 'PP2' : `Grade ${g}`);

const TITLE_KEY = 'sa_record_title_v1';      /* only the teacher's own details, kept on this device */
let designs = [];
let entries = [];                            /* { id, date, strandId, strand, subId, subStrand, work, remarks } */
let editingId = null;
let nextId = 1;
let topicGroups = [];

const showError = (message) => { $('rwError').textContent = message || ''; };
const currentDesign = () => designs.find((d) => d.key === $('rwArea').value);

/* ── Dates ───────────────────────────────────────────────── */
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dateLabel = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/* ── Teacher's own details (kept on this device only) ─────── */
const loadTitle = () => { try { return JSON.parse(localStorage.getItem(TITLE_KEY)) || {}; } catch { return {}; } };
const saveTitle = () => {
  try {
    localStorage.setItem(TITLE_KEY, JSON.stringify({
      school: $('rwSchool').value.trim(), teacher: $('rwTeacher').value.trim(),
      tsc: $('rwTsc').value.trim(), year: $('rwYear').value.trim(),
    }));
  } catch { /* private window: skip */ }
};

const readTitle = () => {
  const design = currentDesign();
  const stream = $('rwStream').value.trim();
  const grade = design ? gradeName(design.grade) : '';
  return {
    school : $('rwSchool').value.trim(),
    teacher: $('rwTeacher').value.trim(),
    tsc    : $('rwTsc').value.trim(),
    year   : $('rwYear').value.trim(),
    area   : design?.learningArea || '',
    grade  : stream ? `${grade} ${stream}` : grade,
    term   : $('rwTerm').value,
  };
};

const titleProblem = (t) => {
  if (!t.school)  return 'Please enter the school name.';
  if (!t.teacher) return 'Please enter the name of the teacher.';
  if (!t.area)    return 'Please choose the learning area.';
  if (!/^\d{4}$/.test(t.year)) return 'Please enter the year, for example 2027.';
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
};

const fillAreas = () => {
  const grade = $('rwGrade').value;
  $('rwArea').innerHTML = designs
    .filter((d) => String(d.grade) === grade)
    .map((d) => `<option value="${esc(d.key)}">${esc(d.learningArea)}</option>`)
    .join('');
  fillStrands();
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

/* ── Entries ─────────────────────────────────────────────── */
const sortedEntries = () => [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

const renderEntries = () => {
  const list = sortedEntries();
  $('rwCount').textContent = list.length ? `(${list.length} ${list.length === 1 ? 'entry' : 'entries'})` : '';
  $('rwBody').innerHTML = list.length
    ? list.map((e) => `
      <tr>
        <td style="white-space:nowrap;">${esc(dateLabel(e.date))}</td>
        <td>${esc(e.strand)}<br><small>${esc(e.subStrand)}</small></td>
        <td>${esc(e.work)}</td>
        <td>${esc(e.remarks)}</td>
        <td class="rw-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-edit="${e.id}" aria-label="Edit entry"><i class="fas fa-pen"></i></button>
          <button type="button" class="btn btn-secondary btn-sm" data-del="${e.id}" aria-label="Delete entry"><i class="fas fa-trash"></i></button>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="5" style="text-align:center;opacity:.7;padding:22px;">No entries yet. Add what you taught above.</td></tr>';
};

const resetForm = () => {
  editingId = null;
  $('rwWork').value = '';
  $('rwRemarks').value = '';
  $('rwTopic').value = '';
  $('rwFormTitle').textContent = 'What did you teach?';
  $('rwAddText').textContent = 'Add to record';
  $('rwCancel').style.display = 'none';
};

const addEntry = () => {
  showError('');
  const design = currentDesign();
  const work = $('rwWork').value.trim();
  const date = $('rwDate').value;
  if (!design) return showError('Please choose the grade and the learning area.');
  if (!date) return showError('Please choose the date.');
  if (!$('rwSub').value) return showError('Please choose the strand and the sub-strand.');
  if (!work) { $('rwWork').focus(); return showError('Please write the work covered.'); }

  const strandId = $('rwStrand').value;
  const sub = design.subStrands.find((s) => s.id === $('rwSub').value);
  const data = {
    date, strandId,
    strand: `${strandId} ${sub?.strand || ''}`.trim(),
    subId: sub?.id || '',
    subStrand: `${sub?.id || ''} ${sub?.name || ''}`.trim(),
    work,
    remarks: $('rwRemarks').value.trim(),
  };

  if (editingId) {
    const target = entries.find((e) => e.id === editingId);
    if (target) Object.assign(target, data);
  } else {
    entries.push({ id: nextId++, ...data });
  }
  resetForm();
  renderEntries();
  $('rwWork').focus();
};

const startEdit = (id) => {
  const e = entries.find((x) => x.id === id);
  if (!e) return;
  editingId = id;
  $('rwDate').value = e.date;
  $('rwStrand').value = e.strandId;
  fillSubs();
  $('rwSub').value = e.subId;
  $('rwWork').value = e.work;
  $('rwRemarks').value = e.remarks;
  $('rwFormTitle').textContent = 'Edit this entry';
  $('rwAddText').textContent = 'Save changes';
  $('rwCancel').style.display = 'inline-flex';
  $('rwWork').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

/* ── The document ────────────────────────────────────────── */
const buildSpec = (t, list) => ({
  orientation: 'portrait',
  title      : 'RECORD OF WORK COVERED',
  subtitle   : `${t.grade} ${t.area} – TERM ${t.term} – ${t.year}`.toUpperCase(),
  meta: [
    [['SCHOOL', t.school]],
    [['TEACHER', t.teacher],     ['TSC NO.', t.tsc]],
    [['LEARNING AREA', t.area],  ['GRADE', t.grade]],
    [['TERM', `Term ${t.term}`], ['YEAR', t.year]],
  ],
  columns: [
    { header: 'Date',                 width: 12 },
    { header: 'Strand / Sub-strand',  width: 24 },
    { header: 'Work covered',         width: 33 },
    { header: 'Remarks',              width: 16 },
    { header: 'Signature',            width: 15 },
  ],
  rows: list.map((e) => [dateLabel(e.date), `${e.strand}\n${e.subStrand}`, e.work, e.remarks, '']),
  extra: {
    columns: [
      { header: '',          width: 30 },
      { header: 'Comments',  width: 48 },
      { header: 'Signature', width: 22 },
    ],
    rows: [
      ['SUBJECT HEAD', '', ''],
      ['HEAD OF DEPARTMENT', '', ''],
      ["PRINCIPAL'S COMMENT", '', ''],
    ],
  },
});

const download = async (format, button) => {
  showError('');
  const t = readTitle();
  const problem = titleProblem(t);
  if (problem) { showError(problem); $('rwSchool').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (!entries.length) return showError('Add at least one entry first.');
  if (!(window.jspdf?.jsPDF && window.docx && window.DocExport)) {
    return showError('The download tools did not load. Check your internet connection and refresh the page.');
  }

  saveTitle();
  const specs = [buildSpec(t, sortedEntries())];
  const base = ['Record_of_Work', DocExport.safeName(t.grade), DocExport.safeName(t.area), `Term${t.term}`, t.year].join('_');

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
  $('rwYear').value    = saved.year    || String(new Date().getFullYear());
  $('rwDate').value    = todayIso();
  try {
    const school = JSON.parse(localStorage.getItem('sa_school') || 'null');
    const name = school?.schoolName || school?.name;
    if (!$('rwSchool').value && name) $('rwSchool').value = name;
    const user = JSON.parse(localStorage.getItem('sa_user') || 'null');
    if (!$('rwTeacher').value && user?.fullName) $('rwTeacher').value = user.fullName;
  } catch { /* skip */ }
})();

$('rwGrade').addEventListener('change', fillAreas);
$('rwArea').addEventListener('change', fillStrands);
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
$('rwAdd').addEventListener('click', addEntry);
$('rwCancel').addEventListener('click', resetForm);
$('rwBody').addEventListener('click', (ev) => {
  const edit = ev.target.closest('[data-edit]');
  const del  = ev.target.closest('[data-del]');
  if (edit) return startEdit(Number(edit.dataset.edit));
  if (del && window.confirm('Delete this entry?')) {
    entries = entries.filter((e) => e.id !== Number(del.dataset.del));
    if (editingId === Number(del.dataset.del)) resetForm();
    renderEntries();
  }
});
document.querySelectorAll('[data-fmt]').forEach((b) => b.addEventListener('click', () => download(b.dataset.fmt, b)));
['rwSchool', 'rwTeacher', 'rwTsc', 'rwYear'].forEach((id) => $(id).addEventListener('change', saveTitle));

/* Nothing is saved on the server, so warn before the entries are lost */
window.addEventListener('beforeunload', (ev) => {
  if (entries.length) { ev.preventDefault(); ev.returnValue = ''; }
});

renderEntries();
loadDesigns();
