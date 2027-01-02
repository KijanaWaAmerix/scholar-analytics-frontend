/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Lesson Plan Page (one lesson)
   File: js/lesson-plans.js  Version: 1.0
   Connected to: GET /api/schemes/designs, POST /api/schemes/content
═══════════════════════════════════════════════════════════ */

const user = requireAuth(['admin', 'teacher', 'superadmin']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);

/* PP1 (0) then PP2 (-1) come before Grade 1 */
const gradeRank = (g) => (Number(g) === 0 ? -2 : Number(g) === -1 ? -1 : Number(g));

let designs = [];
let current = null;   /* { lang, labels, lesson: { lessonNo, source, content }, fields } */

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

const showError = (message) => { $('lpError').textContent = message || ''; };

const currentDesign = () => designs.find((d) => d.key === $('lpDesign').value);

/* "8" and "grade 8" both become "Grade 8" */
/* Pre-Primary designs carry grade 0 (PP1) and -1 (PP2) */
const gradeLabel = (g) => (/^(grade\s*)?0$/i.test(String(g).trim()) ? 'PP1' : /^(grade\s*)?-1$/i.test(String(g).trim()) ? 'PP2' : /^\d/.test(String(g)) ? `Grade ${g}` : String(g).replace(/^grade\b/i, 'Grade'));

/* ── Remember school and teacher on this device ───────────── */
const SAVE_KEY = `sa_plan_title_${user?._id || user?.id || user?.email || 'user'}`;
const readSaved = () => { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch { return {}; } };
const writeSaved = (d) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)); } catch { /* skip */ } };

const initFields = () => {
  const school = Auth.getSchool() || {};
  const saved  = readSaved();
  $('lpSchool').value  = saved.school  || school.schoolName || school.name || '';
  $('lpTeacher').value = saved.teacher || user.fullName || '';
  if (saved.time) $('lpTime').value = saved.time;
  ['lpSchool', 'lpTeacher', 'lpTime'].forEach((id) =>
    $(id).addEventListener('change', () =>
      writeSaved({ school: $('lpSchool').value.trim(), teacher: $('lpTeacher').value.trim(), time: $('lpTime').value.trim() })));
};

/* ── Designs, sub-strands and lessons ─────────────────────── */
const loadDesigns = async () => {
  const res = await API.get('/schemes/designs');
  if (!res?.ok) {
    $('lpDesign').innerHTML = '<option value="">Could not load</option>';
    return showError(res?.data?.message || 'Could not load the curriculum designs. Please try again.');
  }
  designs = res.data.designs || [];
  if (!designs.length) {
    $('lpDesign').innerHTML = '<option value="">No designs available</option>';
    return;
  }
  const grades = [...new Set(designs.map((d) => String(d.grade)))].sort((a, b) => gradeRank(a) - gradeRank(b));
  $('lpPickGrade').innerHTML = grades.map((g) => `<option value="${esc(g)}">${esc(gradeLabel(g))}</option>`).join('');
  fillSubjects();
  onDesignChange();
};

/* Only the subjects of the chosen grade */
const fillSubjects = () => {
  const grade = $('lpPickGrade').value;
  $('lpDesign').innerHTML = designs
    .filter((d) => String(d.grade) === grade)
    .map((d) => `<option value="${esc(d.key)}">${esc(d.learningArea)}</option>`)
    .join('');
};

const currentSub = () => currentDesign()?.subStrands.find((s) => s.id === $('lpSub').value);

/* Strand first, then only the sub-strands of that strand */
const onDesignChange = () => {
  const design = currentDesign();
  const strand = $('lpStrand');
  if (!design) { strand.disabled = true; $('lpSub').disabled = true; return; }
  const seen = [];
  design.subStrands.forEach((s) => { if (!seen.some((g) => g.id === s.strandId)) seen.push({ id: s.strandId, name: s.strand }); });
  strand.innerHTML = seen.map((g) => `<option value="${esc(g.id)}">${esc(g.id)} ${esc(g.name)}</option>`).join('');
  strand.disabled = !seen.length;
  onStrandChange();
};

const onStrandChange = () => {
  const design = currentDesign();
  const sub = $('lpSub');
  if (!design) { sub.disabled = true; return; }
  sub.innerHTML = design.subStrands
    .filter((s) => s.strandId === $('lpStrand').value)
    .map((s) => `<option value="${esc(s.id)}">${esc(s.id)} ${esc(s.name)}</option>`)
    .join('');
  sub.disabled = !sub.options.length;
  onSubChange();
};

/* The topics of the chosen sub-strand. No lesson numbers: the teacher picks what is to be taught,
   because a class seldom gets all the suggested lessons. */
let topicGroups = [];
const onSubChange = () => {
  const s = currentSub();
  const sel = $('lpLesson');
  topicGroups = [];
  if (!s) { sel.disabled = true; return; }
  sel.innerHTML = '<option value="0">Loading the lessons…</option>';
  sel.disabled = true;
  loadTopics(s);
};

let labelToken = 0;
const loadTopics = async (s) => {
  const token = ++labelToken;
  const design = currentDesign();
  const sel = $('lpLesson');
  if (!design) return;
  let names = [];
  try {
    const res = await API.post('/schemes/topics', { designKey: design.key, subStrandId: s.id });
    if (token !== labelToken) return;
    if (res?.ok) names = res.data.topics || [];
  } catch { /* numbered lessons are offered below */ }
  /* One plan is for ONE lesson: the list has every lesson of the sub-strand, one by one */
  const total = Math.max(1, Number(s.lessons) || names.length || 1);
  const groups = Array.from({ length: total }, (_, i) => ({
    no: i + 1, label: String(names[i] || '').trim() || s.name, from: i + 1, to: i + 1, covers: [],
  }));
  topicGroups = groups;
  sel.innerHTML = groups.map((g, i) => `<option value="${i}">Lesson ${g.no}: ${esc(g.label)}</option>`).join('');
  sel.disabled = false;
};

/* ── Suggest the sub-strand from what the teacher typed ───── */
const stemSet = (text) => new Set((String(text || '').toLowerCase().match(/[a-z\u00c0-\u024f]{4,}/g) || []).map((w) => w.slice(0, 5)));
const suggestSub = () => {
  const typed = $('lpTopic').value.trim();
  const design = currentDesign();
  const note = $('lpSuggest');
  note.textContent = '';
  if (typed.length < 4 || !design) return;
  const want = stemSet(typed);
  const ranked = design.subStrands
    .map((s) => ({ s, n: [...stemSet(`${s.name} ${s.strand}`)].filter((w) => want.has(w)).length }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  if (!ranked.length || (ranked[1] && ranked[1].n === ranked[0].n)) return;          /* no clear winner: leave the choice to the teacher */
  const best = ranked[0].s;
  if (best.id !== $('lpSub').value) {
    $('lpStrand').value = best.strandId;
    onStrandChange();
    $('lpSub').value = best.id;
    onSubChange();
  }
  note.textContent = `Sub-strand chosen for you: ${best.id} ${best.name}. Change it below if it is wrong.`;
};

/* ── Text of the lesson plan ──────────────────────────────── */
const TEXT = {
  en: { school: 'SCHOOL', teacher: 'TEACHER', area: 'LEARNING AREA', grade: 'GRADE', roll: 'ROLL', date: 'DATE', time: 'TIME',
        strand: 'STRAND', sub: 'SUB-STRAND', lesson: 'Lesson', minutes: 'minutes', head: ['Section', 'Details'],
        competencies: 'Core competencies', values: 'Values', pcis: 'Pertinent and contemporary issues' },
  sw: { school: 'SHULE', teacher: 'MWALIMU', area: 'SOMO', grade: 'DARAJA', roll: 'IDADI', date: 'TAREHE', time: 'MUDA',
        strand: 'MADA', sub: 'MADA NDOGO', lesson: 'Somo', minutes: 'dakika', head: ['Kipengele', 'Maelezo'],
        competencies: 'Umilisi msingi', values: 'Maadili', pcis: 'Masuala mtambuko' },
};

const bullets = (items) => (items || []).map((i) => `• ${i}`).join('\n');
const plain   = (items) => (items || []).map((i) => String(i).split(':')[0].trim()).filter(Boolean).join(', ');

const longDate = (iso) => !iso ? '' :
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/* what the teacher typed for this strand on the schemes page, if they chose to type them */
const typedResources = (cur) => {
  const sub = currentSub();
  const design = designs.find((d) => d.key === $('lpDesign').value);
  return design && sub && typeof ResourceSettings !== 'undefined' ? ResourceSettings.override(design.key, sub.strandId) : null;
};

/* The lesson plan follows the CBC layout: particulars, sections 1 to 11, and a stage table for the lesson development.
   Competencies, values, PCIs, inquiry questions, outcomes, resources and assessment come from the curriculum design. */
const EXTRA = {
  en: { dur: 'DURATION', lessonTitle: 'LESSON', lessonNo: 'LESSON NUMBER',
        stage: 'Stage', teacherAct: "Teacher's activities", learnerAct: "Learners' activities", time: 'Time',
        breakdown: (m) => `${m}-minute lesson breakdown`, min: 'min',
        dev1: 'Lesson development 1', dev2: 'Lesson development 2',
        introL: 'Recall earlier learning and respond to questions.', concT: 'Summarises the lesson and asks assessment questions.',
        concL: 'Answer questions and give examples.', refT: 'Evaluates achievement of the learning outcomes.', refL: 'Participate in feedback.',
        guide: (t) => `Guides learners: ${t}`,
        assessLead: 'The teacher assesses learners through:',
        extension: 'Extension activity', parental: 'Parental and community involvement', reflection: "Teacher's reflection",
        extText: (t) => `Learners find examples related to "${t}" at home or in their community and share them in the next lesson.`,
        parText: (t) => `Learners discuss "${t}" with parents or guardians and how it is used in daily life at home.`,
        junior: 'JUNIOR SCHOOL', primary: 'PRIMARY SCHOOL', pre: 'PRE-PRIMARY' },
  sw: { dur: 'MUDA', lessonTitle: 'SOMO', lessonNo: 'NAMBA YA SOMO',
        stage: 'Hatua', teacherAct: 'Shughuli za mwalimu', learnerAct: 'Shughuli za wanafunzi', time: 'Muda',
        breakdown: (m) => `Mgawanyo wa somo la dakika ${m}`, min: 'dak',
        dev1: 'Ukuzaji wa somo 1', dev2: 'Ukuzaji wa somo 2',
        introL: 'Wanakumbuka yale waliyojifunza awali na kujibu maswali.', concT: 'Anafupisha somo na kuuliza maswali ya tathmini.',
        concL: 'Wanajibu maswali na kutoa mifano.', refT: 'Anatathmini kufikiwa kwa matokeo ya kujifunza.', refL: 'Wanashiriki katika maoni.',
        guide: (t) => `Anawaongoza wanafunzi: ${t}`,
        assessLead: 'Mwalimu anatathmini wanafunzi kupitia:',
        extension: 'Shughuli ya ziada', parental: 'Ushirikishwaji wa wazazi na jamii', reflection: 'Tafakari ya mwalimu',
        extText: (t) => `Wanafunzi hutafuta mifano inayohusiana na "${t}" nyumbani au katika jamii na kuishiriki katika somo lijalo.`,
        parText: (t) => `Wanafunzi huzungumza na wazazi au walezi kuhusu "${t}" na jinsi inavyotumika maishani nyumbani.`,
        junior: 'SHULE YA SEKONDARI MSINGI', primary: 'SHULE YA MSINGI', pre: 'CHEKECHEA' },
};

const numbered = (items) => (items || []).map((i, k) => `${k + 1}. ${String(i).replace(/^[•\-\d.)\s]+/, '')}`).join('\n');
const dashed   = (items) => (items || []).map((i) => `- ${String(i).replace(/^[•\-\s]+/, '')}`).join('\n');

/* rows of the document: { heading }, { text }, { cells, bold } */
const sections = (cur) => {
  const { labels: L, lang, lesson } = cur;
  const X = TEXT[lang], E = EXTRA[lang];
  const c = lesson.content;
  const total = cur.designMinutes;
  const topic = cur.topicLabel;
  const book = (cur.fields.book || '').trim();

  const parts = (c.development || []).filter((d) => d && (d.title || (d.steps || []).length));
  const steps = (d) => (d.steps || []).map((x) => `- ${String(x).replace(/^[•\-\s]+/, '')}`).join('\n');
  const first = parts[0], rest = parts.slice(1);
  const devMinutes = Math.max(10, total - 15);
  const t1 = rest.length ? Math.round(devMinutes * 0.4 / 5) * 5 || 5 : devMinutes;
  const devRows = [];
  const bookStep = book ? `${lang === 'sw' ? 'Waongoze wanafunzi kufanya shughuli na mifano katika' : 'Guide learners through the activities and examples in'} ${book}.` : '';
  if (first) devRows.push([E.dev1, E.guide(first.title || topic), [bookStep && `- ${bookStep}`, steps(first)].filter(Boolean).join('\n'), `${t1} ${E.min}`]);
  if (rest.length) {
    devRows.push([E.dev2, E.guide(rest.map((d) => d.title).filter(Boolean).join('; ') || topic), rest.map(steps).filter(Boolean).join('\n'), `${devMinutes - t1} ${E.min}`]);
  }

  /* Key inquiry questions that are about THIS lesson (up to three). The design's questions cover the whole
     sub-strand, so each one is kept only if it shares a word with the lesson or its outcomes. */
  const stems = (text) => new Set((String(text || '').toLowerCase().match(/[a-z\u00c0-\u024f]{4,}/g) || []).map((w) => w.slice(0, 5)));
  const kiqs = (c.kiqs || []).filter(Boolean);
  /* words every question of the sub-strand shares ("hard", "water") say nothing about which lesson it is for */
  const common = new Set(stems(cur.fields.sub));
  const seen = new Map();
  kiqs.forEach((q) => stems(q).forEach((w) => seen.set(w, (seen.get(w) || 0) + 1)));
  seen.forEach((n, w) => { if (kiqs.length >= 3 && n >= 2) common.add(w); });
  const lessonWords = new Set([...stems([topic, ...(c.outcomes || [])].join(' '))].filter((w) => !common.has(w)));
  const fit = (q) => [...stems(q)].filter((w) => lessonWords.has(w)).length;
  let shownKiqs = kiqs.map((q) => ({ q, n: fit(q) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => x.q);
  /* none of them fits this lesson: ask one plain question about it rather than show one about something else */
  if (!shownKiqs.length && topic) shownKiqs = [lang === 'sw' ? `Tunajifunza nini kuhusu ${topic}?` : `What do we need to know about ${topic.charAt(0).toLowerCase()}${topic.slice(1)}?`];
  const resources = [...(book ? [book] : []), ...(typedResources(cur) || c.resources || [])];
  let n = 0;
  const H = (label) => ({ heading: `${++n}. ${label}` });

  const rows = [
    H(L.outcomes),
    { text: `${L.outcomesLead}\n${numbered(c.outcomes)}` },
    H(L.kiq),
    { text: dashed(shownKiqs) },
    H(X.competencies),
    { text: dashed(c.competencies) },
    H(X.pcis),
    { text: dashed((c.pcis || []).map((i) => String(i).split(':')[0].trim())) },
    H(X.values),
    { text: dashed((c.values || []).map((i) => String(i).split(':')[0].trim())) },
    H(L.resources),
    { text: dashed(resources) },
    H(L.organisation),
    { text: c.organisation || '' },
    H(L.development),
    { text: E.breakdown(total) },
    { cells: [E.stage, E.teacherAct, E.learnerAct, E.time], bold: true },
    [L.introduction, (c.introduction || []).join(' '), E.introL, `5 ${E.min}`],
    ...devRows,
    [L.conclusion, (c.conclusion || []).join(' ') || E.concT, E.concL, `5 ${E.min}`],
    [L.reflection, E.refT, E.refL, `5 ${E.min}`],
    H(L.assessment),
    { text: `${E.assessLead}\n${dashed(c.assessment)}` },
    H(E.extension),
    { text: (c.extended || []).length ? dashed(c.extended) : E.extText(topic) },
    H(E.parental),
    { text: E.parText(topic) },
    H(E.reflection),
    { text: '\n\n\n' },
  ];
  /* a heading with nothing under it is left out, and the numbers close up */
  const empty = (r) => r && r.text !== undefined && !String(r.text).trim() && r.text !== '\n\n\n';
  const kept = rows.filter((r, i) => !empty(r) && !(r.heading !== undefined && empty(rows[i + 1])));
  let k = 0;
  return kept.map((r) => (r.heading !== undefined ? { heading: `${++k}. ${r.heading.replace(/^\d+\.\s*/, '')}` } : r));
};

const buildSpec = (cur) => {
  const { fields: f, lang, labels: L } = cur;
  const X = TEXT[lang], E = EXTRA[lang];
  const raw = String(f.grade).trim();
  const gNum = Number(raw.replace(/[^\d-]/g, ''));
  const level = /^pp/i.test(raw) || (raw !== '' && gNum <= 0) ? E.pre : gNum >= 7 ? E.junior : E.primary;
  return {
    orientation: 'portrait',
    title      : L.lessonPlan,
    subtitle   : `${level} – ${gradeLabel(f.grade)}`.toUpperCase(),
    meta: [
      [[X.school, f.school]],
      [[X.teacher, f.teacher], [X.roll, f.roll]],
      [[X.area, f.area], [X.grade, gradeLabel(f.grade)]],
      [[X.date, longDate(f.date)], [X.time, f.time]],
      [[X.strand, f.strand]],
      [[X.sub, f.sub]],
      [[E.lessonTitle, cur.topicLabel]],
      [[E.dur, `${cur.designMinutes} ${X.minutes}`], ...(cur.typed ? [] : [[E.lessonNo, String(cur.lesson.lessonNo || 1)]])],
    ],
    noHead: true,
    columns: [
      { header: E.stage, width: 20 },
      { header: E.teacherAct, width: 36 },
      { header: E.learnerAct, width: 36 },
      { header: E.time, width: 8 },
    ],
    rows: cur.rows || sections(cur),
  };
};

/* ── Write the lesson plan ────────────────────────────────── */
const readFields = () => {
  const design = currentDesign();
  const sub = currentSub();
  return {
    school : $('lpSchool').value.trim(),
    teacher: $('lpTeacher').value.trim(),
    area   : design?.learningArea || '',
    grade  : design ? String(design.grade) : '',
    roll   : $('lpRoll').value.trim(),
    date   : $('lpDate').value,
    time   : $('lpTime').value.trim(),
    book   : $('lpBook').value.trim(),
    strand : sub?.strand || '',
    sub    : sub?.name || '',
  };
};

const problemWith = (f) => {
  if (!f.school)  return 'Please enter the school name.';
  if (!f.teacher) return 'Please enter the name of the teacher.';
  if (!f.area || !f.sub) return 'Please choose the learning area and the sub-strand.';
  return '';
};

const write = async () => {
  showError('');
  const f = readFields();
  const problem = problemWith(f);
  if (problem) return showError(problem);

  const design = currentDesign();
  const group = topicGroups[Number($('lpLesson').value)] || topicGroups[0];
  if (!group) return showError('Please wait for the lessons to load, then choose one.');
  const btn = $('lpWrite');
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Writing…';

  try {
    /* A topic plan is planned from the notes found for the topic (the typed topic wins over the list) */
    const typed = $('lpTopic') ? $('lpTopic').value.trim() : '';
    const listed = [group.label, ...(group.covers || []).filter((c) => c !== group.label)].join('. ');
    const body = {
      designKey: design.key, subStrandId: $('lpSub').value, from: group.from, to: group.to,
      source: $('lpFrom').value, topic: typed || listed,
      ...($('lpOwn').value.trim() ? { teacherNotes: $('lpOwn').value.trim() } : {}),
    };
    let res = await API.post('/schemes/content', body);
    if (!res?.ok && (!res?.status || res.status >= 500)) res = await API.post('/schemes/content', body);

    if (!res?.ok) return showError(res?.data?.message || 'Could not write the lesson plan. Please try again.');

    current = {
      lang: res.data.lang, labels: res.data.labels, lesson: res.data.lessons[0],
      fields: f, designMinutes: design.lessonMinutes || 40,
      topicLabel: typed ? (typed.length > 60 ? `${typed.slice(0, 57)}…` : typed) : group.label,
    };
    current.typed = Boolean(typed);                   /* a typed lesson has no lesson number */
    current.stats = res.data.stats || null;
    current.rows = sections(current);                 /* the teacher can edit these before downloading */
    render();
  } finally {
    btn.disabled = false;
    btn.innerHTML = label;
  }
};

const render = () => {
  const rows = current.rows || sections(current);
  const cell = (tag, r, c, text) => `<${tag} contenteditable="true" spellcheck="true" data-r="${r}" data-c="${c}" style="text-align:left;vertical-align:top;white-space:pre-line">${esc(text)}</${tag}>`;
  $('lpPreview').innerHTML = rows.map((r, i) => {
    if (r.heading !== undefined) return `<tr><th colspan="4" style="text-align:left;background:#f1f3f6">${esc(r.heading)}</th></tr>`;
    if (r.text !== undefined)    return `<tr>${cell('td', i, 0, r.text).replace('<td ', '<td colspan="4" ')}</tr>`;
    if (r.cells)                 return `<tr>${r.cells.map((c) => `<th style="text-align:left;vertical-align:top">${esc(c)}</th>`).join('')}</tr>`;
    return `<tr>${r.map((c, k) => (k === 0 ? `<th style="text-align:left;vertical-align:top;white-space:pre-line">${esc(c)}</th>` : cell('td', i, k, c))).join('')}</tr>`;
  }).join('');
  $('lpDocName').textContent = `${current.fields.sub} – ${current.topicLabel}`;
  const src = current.lesson.source;
  const st = current.stats;
  const pieces = st ? st.definitions + st.facts + st.examples + st.activities : 0;
  $('lpSource').textContent =
      src === 'own'    ? 'Built from the notes you pasted and the curriculum design, without AI. You can edit any part below before downloading.'
    : src === 'notes'  ? `Built from your saved notes (${pieces} points found about this lesson) and the curriculum design, without AI. Read it and edit any part below before downloading.`
    : src === 'design' ? 'No notes were found for this lesson, so this plan is built from the curriculum design only. Paste your own notes above for a fuller plan. You can edit any part below.'
    : 'You can edit any part below before downloading.';
  $('lpResult').hidden = false;
  $('lpResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

/* Keep what the teacher edits in the preview, so the PDF and Word file carry it */
$('lpPreview').addEventListener('input', (e) => {
  const td = e.target.closest('[data-r]');
  if (!td || !current?.rows) return;
  const row = current.rows[Number(td.dataset.r)];
  const text = td.innerText.replace(/\n{3,}/g, '\n\n');
  if (row.text !== undefined) row.text = text;
  else if (Array.isArray(row)) row[Number(td.dataset.c)] = text;
});

/* ── Download / print ─────────────────────────────────────── */
const exportDoc = async (format, button) => {
  showError('');
  if (!current) return showError('Write the lesson plan first.');
  if (!(window.jspdf?.jsPDF && window.docx && window.DocExport)) {
    return showError('The download tools did not load. Check your internet connection and refresh the page.');
  }

  const f = current.fields;
  const spec = buildSpec(current);
  const base = ['Lesson_Plan', DocExport.safeName(gradeLabel(f.grade)), DocExport.safeName(f.sub), DocExport.safeName(current.topicLabel).slice(0, 40)].join('_');

  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Please wait…';
  try {
    await new Promise((r) => setTimeout(r, 30));
    if (format === 'pdf')       { DocExport.downloadPdf([spec], base); showToast('PDF downloaded.', 'success'); }
    else if (format === 'docx') { await DocExport.downloadDocx([spec], base); showToast('Word file downloaded.', 'success'); }
    else                        { DocExport.printPdf([spec]); }
  } catch (err) {
    console.error(err);
    showError('Could not create the file. Please try again.');
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
};

/* ── Wire up ──────────────────────────────────────────────── */
$('lpDesign').addEventListener('change', onDesignChange);
$('lpPickGrade').addEventListener('change', () => { fillSubjects(); onDesignChange(); });
$('lpStrand').addEventListener('change', onStrandChange);
$('lpSub').addEventListener('change', onSubChange);
$('lpWrite').addEventListener('click', write);
$('lpTopic').addEventListener('change', suggestSub);
document.querySelector('.sch-downloads').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-fmt]');
  if (btn) exportDoc(btn.dataset.fmt, btn);
});

/* ── Check the curriculum designs ─────────────────────────── */
const LEVEL_TXT = { ok: ['ok', '#1f7a45'], default: ['standard wording', '#64748b'], few: ['a few missing', '#9a6b00'], weak: ['weak', '#c2410c'], missing: ['missing', '#b3261e'] };
const STATUS_TXT = { good: ['Good', '#1f7a45'], check: ['Check', '#c2410c'], poor: ['Poor', '#b3261e'], missing: ['Empty', '#b3261e'] };
const runAudit = async () => {
  const btn = $('lpAuditBtn'), out = $('lpAuditOut');
  btn.disabled = true; out.innerHTML = '<p class="sch-doc-note">Checking every design…</p>';
  const res = await API.get('/schemes/audit');
  btn.disabled = false;
  if (!res?.ok) { out.innerHTML = `<p class="sch-error" style="display:block">${esc(res?.data?.message || 'Could not check the designs. Please try again.')}</p>`; return; }
  const list = res.data.designs || [];
  const problems = list.filter((d) => d.status !== 'good');
  out.innerHTML = `<p style="margin:0 0 8px"><strong>${list.length}</strong> designs checked. <strong style="color:${problems.length ? '#c2410c' : '#1f7a45'}">${problems.length ? `${problems.length} need attention` : 'All are complete'}</strong>.` +
    (res.data.storageProblem ? ` <span style="color:#b3261e">Storage problem: ${esc(res.data.storageProblem)}</span>` : '') + '</p>' +
    '<div class="table-wrapper"><table class="students-table"><thead><tr><th>Grade</th><th>Learning area</th><th>Sub-strands</th><th>Lessons</th><th>Result</th><th>What is thin or missing</th><th>Notes</th></tr></thead><tbody>' +
    list.map((d) => {
      const st = STATUS_TXT[d.status] || STATUS_TXT.check;
      const gaps = d.sections.filter((x) => x.level !== 'ok').map((x) => `${esc(x.label)}: <span style="color:${LEVEL_TXT[x.level][1]}">${esc(LEVEL_TXT[x.level][0])}${x.missing ? ` (${x.missing} of ${d.subStrands})` : ''}</span>`);
      if (d.noLessons) gaps.push(`<span style="color:#b3261e">${d.noLessons} sub-strands have no lesson count</span>`);
      if (d.estimatedLessonCounts) gaps.push(`${d.estimatedLessonCounts} lesson counts were estimated`);
      return `<tr><td>${esc(gradeLabel(d.grade))}</td><td>${esc(d.learningArea)}</td><td>${esc(d.subStrands)}</td><td>${esc(d.lessons)}</td><td><strong style="color:${st[1]}">${st[0]}</strong></td><td>${gaps.join('<br>') || '-'}</td><td data-notes-cell="${esc(d.key)}"><button type="button" class="btn btn-secondary btn-sm" data-notes="${esc(d.key)}">Check notes</button></td></tr>`;
    }).join('') + '</tbody></table></div>';
};
$('lpAuditBtn').addEventListener('click', runAudit);

/* Notes of one design: missing, or not about their sub-strand (those are never used in a lesson plan) */
const NOTES_TXT = { none: ['no notes', '#64748b'], unrelated: ['notes are not about this sub-strand', '#b3261e'], partly: ['some notes are not about it', '#9a6b00'], ok: ['ok', '#1f7a45'] };
const checkNotes = async (key, cell, button) => {
  button.disabled = true; button.textContent = 'Checking…';
  const res = await API.get(`/schemes/notes-audit?designKey=${encodeURIComponent(key)}`);
  if (!res?.ok) { button.disabled = false; button.textContent = 'Check notes'; cell.insertAdjacentHTML('beforeend', `<div style="color:#b3261e">${esc(res?.data?.message || 'Could not check. Try again.')}</div>`); return; }
  const d = res.data, sm = d.summary;
  const bad = d.subStrands.filter((r) => r.notes !== 'ok' || r.suspectLessons.length);
  cell.innerHTML = `<div><strong>${sm.noNotes}</strong> of ${sm.subStrands} have no notes; <strong style="color:${sm.unrelated ? '#b3261e' : 'inherit'}">${sm.unrelated}</strong> have notes that are not about them; <strong>${sm.partly}</strong> partly; <strong style="color:${sm.suspectLessons ? '#b3261e' : 'inherit'}">${sm.suspectLessons}</strong> saved lessons look wrong.</div>` +
    (bad.length ? `<details><summary>Show the sub-strands</summary>${bad.map((r) => `<div>${esc(r.id)} ${esc(r.name)}: <span style="color:${NOTES_TXT[r.notes][1]}">${esc(NOTES_TXT[r.notes][0])}</span>${r.suspectLessons.length ? ` · <span style="color:#b3261e">saved lesson ${esc(r.suspectLessons.join(', '))} looks wrong</span>` : ''}</div>`).join('')}</details>` : '') +
    '<div class="sch-doc-note" style="margin-top:4px">Sub-strands without usable notes get a plan built from the curriculum design only.</div>';
};
$('lpAuditOut').addEventListener('click', (e) => {
  const b = e.target.closest('[data-notes]');
  if (b) checkNotes(b.dataset.notes, b.closest('td'), b);
});

initFields();
loadDesigns();
