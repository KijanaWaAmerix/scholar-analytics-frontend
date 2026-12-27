/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Parents: choose a class, type each parent's number
   Admin: any class. Class teacher: own class only (the server checks too).
   Connected to: GET/POST /api/sms/phones
═══════════════════════════════════════════════════════════ */
const user = requireAuth(['admin', 'teacher']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);
const esc = (s) => escapeHtml(String(s ?? ''));
const isAdmin = ['admin', 'superadmin'].includes(user.role);
let students = [];

const busy = (btn, on) => { btn.classList.toggle('is-busy', on); btn.disabled = on; };
const looksValid = (v) => { const d = String(v).replace(/[\s\-().]/g, '').replace(/^\+?254/, '0').replace(/^00254/, '0'); return /^0[17]\d{8}$/.test(d); };

const loadClasses = async () => {
  const r = await API.get(isAdmin ? '/classes' : '/classes/mine');
  const list = r?.ok ? (r.data.classes || []) : [];
  $('pClass').innerHTML = (list.length === 1 ? '' : '<option value="">Choose a class…</option>') +
    list.map(c => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('');
  if (!list.length) $('pSummary').textContent = isAdmin ? 'No classes yet. Create classes first.' : 'You are not a class teacher yet. Ask your administrator to assign you your class.';
  if (list.length === 1) loadPhones();
};

/* typed values survive searching/filtering: keep them in `students` */
const draw = () => {
  const q = $('pFind').value.trim().toLowerCase();
  const onlyMissing = $('pMissing').checked;
  const rows = students.filter(s => (!q || String(s.fullName).toLowerCase().includes(q)) && (!onlyMissing || !looksValid(s.value)));
  $('pList').innerHTML = rows.map(s => `<div class="ph-row"><div class="ph-name">${esc(s.fullName)}<small>${esc(s.parentName || s.admissionNo || '')}</small></div>
    <input type="tel" inputmode="tel" autocomplete="off" maxlength="40" data-id="${esc(s._id)}" value="${esc(s.value)}" placeholder="07xx xxx xxx"
      aria-label="Parent phone for ${esc(s.fullName)}" class="${s.value ? (looksValid(s.value) ? 'ok' : 'bad') : ''}"/></div>`).join('')
    || '<p class="sms-hint">No learners to show.</p>';
  summary();
};
const summary = () => {
  const have = students.filter(s => looksValid(s.value)).length;
  const changed = students.filter(s => s.value.trim() !== s.orig).length;
  $('pSummary').textContent = `${have} of ${students.length} learners have a valid parent number.` + (changed ? ` ${changed} change${changed > 1 ? 's' : ''} not saved yet.` : '');
};

const loadPhones = async () => {
  const id = $('pClass').value;
  $('pSave').hidden = $('pPrint').hidden = $('pSend').hidden = true; $('pMsg').hidden = true; $('pTools').hidden = true;
  if (!id) { students = []; $('pList').innerHTML = ''; $('pSummary').textContent = "Choose a class, then type each learner's parent number, like 0722 123 456."; return; }
  $('pList').innerHTML = '<p class="sms-hint">Loading…</p>';
  const r = await API.get('/sms/phones?classId=' + id);
  if (!r?.ok) { $('pList').innerHTML = ''; $('pSummary').textContent = r?.data?.message || 'Could not load the class. Try again.'; return; }
  students = (r.data.students || []).map(s => ({ ...s, orig: s.parentPhone || '', value: s.parentPhone || '' }));
  $('pTools').hidden = !students.length;
  $('pSave').hidden = $('pPrint').hidden = !students.length;
  $('pSend').hidden = !students.length || !isAdmin;
  draw();
};

$('pClass').addEventListener('change', () => { $('pFind').value = ''; $('pMissing').checked = false; loadPhones(); });
$('pFind').addEventListener('input', draw);
$('pMissing').addEventListener('change', draw);
$('pList').addEventListener('input', (e) => {
  const i = e.target; if (!i.matches('input')) return;
  const s = students.find(x => x._id === i.dataset.id); if (s) s.value = i.value;
  i.className = i.value.trim() === '' ? '' : (looksValid(i.value) ? 'ok' : 'bad');
  summary();
});

$('pSave').addEventListener('click', async () => {
  const changed = students.filter(s => s.value.trim() !== s.orig);
  const msg = $('pMsg');
  if (!changed.length) { msg.hidden = false; msg.style.color = '#64748b'; msg.textContent = 'Nothing changed.'; return; }
  const btn = $('pSave'); busy(btn, true);
  const r = await API.post('/sms/phones', { classId: $('pClass').value, phones: changed.map(s => ({ studentId: s._id, phone: s.value.trim() })) });
  busy(btn, false);
  msg.hidden = false;
  if (!r?.ok) { msg.style.color = '#b3261e'; msg.textContent = r?.data?.message || 'Could not save. Try again.'; return; }
  const bad = r.data.errors || [];
  msg.style.color = bad.length ? '#b3261e' : '#1f7a45';
  msg.textContent = `${r.data.saved} saved.` + (bad.length ? ` ${bad.length} not saved: check the red boxes.` : '');
  const keep = new Map(students.map(s => [s._id, s.value]));
  await loadPhones();
  /* numbers the server refused stay on screen, in red, so they can be fixed */
  const refused = new Set(bad.map(b => String(b.studentId)));
  students.forEach(s => { if (refused.has(String(s._id))) s.value = keep.get(s._id); });
  draw();
  document.querySelectorAll('#pList input').forEach(i => { if (refused.has(i.dataset.id)) i.className = 'bad'; });
  $('pMsg').hidden = false; $('pMsg').style.color = bad.length ? '#b3261e' : '#1f7a45';
  $('pMsg').textContent = `${r.data.saved} saved.` + (bad.length ? ` ${bad.length} not saved: check the red boxes.` : '');
});

$('pPrint').addEventListener('click', () => {
  const cls = $('pClass').selectedOptions[0]?.textContent || '';
  const rows = students.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.fullName)}</td><td>${esc(s.value)}</td></tr>`).join('');
  const school = (Auth.getSchool() || {}).schoolName || '';
  const w = window.open('', '_blank');
  if (!w) { alert('Allow pop-ups to print.'); return; }
  w.document.write(`<!doctype html><title>Parents' phone numbers - ${esc(cls)}</title>
    <style>body{font:14px Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0}p{margin:4px 0 14px;color:#555}
    table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#eee}
    .c{margin-top:14px;font-size:11px;color:#777}</style>
    <h1>${esc(school)}</h1><p>Parents' phone numbers: <b>${esc(cls)}</b> · ${new Date().toLocaleDateString('en-KE')}</p>
    <table><tr><th>#</th><th>Learner</th><th>Parent phone</th></tr>${rows}</table>
    <div class="c">Confidential: parents' contact details. Keep safe and do not share.</div>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
});

loadClasses();
