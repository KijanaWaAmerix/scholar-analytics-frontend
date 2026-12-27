/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Report settings (admin)
   Level (Primary / Junior School) -> class -> principal, class teacher,
   teachers of the class, subject teachers.
   Connected to: GET /classes, /users, /subjects?class=, /settings, /settings/class-teachers
                 PUT /classes/:id/staff, /settings/class-teachers/:id, /settings/school
═══════════════════════════════════════════════════════════ */
const user = requireAuth(['admin']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);
const esc = (s) => escapeHtml(String(s ?? ''));
const LEVELS = { primary: [1, 6], junior: [7, 9] };
const OTHER = '__other__';

let classes = [], teachers = [], names = {}, level = '', cur = null, subjects = [], principalSaved = '';

const busy = (btn, on) => { btn.classList.toggle('is-busy', on); btn.disabled = on; };
const say = (text, ok) => { const m = $('rsMsg'); m.hidden = !text; m.textContent = text || ''; m.style.color = ok ? '#1f7a45' : ''; };
const norm = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ');

const load = async () => {
  const [c, u, s, n] = await Promise.all([API.get('/classes'), API.get('/users'), API.get('/settings'), API.get('/settings/class-teachers')]);
  classes = c?.ok ? (c.data.classes || []) : [];
  teachers = u?.ok ? (u.data.users || []).filter(x => x.role === 'teacher') : [];
  names = {};
  (n?.ok ? n.data.classes || [] : []).forEach(x => { names[x._id] = x; });
  principalSaved = s?.ok ? (s.data.school?.principal?.name || '') : '';
  if (!c?.ok) say('Could not load the classes. Please reload.');
};

const showClasses = () => {
  const [a, b] = LEVELS[level];
  const list = classes.filter(c => c.grade >= a && c.grade <= b);
  $('rsClass').innerHTML = '<option value="">Choose a class…</option>' + list.map(c => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('');
  $('rsClassBox').hidden = false;
  $('rsForm').hidden = true;
  if (!list.length) say(`There are no classes in grades ${a} to ${b} yet.`); else say('');
};

const ticked = () => [...document.querySelectorAll('#rsTeachers input:checked')].map(i => i.value);
const teacherName = (id) => teachers.find(t => String(t._id) === String(id))?.fullName || '';

const drawCT = (selected, typed) => {
  const ids = ticked();
  const opts = teachers.slice().sort((x, y) => (ids.includes(String(y._id)) - ids.includes(String(x._id))) || x.fullName.localeCompare(y.fullName));
  $('rsCT').innerHTML = '<option value="">— not set —</option>' +
    opts.map(t => `<option value="${esc(t._id)}"${String(t._id) === String(selected) ? ' selected' : ''}>${esc(t.fullName)}</option>`).join('') +
    `<option value="${OTHER}"${selected === OTHER ? ' selected' : ''}>Someone not on the system (type the name)</option>`;
  $('rsCTName').hidden = $('rsCT').value !== OTHER;
  if (typed !== undefined) $('rsCTName').value = typed;
};

const classTeacherNames = () => {
  const ct = $('rsCT').value;
  const out = ticked().map(teacherName);
  const ctn = ct === OTHER ? $('rsCTName').value.trim() : teacherName(ct);
  if (ctn && !out.includes(ctn)) out.unshift(ctn);
  return [...new Set(out.filter(Boolean))];
};

/* one row per subject: pick from the teachers of this class, or type another name */
const drawSubjects = (saved) => {
  const pool = classTeacherNames();
  const current = saved || Object.fromEntries([...document.querySelectorAll('.rs-subj')].map(r => [r.dataset.key, subjValue(r)]));
  $('rsSubjects').innerHTML = subjects.map(sub => {
    const key = norm(sub.name);
    const val = current[key] || '';
    const inPool = !val || pool.includes(val);
    return `<div class="rs-subj" data-key="${esc(key)}"><b>${esc(sub.name)}</b><div>
      <select class="sms-input" aria-label="Teacher of ${esc(sub.name)}">
        <option value="">— not set —</option>
        ${pool.map(p => `<option value="${esc(p)}"${p === val ? ' selected' : ''}>${esc(p)}</option>`).join('')}
        <option value="${OTHER}"${inPool ? '' : ' selected'}>Another name (type it)</option>
      </select>
      <input class="sms-input" type="text" maxlength="80" autocomplete="off" placeholder="Teacher's name" value="${inPool ? '' : esc(val)}"${inPool ? ' hidden' : ''}/>
    </div></div>`;
  }).join('') || '<p class="sms-hint">This class has no subjects yet. Add them under Subjects first.</p>';
};
const subjValue = (row) => {
  const sel = row.querySelector('select').value;
  return sel === OTHER ? row.querySelector('input').value.trim() : sel;
};

const openClass = async (id) => {
  cur = classes.find(c => String(c._id) === String(id));
  if (!cur) { $('rsForm').hidden = true; return; }
  say('');
  $('rsTitle').innerHTML = `<i class="fas fa-sliders"></i> ${esc(cur.name)}`;
  $('rsPrincipal').value = principalSaved;
  const r = await API.get('/subjects?class=' + encodeURIComponent(cur._id));
  subjects = r?.ok ? (r.data.subjects || []) : [];
  const seen = new Set();
  subjects = subjects.filter(s => { const k = norm(s.name); if (seen.has(k)) return false; seen.add(k); return true; });

  const mine = new Set((cur.teachers || []).map(String));
  if (cur.classTeacher?._id) mine.add(String(cur.classTeacher._id));
  $('rsTeachers').innerHTML = teachers.length ? teachers.map(t =>
    `<label class="${mine.has(String(t._id)) ? 'on' : ''}"><input type="checkbox" value="${esc(t._id)}"${mine.has(String(t._id)) ? ' checked' : ''}/> ${esc(t.fullName)}</label>`).join('')
    : '<p class="sms-hint">No teachers yet. Create them under Manage Users.</p>';

  const saved = names[cur._id] || {};
  const linked = cur.classTeacher?._id ? String(cur.classTeacher._id) : '';
  const typed = saved.classTeacherName || '';
  drawCT(linked || (typed && typed !== teacherName(linked) ? OTHER : ''), linked ? '' : typed);
  drawSubjects(saved.subjectTeachers || {});
  const lower = cur.grade <= 3;       /* Grades 1-3: one class teacher teaches everything */
  $('rsSubjBox').hidden = lower;
  $('rsLowerNote').hidden = !lower;
  $('rsForm').hidden = false;
};

const save = async () => {
  if (!cur) return;
  say('');
  const btn = $('rsSave');
  busy(btn, true);
  try {
    const ct = $('rsCT').value;
    const typed = $('rsCTName').value.trim();
    if (ct === OTHER && !typed) { say('Type the class teacher\'s name, or choose one from the list.'); return; }

    /* 1. who is the class teacher and who teaches the class (real accounts) */
    const staff = await API.put(`/classes/${cur._id}/staff`, {
      classTeacher: ct && ct !== OTHER ? ct : null,
      teachers: ticked(),
    });
    if (!staff?.ok) { say(staff?.data?.message || 'Could not save the teachers of this class.'); return; }

    /* 2. the names printed on the report card */
    const subj = {};
    if (cur.grade > 3) document.querySelectorAll('.rs-subj').forEach(r => { const v = subjValue(r); if (v) subj[r.dataset.key] = v; });
    const ctName = ct === OTHER ? typed : teacherName(ct);
    const nm = await API.put(`/settings/class-teachers/${cur._id}`, cur.grade > 3 ? { classTeacherName: ctName, subjectTeachers: subj } : { classTeacherName: ctName });
    if (!nm?.ok) { say(nm?.data?.message || 'Could not save the names for the report card.'); return; }

    /* 3. the principal (one name for the whole school) */
    const p = $('rsPrincipal').value.trim();
    if (p && p !== principalSaved) {
      const sc = await API.put('/settings/school', { principalName: p });
      if (!sc?.ok) { say(sc?.data?.message || 'Could not save the principal.'); return; }
      principalSaved = p;
    }

    /* keep this page's copy current */
    cur.teachers = ticked();
    cur.classTeacher = ct && ct !== OTHER ? { _id: ct, fullName: teacherName(ct) } : null;
    names[cur._id] = { ...(names[cur._id] || {}), classTeacherName: ctName, subjectTeachers: subj };
    say('Saved. The report cards will use these names.', true);
  } finally {
    busy(btn, false);
  }
};

document.querySelectorAll('.rs-level').forEach(b => b.addEventListener('click', () => {
  level = b.dataset.level;
  document.querySelectorAll('.rs-level').forEach(x => x.classList.toggle('on', x === b));
  showClasses();
}));
$('rsClass').addEventListener('change', (e) => { if (e.target.value) openClass(e.target.value); else $('rsForm').hidden = true; });
$('rsCT').addEventListener('change', () => { $('rsCTName').hidden = $('rsCT').value !== OTHER; drawSubjects(); });
$('rsCTName').addEventListener('input', () => drawSubjects());
$('rsTeachers').addEventListener('change', (e) => {
  e.target.closest('label')?.classList.toggle('on', e.target.checked);
  const sel = $('rsCT').value, typed = $('rsCTName').value;
  drawCT(sel, typed);
  drawSubjects();
});
$('rsSubjects').addEventListener('change', (e) => {
  const row = e.target.closest('.rs-subj');
  if (row && e.target.tagName === 'SELECT') row.querySelector('input').hidden = e.target.value !== OTHER;
});
$('rsSave').addEventListener('click', save);

load();
