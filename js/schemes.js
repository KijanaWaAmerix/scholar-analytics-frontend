/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Schemes of Work Page
   File: js/schemes.js  Version: 1.0
   Connected to: GET /api/schemes/designs, POST /api/schemes/preview, POST /api/schemes/content
═══════════════════════════════════════════════════════════ */

const user = requireAuth(['admin', 'teacher', 'superadmin']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);

/* PP1 (0) then PP2 (-1) come before Grade 1 */
const gradeRank = (g) => (Number(g) === 0 ? -2 : Number(g) === -1 ? -1 : Number(g));

/* Pre-Primary designs carry grade 0 (PP1) and -1 (PP2) */
const gradeName = (g) => (Number(g) === 0 ? 'PP1' : Number(g) === -1 ? 'PP2' : `Grade ${g}`);

/* Which document this page makes: scheme, plans or record */
const PAGE = document.body.dataset.doc || 'scheme';
if (PAGE !== 'scheme') document.querySelector('.sch-toggle')?.remove();
else {
  const box = $('schShowDates');
  try { box.checked = localStorage.getItem('sa_scheme_dates_v2') === '1'; } catch { /* skip */ }
  box.addEventListener('change', () => {
    try { localStorage.setItem('sa_scheme_dates_v2', box.checked ? '1' : '0'); } catch { /* skip */ }
  });
}
document.querySelectorAll('.sch-doc-row').forEach((row) => {
  const btn = row.querySelector('button[data-doc]');
  if (btn && btn.dataset.doc !== PAGE) row.remove();
});

let designs    = [];
let holidays   = [];
let lastResult = null;   /* the scheme on screen: { rows, summary } */
let lessonData = null;   /* written lessons: { lang, labels, map: { 'subId:n': { source, content } } } */
let writing    = false;

/* Text from the server goes into the page as text, never as markup */
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

const fmtDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  });

/* "Mon 4 Jan" */
const fmtDay = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  });

/* "Week 1" with the days the week runs from and to: "(Mon 4 Jan – Fri 8 Jan 2027)" */
const weekRange = (r) => (r.weekFrom && r.weekTo
  ? `${fmtDay(r.weekFrom)} – ${fmtDay(r.weekTo)} ${r.weekTo.slice(0, 4)}`
  : '');
const weekLabel = (r) => (weekRange(r) ? `Week ${r.week}\n(${weekRange(r)})` : `Week ${r.week}`);

const showError = (message) => { $('schError').textContent = message || ''; };

/* ══════════════════════════════════════════════════════════
   LOAD THE DESIGNS
══════════════════════════════════════════════════════════ */
const loadDesigns = async () => {
  const res = await API.get('/schemes/designs');

  if (!res?.ok) {
    $('schDesign').innerHTML = '<option value="">Could not load</option>';
    showError(res?.data?.message || 'Could not load the curriculum designs. Please try again.');
    return;
  }

  designs = res.data.designs || [];
  /* Designs live in Backblaze; say so when the server could not reach it, instead of showing a short list silently */
  if (res.data.storageProblem) {
    showError(`Only some subjects are shown because the server could not read Backblaze: ${res.data.storageProblem}`);
  }

  if (!designs.length) {
    $('schDesign').innerHTML = '<option value="">No designs available</option>';
    return;
  }

  /* Grade first; the subjects shown are the ones of that grade only */
  const grades = [...new Set(designs.map((d) => String(d.grade)))].sort((a, b) => gradeRank(a) - gradeRank(b));
  $('schPickGrade').innerHTML = grades.map((g) => `<option value="${esc(g)}">${esc(gradeName(g))}</option>`).join('');
  fillSubjects();

  onDesignChange();
  restoreSetup();
};

const fillSubjects = () => {
  const grade = $('schPickGrade').value;
  $('schDesign').innerHTML = designs
    .filter((d) => String(d.grade) === grade)
    .map((d) => `<option value="${esc(d.key)}">${esc(d.learningArea)}</option>`)
    .join('');
};

/* "Begin at lesson": 1 to the number of lessons in the chosen start sub-strand, so a term can
   carry on from where the last one stopped inside a sub-strand */
const fillStartLessons = (keep = 1) => {
  const design = currentDesign();
  const sub = design?.subStrands.find((s) => s.id === $('schStart').value);
  const box = $('schStartLesson');
  const total = Number(sub?.lessons) || 0;
  box.innerHTML = Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    return `<option value="${n}">${n} of ${total}${n === 1 ? ' (from the beginning)' : ''}</option>`;
  }).join('');
  box.disabled = !total;
  box.value = String(Math.min(Math.max(Number(keep) || 1, 1), total || 1));
};

/* "Stop at lesson": 1 to the number of lessons in the chosen end sub-strand. By default the whole sub-strand is taught. */
const fillEndLessons = (keep) => {
  const design = currentDesign();
  const sub = design?.subStrands.find((x) => x.id === $('schEnd').value);
  const box = $('schEndLesson');
  const total = Number(sub?.lessons) || 0;
  box.innerHTML = Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    return `<option value="${n}">${n} of ${total}${n === total ? ' (the whole sub-strand)' : ''}</option>`;
  }).join('');
  box.disabled = !total;
  const want = Number(keep);
  box.value = String(want >= 1 && want <= total ? want : (total || 1));
};

/* ── Learning resources: automatic, or typed once for each strand ── */
const strandsInRange = () => {
  const design = currentDesign();
  if (!design) return [];
  const ids = design.subStrands.map((x) => x.id);
  const a = ids.indexOf($('schStart').value);
  const b = ids.indexOf($('schEnd').value);
  const from = a < 0 ? 0 : a;
  const to = b < 0 ? ids.length - 1 : Math.max(b, from);
  const seen = [];
  design.subStrands.slice(from, to + 1).forEach((x) => { if (!seen.some((g) => g.id === x.strandId)) seen.push({ id: x.strandId, name: x.strand }); });
  return seen;
};

const renderResourceBoxes = () => {
  const design = currentDesign();
  const manual = !!design && ResourceSettings.isManual(design.key);
  document.querySelectorAll('input[name="schResMode"]').forEach((r) => { r.checked = (r.value === 'manual') === manual; });
  const box = $('schResStrands');
  box.hidden = !manual || !design;
  if (box.hidden) { box.innerHTML = ''; return; }
  box.innerHTML = strandsInRange().map((g) => `
    <div class="sch-res-strand">
      <label for="schRes_${esc(g.id)}">Strand ${esc(g.id)}: ${esc(g.name)}</label>
      <textarea id="schRes_${esc(g.id)}" data-strand="${esc(g.id)}" placeholder="For example: Textbooks, charts, digital devices, number cards"></textarea>
    </div>`).join('') +
    '<p class="sch-res-hint">Type one resource on each line, or separate them with commas. They are used for every lesson of the strand. A strand left empty is chosen automatically.</p>';
  box.querySelectorAll('textarea').forEach((t) => {
    t.value = ResourceSettings.getText(design.key, t.dataset.strand);
    t.addEventListener('input', () => ResourceSettings.setText(design.key, t.dataset.strand, t.value));
  });
};

/* the resources of one lesson row: what the teacher typed for its strand, else the automatic ones */
const resourcesOf = (r, c) => (currentDesign() && ResourceSettings.override(currentDesign().key, r.strandId)) || (c ? c.resources : []);

const currentDesign = () => designs.find((d) => d.key === $('schDesign').value);

const onDesignChange = () => {
  const design = currentDesign();
  const start  = $('schStart');
  const end    = $('schEnd');

  if (!design) {
    start.disabled = end.disabled = true;
    $('schStartLesson').innerHTML = ''; $('schStartLesson').disabled = true;
    $('schEndLesson').innerHTML = ''; $('schEndLesson').disabled = true;
    $('schPerWeek').textContent = '--';
    return;
  }

  /* Sub-strands grouped under their strand, so a strand and all its sub-strands can be seen together */
  const groups = [];
  for (const s of design.subStrands) {
    let g = groups.find((x) => x.id === s.strandId);
    if (!g) { g = { id: s.strandId, name: s.strand, subs: [] }; groups.push(g); }
    g.subs.push(s);
  }
  const options = groups.map((g) => {
    const total = g.subs.reduce((n, s) => n + (Number(s.lessons) || 0), 0);
    const inner = g.subs
      .map((s) => `<option value="${esc(s.id)}">${esc(s.id)} ${esc(s.name)} (${esc(s.lessons)} lessons)</option>`)
      .join('');
    return `<optgroup label="Strand ${esc(g.id)}: ${esc(g.name)} (${total} lessons)">${inner}</optgroup>`;
  }).join('');

  start.innerHTML = options;
  end.innerHTML   = options;
  start.disabled  = end.disabled = false;

  /* By default the scheme covers the whole design, first topic to last */
  start.selectedIndex = 0;
  end.selectedIndex   = design.subStrands.length - 1;
  fillStartLessons(1);
  fillEndLessons();
  renderResourceBoxes();

  $('schPerWeek').textContent =
    `${design.lessonsPerWeek} (${design.lessonMinutes} minutes each)`;

  /* The title follows the chosen design, and can still be edited */
  $('schArea').value  = design.learningArea || '';
  $('schGrade').value = gradeName(design.grade);
};

/* ══════════════════════════════════════════════════════════
   HOLIDAYS
══════════════════════════════════════════════════════════ */
const renderChips = () => {
  $('schChips').innerHTML = holidays
    .map((d) => `
      <span class="sch-chip">${esc(fmtDate(d))}
        <button type="button" data-date="${esc(d)}" aria-label="Remove ${esc(fmtDate(d))}">&times;</button>
      </span>`)
    .join('');
};

const addHoliday = () => {
  const value = $('schHoliday').value;
  if (!value) return;
  if (!holidays.includes(value)) holidays.push(value);
  holidays.sort();
  $('schHoliday').value = '';
  renderChips();
};

/* ══════════════════════════════════════════════════════════
   GENERATE
══════════════════════════════════════════════════════════ */
const validateInputs = () => {
  const needed = [
    ['schTermStart', 'the day the term starts'],
    ['schTermEnd',   'the day the term ends'],
  ];
  for (const [id, label] of needed) {
    if (!$(id).value) return `Please enter ${label}.`;
  }

  if ($('schStart').value === $('schEnd').value && Number($('schEndLesson').value) < Number($('schStartLesson').value)) {
    return 'The scheme cannot stop at an earlier lesson than the one it begins at.';
  }

  const ts = $('schTermStart').value, te = $('schTermEnd').value;
  const hs = $('schHtStart').value,   he = $('schHtEnd').value;

  if (te < ts) return 'The term cannot end before it starts.';
  /* Half term is optional: leave both dates empty for a term without one */
  if (!hs && !he) return '';
  if (!hs || !he) return 'Please enter both the day half term starts and the day it ends, or leave both empty.';
  if (he < hs) return 'Half term cannot end before it starts.';
  if (hs < ts || he > te) return 'Half term must fall inside the term.';
  return '';
};

const SETUP_KEY = `sa_scheme_setup_${user?._id || user?.id || user?.email || 'user'}`;
const SETUP_FIELDS = ['schDesign', 'schStart', 'schStartLesson', 'schEnd', 'schEndLesson', 'schTermStart', 'schTermEnd', 'schHtStart', 'schHtEnd', 'schExtra'];

const saveSetup = () => {
  try {
    const data = { holidays };
    SETUP_FIELDS.forEach((id) => { data[id] = $(id).value; });
    localStorage.setItem(SETUP_KEY, JSON.stringify(data));
  } catch { /* private window: skip */ }
};

const restoreSetup = () => {
  let data;
  try { data = JSON.parse(localStorage.getItem(SETUP_KEY)); } catch { data = null; }
  if (!data) return;

  const saved = designs.find((d) => d.key === data.schDesign);
  if (saved) {
    $('schPickGrade').value = String(saved.grade);
    fillSubjects();
    $('schDesign').value = data.schDesign;
    onDesignChange();
  }
  if (data.schStart && [...$('schStart').options].some((o) => o.value === data.schStart)) {
    $('schStart').value = data.schStart;
    fillStartLessons(data.schStartLesson);
  }
  if (data.schEnd && [...$('schEnd').options].some((o) => o.value === data.schEnd)) {
    $('schEnd').value = data.schEnd;
    fillEndLessons(data.schEndLesson);
  }
  ['schTermStart', 'schTermEnd', 'schHtStart', 'schHtEnd'].forEach((id) => { if (data[id]) $(id).value = data[id]; });
  if (Array.isArray(data.holidays)) { holidays = data.holidays.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)); renderChips(); }
  renderResourceBoxes();
};

const generate = async (squeeze = false) => {
  showError('');

  const design = currentDesign();
  if (!design) return showError('Please choose the grade and subject.');

  const problem = validateInputs();
  if (problem) return showError(problem);
  /* the document year is the year the term starts */
  $('schYear').value = $('schTermStart').value.slice(0, 4);
  saveSetup();

  const btn = $('schGenerate');
  const btnLabel = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generating…';

  try {
    const res = await API.post('/schemes/preview', {
      designKey     : design.key,
      startSubStrand: $('schStart').value,
      startLesson   : Number($('schStartLesson').value) > 1 ? Number($('schStartLesson').value) : undefined,
      endSubStrand  : $('schEnd').value,
      endLesson     : Number($('schEndLesson').value) < (Number(currentDesign()?.subStrands.find((x) => x.id === $('schEnd').value)?.lessons) || 0)
        ? Number($('schEndLesson').value) : undefined,
      termStart     : $('schTermStart').value,
      termEnd       : $('schTermEnd').value,
      halfTermStart : $('schHtStart').value || undefined,
      halfTermEnd   : $('schHtEnd').value || undefined,
      holidays,
      extraPerWeek  : Math.max(0, Math.min(15, Math.floor(Number($('schExtra')?.value) || 0))),
      squeeze       : squeeze === true,
    });

    if (!res?.ok) {
      $('schResult').hidden = true;
      return showError(res?.data?.message || 'Could not generate the scheme. Please try again.');
    }

    renderResult(res.data);
  } finally {
    btn.disabled = false;
    btn.innerHTML = btnLabel;
  }
};

/* ══════════════════════════════════════════════════════════
   SHOW THE RESULT
══════════════════════════════════════════════════════════ */
const renderResult = ({ summary, rows }) => {
  lastResult = { summary, rows };
  lessonData = null;
  $('schWriteStatus').textContent = '';
  if ($('schWeek')) {
    const weeks = [...new Set(rows.filter((r) => r.type === 'LESSON').map((r) => r.week))];
    $('schWeek').innerHTML = '<option value="">All weeks</option>' +
      weeks.map((w) => `<option value="${esc(w)}">Week ${esc(w)}</option>`).join('');
  }
  $('schProgress').hidden = true;
  $('schDocNote').hidden = false;
  $('kpiPlaced').textContent = `${summary.lessonsPlaced} of ${summary.lessonsRequired}`;
  $('kpiWeeks').textContent  = summary.weeksUsed;
  $('kpiFits').textContent   = summary.fits ? 'Yes' : 'No';

  const ht = rows.find((r) => r.type === 'HALF_TERM');
  $('kpiHalfTerm').textContent = ht
    ? `${fmtDate(ht.from)} – ${fmtDate(ht.to)}`
    : ($('schHtStart').value && $('schHtEnd').value
      ? `${fmtDate($('schHtStart').value)} – ${fmtDate($('schHtEnd').value)}`
      : 'None');

  const short = $('schShortfall');
  const last = summary.lastLesson;
  const reach = summary.reach;
  const where = (l) => `${l.subStrandId} ${l.subStrand}, lesson ${l.lessonInSubStrand} of ${l.lessonsInSubStrand}`;
  let html = '';
  if (summary.squeezed) {
    html = `<p>You chose to cover all ${esc(summary.lessonsRequired)} lessons in ${esc(summary.slotsAvailable)} periods, so some periods carry more than one lesson ` +
      '(they show on the same date). This is your choice and you can change it at any time.</p>' +
      '<div class="sch-short-actions"><button type="button" class="btn btn-secondary btn-sm" data-sf="normal">Back to one lesson per period</button></div>';
  } else if (!summary.fits) {
    html = `<p>The topics you chose need ${esc(summary.shortBy)} more lesson${summary.shortBy === 1 ? '' : 's'} than this term has.</p>`;
    if (reach) html += `<p><strong>Suggestion:</strong> this term holds ${esc(reach.lessonsPlaced)} lessons, which takes you up to ${esc(where(reach))}.</p>`;
    html += '<p>Going further is your decision. You can add extra lessons per week (remedials) above, or fit everything in anyway.</p>' +
      '<div class="sch-short-actions">' +
      (reach ? '<button type="button" class="btn btn-primary btn-sm" data-sf="reach">End at the suggestion</button> ' : '') +
      '<button type="button" class="btn btn-secondary btn-sm" data-sf="squeeze">Fit all my topics anyway</button></div>';
  } else if (last && last.lessonInSubStrand < last.lessonsInSubStrand) {
    html = `<p>This scheme stops at ${esc(where(last))}. For the next term, choose ${esc(last.subStrandId)} in "Start at" and "Begin at lesson" ${esc(last.lessonInSubStrand + 1)}.</p>`;
  }
  short.hidden = !html;
  short.innerHTML = html;

  let lastWeek = null;
  $('schBody').innerHTML = rows.map((r) => {
    if (r.type === 'HALF_TERM') {
      return `<tr class="sch-ht"><td colspan="6"><i class="fas fa-umbrella-beach"></i> HALF TERM &nbsp;·&nbsp; ${esc(fmtDate(r.from))} – ${esc(fmtDate(r.to))}</td></tr>`;
    }
    const startOfWeek = r.week !== lastWeek;
    lastWeek = r.week;
    return `<tr class="${startOfWeek ? 'sch-week-start' : ''}">
      <td><strong>${esc(r.week)}</strong>${startOfWeek && weekRange(r) ? `<br><small>${esc(weekRange(r))}</small>` : ''}</td>
      <td>${esc(r.lessonOfWeek)}</td>
      <td>${esc(r.day)} ${esc(fmtDate(r.date))}</td>
      <td>${esc(r.strand)}</td>
      <td>${esc(r.subStrand)}</td>
      <td>${esc(r.lessonInSubStrand)} of ${esc(r.lessonsInSubStrand)}</td>
    </tr>`;
  }).join('');

  $('schResult').hidden = false;
  $('schResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
  setupRecordPickers(rows);
};

/* ── Record of work: pick a sub-topic, a topic and a lesson ─────────
   Each option holds row numbers, so the choice narrows the rows. */
let recRows = [];
let recTopics = {};
const recLessonRows = () => recRows.filter((r) => r.type === 'LESSON');
const recTopicOf = (r) => recTopics[`${r.subStrandId}:${r.lessonInSubStrand}`] || '';
const fillSelect = (id, first, items) => {
  const el = $(id);
  if (!el) return;
  el.innerHTML = `<option value="">${esc(first)}</option>` +
    items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
};
const recSelected = () => {
  let list = recLessonRows();
  const sub = $('recSub')?.value, topic = $('recTopic')?.value, lesson = $('recLesson')?.value;
  if (sub)    list = list.filter((r) => String(r.subStrandId) === sub);
  if (topic)  list = list.filter((r) => (recTopicOf(r) || `Lessons ${r.lessonInSubStrand}`) === topic);
  if (lesson) list = list.filter((r) => String(recRows.indexOf(r)) === lesson);
  return list;
};
const recRefresh = (level) => {
  const lessons = recLessonRows();
  const sub = $('recSub').value;
  const inSub = sub ? lessons.filter((r) => String(r.subStrandId) === sub) : lessons;
  if (level <= 1) {
    const names = [...new Set(inSub.map((r) => recTopicOf(r) || `Lessons ${r.lessonInSubStrand}`))];
    fillSelect('recTopic', 'All topics', names.map((n) => [n, n]));
  }
  if (level <= 2) {
    const topic = $('recTopic').value;
    const inTopic = topic ? inSub.filter((r) => (recTopicOf(r) || `Lessons ${r.lessonInSubStrand}`) === topic) : inSub;
    fillSelect('recLesson', 'All lessons', inTopic.map((r) => [
      recRows.indexOf(r),
      `Lesson ${r.lessonInSubStrand} of ${r.lessonsInSubStrand} · ${r.day || ''} ${fmtDate(r.date)}`.replace(/\s+/g, ' '),
    ]));
  }
  const n = recSelected().length;
  if ($('recCount')) $('recCount').textContent = `${n} lesson${n === 1 ? '' : 's'} will go in the record of work.`;
};
const setupRecordPickers = async (rows) => {
  if (!$('recSub')) return;
  recRows = rows;
  recTopics = {};
  const seen = new Map();
  recLessonRows().forEach((r) => { if (!seen.has(r.subStrandId)) seen.set(r.subStrandId, `${r.subStrandId} ${r.subStrand}`); });
  fillSelect('recSub', 'All sub-topics', [...seen.entries()]);
  recRefresh(1);
  recTopics = await topicNames(rows);
  if (recRows !== rows) return;
  recRefresh(1);
};
['recSub', 'recTopic', 'recLesson'].forEach((id, i) => {
  $(id)?.addEventListener('change', () => recRefresh(i + 1));
});


/* ══════════════════════════════════════════════════════════
   TITLE OF THE DOCUMENT
   School and teacher come from the account; the teacher's name
   and TSC No. are remembered on this device for next time.
══════════════════════════════════════════════════════════ */
const TITLE_KEY = `sa_scheme_title_${user?._id || user?.id || user?.email || 'user'}`;

const readSaved = () => {
  try { return JSON.parse(localStorage.getItem(TITLE_KEY)) || {}; } catch { return {}; }
};
const writeSaved = (data) => {
  try { localStorage.setItem(TITLE_KEY, JSON.stringify(data)); } catch { /* private window: skip */ }
};

const initTitleFields = () => {
  const school = Auth.getSchool() || {};
  const saved  = readSaved();
  const acad   = school.academic || {};

  $('schSchool').value  = saved.school  || school.schoolName || school.name || '';
  $('schTeacher').value = saved.teacher || user.fullName || '';
  $('schTsc').value     = saved.tsc     || '';
  $('schYear').value    = acad.currentYear || school.currentYear || new Date().getFullYear();
  $('schTerm').value    = String(acad.currentTerm || school.currentTerm || 1);

  /* The year on the document follows the day the term starts (a term can start in 2027 while it is still 2026) */
  const followYear = () => {
    const d = $('schTermStart').value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) $('schYear').value = d.slice(0, 4);
  };
  $('schTermStart').addEventListener('change', followYear);

  ['schSchool', 'schTeacher', 'schTsc'].forEach((id) =>
    $(id).addEventListener('change', () =>
      writeSaved({ school: $('schSchool').value.trim(), teacher: $('schTeacher').value.trim(), tsc: $('schTsc').value.trim() })));
};

const readTitle = () => ({
  school : $('schSchool').value.trim(),
  teacher: $('schTeacher').value.trim(),
  tsc    : $('schTsc').value.trim(),
  year   : $('schYear').value.trim(),
  area   : $('schArea').value.trim(),
  grade  : $('schGrade').value.trim(),
  term   : $('schTerm').value,
});

const titleProblem = (t) => {
  if (!t.school)  return 'Please enter the school name.';
  if (!t.teacher) return 'Please enter the name of the teacher.';
  if (!t.area)    return 'Please enter the learning area.';
  if (!t.grade)   return 'Please enter the grade the scheme is used in.';
  if (!/^\d{4}$/.test(t.year)) return 'Please enter the year, for example 2026.';
  return '';
};

/* "8" and "grade 8" both become "Grade 8" */
const gradeLabel = (g) => (/^(grade\s*)?0$/i.test(String(g).trim()) ? 'PP1' : /^(grade\s*)?-1$/i.test(String(g).trim()) ? 'PP2' : /^\d/.test(g) ? `Grade ${g}` : g.replace(/^grade\b/i, 'Grade'));

/* ══════════════════════════════════════════════════════════
   BUILD THE DOCUMENTS
══════════════════════════════════════════════════════════ */
const dateLabel = (r) => `${r.day.charAt(0)}${r.day.slice(1).toLowerCase()} ${fmtDate(r.date)}`;

/* Written content for a row of the scheme, or null */
/* Written lessons win; otherwise what the curriculum design itself says for this lesson (sent with the scheme) */
const lessonFor = (r) => lessonData?.map[`${r.subStrandId}:${r.lessonInSubStrand}`]?.content || r.fromDesign || null;

/* A short lesson title from the outcome: "explain the importance of science" -> "Importance of science" */
const focusOf = (c) => {
  if (c?.focus) return c.focus;
  const list = (c?.outcomes || []).map((o) => String(o || '').trim()).filter(Boolean);
  const pick = list.find((o) => !/^(show|appreciate|value|develop|display|demonstrate)\s+(interest|appreciation|awareness|love|respect|curiosity)/i.test(o)) || list[0];
  if (!pick) return '';
  let t = pick.replace(/^(to\s+)?[a-z]+(\s+and\s+[a-z]+)?\s+(the\s+|a\s+|an\s+)?/i, '').replace(/[.;:,\s]+$/, '');
  if (t.length > 70) t = t.slice(0, 70).replace(/\s+\S*$/, '') + '…';
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
};

/* One plain question for the lesson (no bullet), rotating through the sub-strand's questions */
const kiqOf = (c, r) => {
  const q = (c.kiqs || []).filter(Boolean);
  return q.length ? q[((r.lessonInSubStrand || 1) - 1) % q.length].replace(/^[•\-\d.)\s]+/, '') : '';
};

/* "By the end of the lesson the learner should be able to:" then a) b) c) */
const lettered = (items) => {
  const list = (items || []).map((o) => String(o || '').trim().replace(/^[•\-\d.)\s]+/, '').replace(/^[a-z]\)\s+/i, '')).filter(Boolean);
  if (!list.length) return '';
  const lines = list.map((o, i) => `${String.fromCharCode(97 + i)}) ${o.charAt(0).toUpperCase()}${o.slice(1).replace(/[\s;,]+$/, '')}${/[.?!]$/.test(o) ? '' : '.'}`);
  return `By the end of the lesson the learner should be able to:\n${lines.join('\n')}`;
};

const bullets = (items) => (items || []).map((i) => `• ${i}`).join('\n');
/* A long list of resources runs on in one paragraph, so it does not make the row tall */
const runOn = (items) => ((items || []).length > 3 ? items.join('; ') : bullets(items));

const schemeColumns = (withDates) => [
  { header: 'Week',                       width: 9 },
  { header: 'Lesson',                     width: 6.2 },
  ...(withDates ? [{ header: 'Date', width: 7.5 }] : []),
  { header: 'Strand',                     width: 8 },
  { header: 'Sub-strand',                 width: 8 },
  { header: 'Specific learning outcomes', width: 15 },
  { header: 'Learning experiences',       width: 16 },
  { header: 'Key inquiry questions',      width: 11 },
  { header: 'Learning resources',         width: 10 },
  { header: 'Assessment',                 width: 9 },
  { header: 'Remarks',                    width: 9.5 },
];

/* Sign-off table at the end of the scheme of work and the record of work */
const SIGNOFF = () => ({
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
});

const buildSchemeSpec = (t, rows, withDates = false) => {
  const body = [];
  let lastWeek = null;

  rows.forEach((r) => {
    if (r.type === 'HALF_TERM') {
      body.push({ band: `HALF TERM  ·  ${fmtDate(r.from)} – ${fmtDate(r.to)} ${t.year}` });
      return;
    }
    const first = r.week !== lastWeek;
    lastWeek = r.week;
    const c = lessonFor(r);
    body.push([
      first ? weekLabel(r) : '', String(r.lessonOfWeek),
      ...(withDates ? [dateLabel(r)] : []),
      r.strand, (focusOf(c) && focusOf(c).toLowerCase() !== String(r.subStrand).toLowerCase()) ? `${r.subStrand}\n${focusOf(c)}` : r.subStrand,
      c ? lettered(c.outcomes) : '',
      c ? bullets(c.experiences) : '',
      c ? kiqOf(c, r) : '',
      c ? runOn(resourcesOf(r, c)) : '',
      c ? bullets(c.assessment) : '',
      '',
    ]);
  });

  const columns = schemeColumns(withDates);
  /* the text columns share the page by how much they hold, so no column wraps into a tall strip */
  const flex = columns.map((c, i) => i).filter((i) => !['Week', 'Lesson', 'Date', 'Remarks'].includes(columns[i].header));

  return {
    orientation: 'landscape',
    font       : 'times',
    fillPages  : true,
    title      : 'SCHEME OF WORK',
    subtitle   : `${gradeLabel(t.grade)} ${t.area} – TERM ${t.term} – ${t.year}`.toUpperCase(),
    meta: [
      [['SCHOOL', t.school],        ['LEARNING AREA', t.area]],
      [['TEACHER', t.teacher],      ['GRADE', t.grade]],
      [['TSC NO.', t.tsc],          ['TERM / YEAR', `Term ${t.term} / ${t.year}`]],
    ],
    columns: DocExport.fitWidths(columns, body, flex).map((c) => (c.header === 'Specific learning outcomes' ? { ...c, hang: true } : c)),
    rows   : body,
    extra  : SIGNOFF(),
  };
};

/* Record of work: one page for each week (or the week the teacher picked) */
const buildRecordSpecs = (t, rows, onlyWeek, topicOf = {}) => {
  const weeks = new Map();
  rows.filter((r) => r.type === 'LESSON').forEach((r) => {
    if (onlyWeek && String(r.week) !== String(onlyWeek)) return;
    if (!weeks.has(r.week)) weeks.set(r.week, []);
    weeks.get(r.week).push(r);
  });

  return [...weeks.entries()].map(([week, list]) => ({
    orientation: 'portrait',
    title      : 'RECORD OF WORK COVERED',
    subtitle   : `${gradeLabel(t.grade)} ${t.area} – TERM ${t.term} – WEEK ${week}`.toUpperCase(),
    meta: [
      [['SCHOOL', t.school]],
      [['TEACHER', t.teacher],     ['TSC NO.', t.tsc]],
      [['LEARNING AREA', t.area],  ['GRADE', gradeLabel(t.grade)]],
      [['TERM', `Term ${t.term}`], ['WEEK', String(week)]],
      [['YEAR', t.year]],
    ],
    columns: [
      { header: 'Date',         width: 14 },
      { header: 'Lesson',       width: 10 },
      { header: 'Work covered', width: 42 },
      { header: 'Comments',     width: 21 },
      { header: 'Signature',    width: 13 },
    ],
    rows: list.map((r) => {
      /* the topic taught, not a lesson number: "Fire triangle and fire control" */
      const topic = topicOf[`${r.subStrandId}:${r.lessonInSubStrand}`] || lessonFor(r)?.focus || '';
      return [dateLabel(r), `Lesson ${r.lessonOfWeek}`, topic ? `${r.subStrand}: ${topic}` : r.subStrand, '', ''];
    }),
    extra: SIGNOFF(),
  }));
};

/* ══════════════════════════════════════════════════════════
   WRITE THE LESSON CONTENT
   Asked for in steps of up to 5 lessons, so one slow request
   never holds the whole scheme up.
══════════════════════════════════════════════════════════ */
const STEP = 5;

/* { subStrandId: [lesson numbers used by the scheme] } -> list of runs of up to STEP */
const planRequests = (rows) => {
  const bySub = new Map();
  rows.filter((r) => r.type === 'LESSON').forEach((r) => {
    if (!bySub.has(r.subStrandId)) bySub.set(r.subStrandId, new Set());
    bySub.get(r.subStrandId).add(r.lessonInSubStrand);
  });

  const out = [];
  bySub.forEach((set, subStrandId) => {
    const nums = [...set].sort((a, b) => a - b);
    let run = [];
    nums.forEach((n) => {
      if (run.length && (n !== run[run.length - 1] + 1 || run.length === STEP)) {
        out.push({ subStrandId, from: run[0], to: run[run.length - 1] });
        run = [];
      }
      run.push(n);
    });
    if (run.length) out.push({ subStrandId, from: run[0], to: run[run.length - 1] });
  });
  return out;
};

const askContent = async (design, req) => {
  const body = { designKey: design.key, ...req, source: $('schSource')?.value || 'auto' };
  let res = await API.post('/schemes/content', body);
  if (!res?.ok && (!res?.status || res.status >= 500)) {
    res = await API.post('/schemes/content', body);   /* one more try for a slow or sleeping server */
  }
  return res;
};

const writeContent = async () => {
  if (writing || !lastResult) return;
  showError('');
  const design = currentDesign();
  if (!design) return;

  const requests = planRequests(lastResult.rows);
  if (!requests.length) return showError('There are no lessons to write.');

  writing = true;
  const btn = $('schWrite');
  btn.disabled = true;
  $('schProgress').hidden = false;
  $('schProgressBar').style.width = '0%';

  const data = { lang: 'en', labels: null, map: {} };
  let fromAi = 0, fromDesign = 0, stopped = '';

  for (let i = 0; i < requests.length; i += 1) {
    const req = requests[i];
    $('schWriteStatus').textContent = `Writing lessons… ${i + 1} of ${requests.length}`;

    const res = await askContent(design, req);
    if (!res?.ok) {
      stopped = res?.data?.message || 'Could not reach the server.';
      break;
    }

    data.lang = res.data.lang;
    data.labels = res.data.labels;
    res.data.lessons.forEach((l) => {
      data.map[`${req.subStrandId}:${l.lessonNo}`] = { source: l.source, content: l.content };
      if (l.source === 'design' || l.source === 'notes') fromDesign += 1; else fromAi += 1;
    });
    $('schProgressBar').style.width = `${Math.round(((i + 1) / requests.length) * 100)}%`;
  }

  writing = false;
  btn.disabled = false;

  if (data.labels) {
    lessonData = data;
    $('schDocNote').hidden = true;
  }

  const total = fromAi + fromDesign;
  if (stopped) {
    $('schWriteStatus').textContent = total ? `Stopped after ${total} lessons.` : '';
    showError(stopped);
  } else if (fromDesign && !fromAi) {
    $('schWriteStatus').textContent = `${total} lessons ready, taken from the curriculum design.`;
    showToast('Lessons were built from the curriculum design.', 'success');
  } else if (fromDesign) {
    $('schWriteStatus').textContent = `${total} lessons ready. ${fromDesign} came from the curriculum design.`;
  } else {
    $('schWriteStatus').textContent = `${total} lessons ready.`;
    showToast('Lesson content is ready.', 'success');
  }
};

/* ══════════════════════════════════════════════════════════
   DOWNLOAD / PRINT
══════════════════════════════════════════════════════════ */
/* { 'subStrandId:lessonNo': topic name } for the sub-strands in the scheme */
const topicNames = async (rows) => {
  const design = currentDesign();
  const map = {};
  if (!design) return map;
  const ids = [...new Set(rows.filter((r) => r.type === 'LESSON').map((r) => r.subStrandId))];
  await Promise.all(ids.map(async (id) => {
    try {
      const res = await API.post('/schemes/topics', { designKey: design.key, subStrandId: id });
      (res?.data?.groups || []).forEach((g) => {
        for (let n = g.from; n <= g.to; n++) map[`${id}:${n}`] = g.label;
      });
    } catch { /* the lesson's own focus is used */ }
  }));
  return map;
};

const exportDoc = async (kind, format, button) => {
  showError('');
  if (!lastResult) return showError('Please generate first.');

  const t = readTitle();
  const problem = titleProblem(t);
  if (problem) {
    showError(problem);
    $('schSchool').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const libsReady = window.jspdf?.jsPDF && window.docx;
  if (!libsReady || !window.DocExport) {
    return showError('The download tools did not load. Check your internet connection and refresh the page.');
  }

  const specs = kind === 'scheme' ? [buildSchemeSpec(t, lastResult.rows, $('schShowDates')?.checked)]
              : buildRecordSpecs(t, $('recSub') ? recSelected() : lastResult.rows, $('schWeek')?.value, await topicNames(lastResult.rows));

  if (!specs.length) return showError('There are no lessons to put in this document.');

  const base = [
    kind === 'scheme' ? 'Scheme_of_Work' : 'Record_of_Work',
    DocExport.safeName(gradeLabel(t.grade)),
    DocExport.safeName(t.area),
    `Term${t.term}`, t.year,
  ].join('_');

  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Please wait…';

  try {
    await new Promise((r) => setTimeout(r, 30));          /* let the button repaint first */
    if (format === 'pdf')        { DocExport.downloadPdf(specs, base);  showToast('PDF downloaded.', 'success'); }
    else if (format === 'docx')  { await DocExport.downloadDocx(specs, base); showToast('Word file downloaded.', 'success'); }
    else                         { DocExport.printPdf(specs); }
  } catch (err) {
    console.error(err);
    showError('Could not create the file. Please try again.');
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
};

/* ══════════════════════════════════════════════════════════
   SET-UP CHECK (admins): does storage and Gemini work?
══════════════════════════════════════════════════════════ */
const runSetupCheck = async () => {
  const btn = $('schCheck');
  btn.disabled = true;
  $('schCheckBusy').textContent = 'Testing…';
  try {
    const res = await API.get('/schemes/status');
    if (!res?.ok) {
      $('schCheckBusy').textContent = '';
      return showError(res?.data?.message || 'Could not run the check. Please try again.');
    }
    const d = res.data;
    const line = (name, ok, text) => `<li><strong>${esc(name)}</strong> ${ok ? 'Works.' : 'Not working.'} ${esc(text || '')}</li>`;
    $('schCheckList').innerHTML =
      line('Server', d.node.ok, `Node ${d.node.version}. ${d.node.message || ''}`) +
      line('Storage', d.storage.ok, d.storage.message) +
      line('Gemini', d.gemini.ok, `${d.gemini.message} (model: ${d.gemini.model})`) +
      (d.backup ? line('Backup AI', d.backup.ok, d.backup.message) : '');
    $('schCheckList').hidden = false;
    $('schCheckBusy').textContent = '';
  } finally {
    btn.disabled = false;
  }
};

if (PAGE === 'scheme' && ['admin', 'superadmin'].includes(user.role)) {
  $('schCheckCard').hidden = false;
  $('schCheck').addEventListener('click', runSetupCheck);
}

/* ══════════════════════════════════════════════════════════
   WIRE UP
══════════════════════════════════════════════════════════ */
$('schDesign').addEventListener('change', onDesignChange);
$('schPickGrade').addEventListener('change', () => { fillSubjects(); onDesignChange(); });
$('schStart').addEventListener('change', () => { fillStartLessons(1); renderResourceBoxes(); });
document.querySelectorAll('input[name="schResMode"]').forEach((r) => r.addEventListener('change', () => {
  const d = currentDesign();
  if (d) ResourceSettings.setManual(d.key, document.querySelector('input[name="schResMode"]:checked').value === 'manual');
  renderResourceBoxes();
}));
$('schShortfall').addEventListener('click', (e) => {
  const act = e.target.closest('[data-sf]')?.dataset.sf;
  if (!act || !lastResult) return;
  if (act === 'reach') {
    const r = lastResult.summary.reach;
    if (!r) return;
    $('schEnd').value = r.subStrandId;
    fillEndLessons(r.lessonInSubStrand);
    renderResourceBoxes();
    generate();
  } else {
    generate(act === 'squeeze');
  }
});
$('schEnd').addEventListener('change', () => { fillEndLessons(); renderResourceBoxes(); });
$('schAddHoliday').addEventListener('click', addHoliday);
$('schHoliday').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addHoliday(); } });
$('schChips').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-date]');
  if (!btn) return;
  holidays = holidays.filter((d) => d !== btn.dataset.date);
  renderChips();
});
$('schGenerate').addEventListener('click', generate);
$('schWrite').addEventListener('click', writeContent);
document.querySelector('.sch-downloads').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-doc]');
  if (btn) exportDoc(btn.dataset.doc, btn.dataset.fmt, btn);
});

initTitleFields();
loadDesigns();
