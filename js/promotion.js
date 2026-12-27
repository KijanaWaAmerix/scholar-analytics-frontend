/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Promote learners (administrator)
   Choose year → review each class → promote → (undo while no marks exist in the new classes)
═══════════════════════════════════════════════════════════ */
const user = requireAuth(['admin']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);
const esc = (s) => escapeHtml(String(s ?? ''));
const busy = (b, on) => { b.classList.toggle('is-busy', on); b.disabled = on; };
const state = { plan: null, learners: {} };      /* learners[classId] = { studentId: 'repeat' | 'left' } overrides */

$('prYear').value = String(new Date().getFullYear() + 1);

const err = (id, m) => { const e = $(id); e.textContent = m || ''; e.hidden = !m; };

const teacherOptions = (cls) => {
  const t = state.plan.teachers.map(x => `<option value="${esc(x._id)}">${esc(x.name)}</option>`).join('');
  const keep = cls.classTeacher ? `Keep ${esc(cls.classTeacher.name)}` : 'Keep (none assigned)';
  return `<option value="keep">${keep}</option><option value="none">No class teacher yet</option>${t}`;
};

const rowHtml = (c) => `
  <div class="pr-class" data-id="${esc(c._id)}">
    <div class="pr-head">
      <div><b>${esc(c.name)}</b> <span class="pr-pill">${c.students} learner${c.students === 1 ? '' : 's'}</span>
        <small>${c.subjects} subject${c.subjects === 1 ? '' : 's'} will be copied</small></div>
      <select class="act sms-input" style="min-height:44px;width:auto">
        <option value="promote" ${c.action === 'promote' ? 'selected' : ''} ${c.grade >= 12 ? 'disabled' : ''}>Promote</option>
        <option value="complete" ${c.action === 'complete' ? 'selected' : ''}>Completed school</option>
        <option value="skip" ${c.action === 'skip' ? 'selected' : ''}>Leave as it is</option>
      </select>
    </div>
    <div class="pr-body">
      <div class="to-name"><label>New class name</label><input class="toName" value="${esc(c.toName || '')}" maxlength="60"/></div>
      <div class="to-teacher"><label>Class teacher</label><select class="teacher">${teacherOptions(c)}</select></div>
      <div class="pr-note to-note">${c.toExists ? `A class called "${esc(c.toName)}" already exists in the new year; learners will join it.` : ''}</div>
      <div style="grid-column:1/-1"><button class="pr-toggle" type="button">Review learners ▾</button></div>
      <div class="pr-learners" hidden></div>
    </div>
  </div>`;

const summarise = () => {
  let p = 0, r = 0, d = 0;
  document.querySelectorAll('.pr-class').forEach(card => {
    const c = state.plan.classes.find(x => x._id === card.dataset.id);
    const act = card.querySelector('.act').value;
    const ov = state.learners[c._id] || {};
    const rep = Object.values(ov).filter(v => v === 'repeat').length;
    const left = Object.values(ov).filter(v => v === 'left').length;
    if (act === 'skip') return;
    r += rep; d += left;
    if (act === 'promote') p += c.students - rep - left; else d += c.students - rep - left;
  });
  $('sumProm').textContent = p; $('sumRep').textContent = r; $('sumDone').textContent = d;
};

const reflect = (card) => {
  const act = card.querySelector('.act').value;
  card.querySelector('.to-name').style.display = act === 'promote' ? '' : 'none';
  card.querySelector('.to-teacher').style.display = act === 'skip' ? 'none' : '';
  card.querySelector('.pr-body').style.opacity = act === 'skip' ? .5 : 1;
  summarise();
};

$('prLoad').addEventListener('click', async () => {
  err('prErr', '');
  const year = $('prYear').value.trim();
  if (!/^20\d\d$/.test(year)) return err('prErr', 'Enter the year as four digits, e.g. 2027.');
  const btn = $('prLoad'); busy(btn, true);
  const r = await API.get(`/promotion/plan?toYear=${year}&lastGrade=${$('prLast').value}`);
  busy(btn, false);
  if (!r?.ok) return err('prErr', r?.data?.message || 'Could not load the classes. Try again.');
  state.plan = r.data; state.learners = {};
  const box = $('prClasses');
  box.innerHTML = r.data.classes.length ? r.data.classes.map(rowHtml).join('') : '<p class="sms-hint">There are no active classes to promote.</p>';
  $('prDone').hidden = !r.data.alreadyDone;
  if (r.data.alreadyDone) $('prDone').textContent = `A promotion to ${year} was already done on ${new Date(r.data.alreadyDone.createdAt).toLocaleDateString('en-KE')} by ${r.data.alreadyDone.userName || 'an administrator'}. Classes already promoted are not shown again.`;
  box.querySelectorAll('.pr-class').forEach(reflect);
  $('prPlan').hidden = false;
  $('prResult').textContent = '';
  $('prPlan').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

$('prClasses').addEventListener('change', async (e) => {
  const card = e.target.closest('.pr-class'); if (!card) return;
  const cid = card.dataset.id;
  if (e.target.matches('.act')) reflect(card);
  if (e.target.matches('.lsel')) {
    const o = (state.learners[cid] = state.learners[cid] || {});
    if (e.target.value === 'promote') delete o[e.target.dataset.sid]; else o[e.target.dataset.sid] = e.target.value;
    summarise();
  }
});
$('prClasses').addEventListener('click', async (e) => {
  const t = e.target.closest('.pr-toggle'); if (!t) return;
  const card = t.closest('.pr-class'), box = card.querySelector('.pr-learners');
  if (!box.hidden) { box.hidden = true; t.textContent = 'Review learners ▾'; return; }
  box.hidden = false; t.textContent = 'Hide learners ▴';
  if (box.dataset.loaded) return;
  box.innerHTML = '<p class="sms-hint">Loading…</p>';
  const r = await API.get('/promotion/students?classId=' + card.dataset.id);
  if (!r?.ok) { box.innerHTML = '<p class="sms-hint">Could not load learners.</p>'; return; }
  const act = card.querySelector('.act').value;
  box.dataset.loaded = '1';
  box.innerHTML = (r.data.students || []).map(s => `<div class="pr-learner"><span>${esc(s.fullName)}</span>
    <select class="lsel" data-sid="${esc(s._id)}"><option value="promote">${act === 'complete' ? 'Completed' : 'Promote'}</option><option value="repeat">Repeat the class</option><option value="left">Left school</option></select></div>`).join('') || '<p class="sms-hint">No active learners.</p>';
});

$('prApply').addEventListener('click', async () => {
  err('prApplyErr', '');
  if (!$('prBackup').checked) return err('prApplyErr', 'Tick the box to confirm a backup was taken.');
  const classes = [...document.querySelectorAll('.pr-class')].map(card => {
    const id = card.dataset.id, action = card.querySelector('.act').value;
    return { fromClassId: id, action, toName: card.querySelector('.toName').value.trim(), classTeacher: card.querySelector('.teacher').value, learners: state.learners[id] || {} };
  }).filter(c => c.action !== 'skip');
  if (!classes.length) return err('prApplyErr', 'Nothing selected to promote.');
  if (!confirm(`Promote ${$('sumProm').textContent} learners and move the rest as chosen? You can undo this until marks are entered in the new classes.`)) return;
  const btn = $('prApply'); busy(btn, true);
  const r = await API.post('/promotion/apply', { toYear: state.plan.toYear, lastGrade: state.plan.lastGrade, classes, backupConfirmed: true });
  busy(btn, false);
  if (!r?.ok) return err('prApplyErr', r?.data?.message || 'Could not promote. Nothing further was changed; check Past promotions below.');
  const c = r.data.counts;
  $('prResult').textContent = `Done: ${c.promoted} promoted, ${c.repeated} repeating, ${c.completed} completed, ${c.left} left. ${r.data.classesCreated} new class(es) created.`;
  $('prPlan').querySelectorAll('button,select,input').forEach(x => { x.disabled = true; });
  loadBatches();
});

const loadBatches = async () => {
  const r = await API.get('/promotion/batches');
  const box = $('prBatches');
  if (!r?.ok) { box.innerHTML = '<p class="sms-hint">Could not load.</p>'; return; }
  const rows = r.data.batches || [];
  if (!rows.length) { box.innerHTML = '<p class="sms-hint">Nothing yet.</p>'; return; }
  box.innerHTML = `<table class="pr-table"><tr><th>When</th><th>Year</th><th>Result</th><th></th></tr>` + rows.map(b => `<tr>
    <td>${new Date(b.createdAt).toLocaleDateString('en-KE')}<br><small>${esc(b.userName || '')}</small></td><td>${esc(b.toYear)}</td>
    <td>${b.counts.promoted} promoted · ${b.counts.repeated} repeat · ${b.counts.completed} completed · ${b.counts.left} left</td>
    <td>${b.status === 'done' ? `<button class="pr-toggle undo" data-id="${esc(b._id)}">Undo</button>` : '<span class="pr-pill u">Undone</span>'}</td></tr>`).join('') + '</table>';
};
$('prBatches').addEventListener('click', async (e) => {
  const b = e.target.closest('.undo'); if (!b) return;
  if (!confirm('Undo this promotion? Learners go back to their old classes and the new classes created by it are removed.')) return;
  busy(b, true);
  const r = await API.post('/promotion/undo/' + b.dataset.id, {});
  busy(b, false);
  if (!r?.ok) { alert(r?.data?.message || 'Could not undo.'); return; }
  alert(`Undone. ${r.data.restored} learners restored.`);
  loadBatches();
});

$('prCompBtn').addEventListener('click', async () => {
  const y = $('prCompYear').value.trim();
  const r = await API.get('/promotion/completed' + (/^20\d\d$/.test(y) ? '?year=' + y : ''));
  const box = $('prComp');
  if (!r?.ok) { box.innerHTML = '<p class="sms-hint">Could not load.</p>'; return; }
  const list = r.data.students || [];
  if (!list.length) { box.innerHTML = '<p class="sms-hint">No completed learners for that year.</p>'; return; }
  const rowsHtml = list.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.fullName)}</td><td>${esc(s.assessmentNo || s.upiNumber || '')}</td><td>${esc(s.gender)}</td><td>${esc(s.lastClass)}</td></tr>`).join('');
  box.innerHTML = `<table class="pr-table"><tr><th>#</th><th>Learner</th><th>Assessment / UPI</th><th>Gender</th><th>Last class</th></tr>${rowsHtml}</table>`;
  const school = (Auth.getSchool() || {}).schoolName || '';
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><title>Learners who completed</title><style>body{font:14px Arial,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#eee}h1{font-size:18px;margin:0 0 4px}</style>
    <h1>${esc(school)}</h1><p>Learners who completed${y ? ' in ' + esc(y) : ''} · ${new Date().toLocaleDateString('en-KE')}</p>
    <table><tr><th>#</th><th>Learner</th><th>Assessment / UPI</th><th>Gender</th><th>Last class</th></tr>${rowsHtml}</table>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
});

loadBatches();


/* ── Delete the learners who completed a year (after downloading) ── */
const purge = { year: '' };
const purgeReady = () => {
  $('prPurgeGo').disabled = !(purge.year && $('prPurgeGot').checked && $('prPurgeBackup').checked &&
    $('prPurgeType').value.trim().toUpperCase() === `DELETE ${purge.year}`);
};
['prPurgeGot', 'prPurgeBackup'].forEach(id => $(id).addEventListener('change', purgeReady));
$('prPurgeType').addEventListener('input', purgeReady);

$('prPurgeCheck').addEventListener('click', async () => {
  const y = $('prPurgeYear').value.trim();
  err('prPurgeErr', '');
  purge.year = '';
  $('prPurgeSteps').hidden = true;
  if (!/^20\d\d$/.test(y)) { $('prPurgeInfo').innerHTML = '<p class="sms-err">Enter the year, like 2026.</p>'; return; }
  const r = await API.get('/promotion/leavers/summary?year=' + y);
  if (!r?.ok) { $('prPurgeInfo').innerHTML = `<p class="sms-err">${esc(r?.data?.message || 'Could not check.')}</p>`; return; }
  const d = r.data;
  if (!d.learners) { $('prPurgeInfo').innerHTML = `<p class="sms-hint">No learners completed in ${esc(y)}.</p>`; return; }
  purge.year = y;
  $('prPurgeInfo').innerHTML = `<p class="sms-hint" style="color:#0a2540"><b>${esc(d.learners)}</b> learners, <b>${esc(d.marks)}</b> marks and <b>${esc(d.reportCards)}</b> saved report cards would be deleted.
    ${d.classes.length ? `Classes removed with their <b>${esc(d.exams)}</b> exams and <b>${esc(d.subjects)}</b> subjects: ${esc(d.classes.join(', '))}.` : 'No class is removed because other learners are still in it.'}</p>`;
  $('prPurgePhrase').textContent = `DELETE ${y}`;
  $('prPurgeGot').checked = false; $('prPurgeBackup').checked = false; $('prPurgeType').value = '';
  $('prPurgeSteps').hidden = false;
  purgeReady();
});

$('prPurgeDl').addEventListener('click', async () => {
  if (!purge.year) return;
  const b = $('prPurgeDl'); busy(b, true); err('prPurgeErr', '');
  try {
    const base = (typeof proxyUsable === 'function' && proxyUsable() && typeof SITE_API !== 'undefined') ? SITE_API : API_BASE_URL;
    const res = await fetch(`${base}/promotion/leavers/export?year=${purge.year}`, { headers: { Authorization: 'Bearer ' + Auth.getToken() } });
    if (!res.ok) throw new Error('Server said ' + res.status);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = `learners-completed-${purge.year}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) { err('prPurgeErr', 'Could not download: ' + e.message); }
  busy(b, false);
});

$('prPurgeGo').addEventListener('click', async () => {
  if (!confirm(`Delete all learners who completed in ${purge.year}, with their marks, report cards and old classes? This cannot be undone.`)) return;
  const btn = $('prPurgeGo'); busy(btn, true); err('prPurgeErr', '');
  const r = await API.post('/promotion/leavers/delete', {
    year: purge.year, downloaded: $('prPurgeGot').checked, backupConfirmed: $('prPurgeBackup').checked, confirmText: $('prPurgeType').value.trim(),
  });
  busy(btn, false);
  if (!r?.ok) return err('prPurgeErr', r?.data?.message || 'Could not delete. Nothing more was changed; check the numbers again.');
  const d = r.data;
  $('prPurgeSteps').hidden = true;
  $('prPurgeInfo').innerHTML = `<p class="sms-hint" style="color:#1f7a45"><b>Deleted:</b> ${esc(d.learners)} learners, ${esc(d.marks)} marks, ${esc(d.reportCards)} report cards, ${esc(d.classes)} classes, ${esc(d.exams)} exams, ${esc(d.subjects)} subjects.</p>`;
  purge.year = '';
  loadBatches();
});
