/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Parent SMS page
   Preview → confirm → send (background on the server) → progress + log
═══════════════════════════════════════════════════════════ */
const user = requireAuth(['admin', 'teacher']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);
const esc = (s) => escapeHtml(String(s ?? ''));
const state = { blocked: false, exams: [], groups: {}, admin: ['admin', 'superadmin'].includes(user.role), mine: [] };

const busy = (btn, on) => { btn.classList.toggle('is-busy', on); btn.disabled = on; };
const showErr = (m) => { const e = $('smsErr'); e.textContent = m || ''; e.hidden = !m; };

/* Exams belong to one class each. The same exam of every class is one choice here. */
const loadExams = async () => {
  const r = await API.get('/exams');
  const sel = $('smsExam');
  if (!r?.ok) { sel.innerHTML = '<option value="">Could not load exams</option>'; return; }
  const groups = {};
  (r.data.exams || []).forEach(e => {
    const k = `${e.academicYear}|${e.term}|${e.name}`;
    (groups[k] = groups[k] || { label: `${e.name} · Term ${e.term} ${e.academicYear}`, ids: [], at: e.createdAt || '' }).ids.push(e._id);
  });
  state.groups = groups;
  const keys = Object.keys(groups).sort((a, b) => String(groups[b].at).localeCompare(String(groups[a].at)));
  sel.innerHTML = keys.length ? keys.map(k => `<option value="${esc(k)}">${esc(groups[k].label)}</option>`).join('')
                              : '<option value="">No exams yet</option>';
};

const loadClasses = async () => {
  const r = await API.get(state.admin ? '/classes' : '/classes/mine');
  const list = r?.ok ? (r.data.classes || []) : [];
  state.mine = list;
  const opts = list.map(c => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('');
  $('smsClass').innerHTML = '<option value="">Choose a class…</option>' + opts;
  $('smsSendClass').innerHTML = '<option value="">Choose a class…</option>' + opts;
  if (!state.admin && !list.length) {
    $('phSummary').textContent = 'Only the class teacher of a class (or an administrator) can manage parents\' phone numbers. Ask the administrator to make you class teacher.';
    $('smsClass').disabled = true;
  } else if (!state.admin && list.length === 1) { $('smsClass').value = list[0]._id; loadPhones(); }
};

/* ── 1. Parents' phone numbers ───────────────────────────── */
const looksValid = (v) => { const d = String(v).replace(/[\s\-().]/g, '').replace(/^\+?254/, '0').replace(/^00254/, '0'); return /^0[17]\d{8}$/.test(d); };
const phSummary = () => {
  const inputs = [...document.querySelectorAll('#phList input')];
  if (!inputs.length) return;
  const have = inputs.filter(i => looksValid(i.value)).length;
  $('phSummary').textContent = `${have} of ${inputs.length} learners have a valid parent number.` + (have < inputs.length ? ' Fill in the rest, then save.' : ' Ready to send.');
};
const loadPhones = async () => {
  const id = $('smsClass').value;
  const box = $('phList');
  $('phSaveBtn').hidden = true; $('phMsg').hidden = true;
  if (!id) { box.innerHTML = ''; $('phPrintBtn').hidden = true; $('phSummary').textContent = 'Choose a class to see its learners and type each parent\'s number.'; return; }
  box.innerHTML = '<p class="sms-hint">Loading…</p>';
  const r = await API.get('/sms/phones?classId=' + id);
  if (!r?.ok) { box.innerHTML = ''; $('phSummary').textContent = r?.data?.message || 'Could not load the class. Try again.'; return; }
  const list = r.data.students || [];
  box.innerHTML = list.map(s => `<div class="ph-row"><div class="ph-name">${esc(s.fullName)}<small>${esc(s.parentName || s.admissionNo || '')}</small></div>
    <input type="tel" inputmode="tel" autocomplete="off" maxlength="40" data-id="${esc(s._id)}" data-orig="${esc(s.parentPhone)}" value="${esc(s.parentPhone)}" placeholder="07xx xxx xxx"
      aria-label="Parent phone for ${esc(s.fullName)}" class="${s.parentPhone ? (looksValid(s.parentPhone) ? 'ok' : 'bad') : ''}"/></div>`).join('') || '<p class="sms-hint">No learners in this class.</p>';
  $('phSaveBtn').hidden = !list.length;
  $('phPrintBtn').hidden = !list.length;
  phSummary();
};
$('phList').addEventListener('input', (e) => {
  const i = e.target; if (!i.matches('input')) return;
  i.className = i.value.trim() === '' ? '' : (looksValid(i.value) ? 'ok' : 'bad');
  phSummary();
});
$('phSaveBtn').addEventListener('click', async () => {
  const changed = [...document.querySelectorAll('#phList input')].filter(i => i.value.trim() !== i.dataset.orig);
  const msg = $('phMsg');
  if (!changed.length) { msg.hidden = false; msg.style.color = '#64748b'; msg.textContent = 'Nothing changed.'; return; }
  const btn = $('phSaveBtn'); busy(btn, true);
  const r = await API.post('/sms/phones', { classId: $('smsClass').value, phones: changed.map(i => ({ studentId: i.dataset.id, phone: i.value.trim() })) });
  busy(btn, false);
  msg.hidden = false;
  if (!r?.ok) { msg.style.color = '#b3261e'; msg.textContent = r?.data?.message || 'Could not save. Try again.'; return; }
  const bad = r.data.errors || [];
  msg.style.color = bad.length ? '#b3261e' : '#1f7a45';
  msg.textContent = `${r.data.saved} saved.` + (bad.length ? ` ${bad.length} not saved: check the red boxes.` : '');
  await loadPhones();
  if (bad.length) { const ids = new Set(bad.map(b => String(b.studentId))); document.querySelectorAll('#phList input').forEach(i => { if (ids.has(i.dataset.id)) i.className = 'bad'; }); }
  $('smsPreviewCard').hidden = true;
});
$('smsClass').addEventListener('change', () => { loadPhones(); $('smsPreviewCard').hidden = true; });

const fillEarlier = () => {
  const cur = $('smsExam').value;
  $('smsExam1').innerHTML = Object.keys(state.groups).filter(k => k !== cur)
    .map(k => `<option value="${esc(k)}">${esc(state.groups[k].label)}</option>`).join('') || '<option value="">No other exam</option>';
};
$('smsExam').addEventListener('change', fillEarlier);
$('smsTwo').addEventListener('change', () => { $('smsExam1Box').hidden = !$('smsTwo').checked; fillEarlier(); $('smsPreviewCard').hidden = true; });
$('smsExam1').addEventListener('change', () => { $('smsPreviewCard').hidden = true; });

const kindChanged = () => {
  const custom = $('smsKind').value === 'custom';
  $('smsExamBox').hidden = custom;
  $('smsCustomBox').hidden = !custom;
  $('smsPosBox').hidden = !['results', 'results_full'].includes($('smsKind').value);
  $('smsTwoBox').hidden = $('smsKind').value !== 'results';
  if ($('smsKind').value !== 'results') { $('smsTwo').checked = false; $('smsExam1Box').hidden = true; }
  $('smsPreviewCard').hidden = true;
  showErr('');
};
$('smsKind').addEventListener('change', kindChanged);
['smsExam', 'smsPos', 'smsText'].forEach(id => $(id).addEventListener('input', () => { $('smsPreviewCard').hidden = true; }));
$('smsText').addEventListener('input', () => { $('smsCount').textContent = $('smsText').value.length; });

/* Grade 1 … Grade 9 (a school may also have 10-12) */
const gradeBox = $('smsGradesBox');
gradeBox.innerHTML = '<label id="gAll"><input type="checkbox" id="gAllCb"/> All grades</label>' +
  Array.from({ length: 9 }, (_, i) => `<label><input type="checkbox" class="gcb" value="${i + 1}"/> Grade ${i + 1}</label>`).join('');
const chosenGrades = () => [...document.querySelectorAll('.gcb:checked')].map(i => Number(i.value));
gradeBox.addEventListener('change', (e) => {
  if (e.target.id === 'gAllCb') document.querySelectorAll('.gcb').forEach(i => { i.checked = e.target.checked; });
  else $('gAllCb').checked = document.querySelectorAll('.gcb:checked').length === 9;
  gradeBox.querySelectorAll('label').forEach(l => l.classList.toggle('on', !!l.querySelector('input').checked));
  $('smsPreviewCard').hidden = true;
});
const toChanged = () => {
  const to = $('smsTo').value;
  gradeBox.hidden = to !== 'grades';
  $('smsSendClassBox').hidden = to !== 'class';
  $('smsPreviewCard').hidden = true;
};
$('smsTo').addEventListener('change', toChanged);
$('smsSendClass').addEventListener('change', () => { $('smsPreviewCard').hidden = true; });
toChanged();

/* who gets it: { classId } | { grades } | nothing (whole school) */
const audience = () => {
  const to = $('smsTo').value;
  if (to === 'class') return { classId: $('smsSendClass').value || undefined };
  if (to === 'grades') return { grades: chosenGrades() };
  return {};
};

const payload = () => {
  const kind = $('smsKind').value;
  const aud = audience();
  const classId = aud.classId;
  if (kind === 'custom') return { kind, message: $('smsText').value, ...aud };
  const g = state.groups[$('smsExam').value];
  const groups = [];
  if (kind === 'results' && $('smsTwo').checked) { const e = state.groups[$('smsExam1').value]; if (e) groups.push(e.ids); }   /* earlier exam first */
  groups.push(g ? g.ids : []);
  return { kind, examGroups: groups, ...aud, showPosition: $('smsPos').checked };
};

$('smsPreviewBtn').addEventListener('click', async () => {
  showErr('');
  const to = $('smsTo').value;
  if (to === 'class' && !$('smsSendClass').value) { showErr('Choose the class.'); return; }
  if (to === 'grades' && !chosenGrades().length) { showErr('Tick at least one grade.'); return; }
  const btn = $('smsPreviewBtn'); busy(btn, true);
  const r = await API.post('/sms/preview', payload());
  busy(btn, false);
  if (!r?.ok) { showErr(r?.data?.message || 'Could not prepare the preview. Try again.'); return; }
  const d = r.data;
  $('pvRecipients').textContent = d.recipients;
  $('pvCost').textContent = d.estimatedCostKES.toFixed(2);
  $('pvSegs').textContent = d.segments;
  $('pvByGrade').textContent = (d.byGrade || []).length > 1 ? 'By grade: ' + d.byGrade.map(g => `Grade ${g.grade}: ${g.count}`).join(' · ') : '';
  $('pvSample').textContent = d.sample || '(no message)';
  $('pvLen').textContent = d.sample ? `${d.sampleLength} characters${d.segments > d.recipients ? ' · some messages use more than one SMS' : ''}` : '';
  const warn = [];
  if (d.alreadySent) warn.push(`This was already sent on ${new Date(d.alreadySent.at).toLocaleString('en-KE')} (${d.alreadySent.sent} messages). Sending again will charge again.`);
  if (d.noResultCount) warn.push(`${d.noResultCount} learner(s) have no marks for this exam and are skipped.`);
  if (d.passedCount) warn.push(`${d.passedCount} learner(s) are at or above the pass mark and are skipped.`);
  if (d.dailyLeft < d.recipients) warn.push(`Your daily limit allows only ${d.dailyLeft} more message(s) today.`);
  $('pvWarn').hidden = !warn.length; $('pvWarn').innerHTML = warn.map(esc).join('<br>');
  $('pvNoPhone').hidden = !d.noPhoneCount;
  $('pvNoPhoneTitle').textContent = `${d.noPhoneCount} learner(s) have no valid parent phone number`;
  $('pvNoPhoneList').innerHTML = (d.noPhone || []).map(x => `<li>${esc(x.name)}${x.raw ? ' — "' + esc(x.raw) + '"' : ''}</li>`).join('');
  $('smsSendBtn').disabled = !d.recipients || state.blocked;
  $('smsSendBtn').dataset.force = d.alreadySent ? '1' : '';
  $('smsProgress').hidden = true;
  $('smsPreviewCard').hidden = false;
  $('smsPreviewCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

const poll = async (id, total) => {
  $('smsProgress').hidden = false;
  for (let i = 0; i < 600; i++) {
    const r = await API.get('/sms/logs/' + id);
    const l = r?.data?.log;
    if (l) {
      const done = l.sent + l.failed;
      $('smsBarFill').style.width = Math.round(done / Math.max(total, 1) * 100) + '%';
      $('smsProgressText').textContent = `${l.sent} sent${l.failed ? `, ${l.failed} failed` : ''} of ${total}`;
      if (l.status !== 'sending') {
        $('smsProgressText').textContent += l.status === 'stopped' ? ` — ${l.stopReason}` : ' — finished.';
        loadLogs(); return l;
      }
    }
    await new Promise(r2 => setTimeout(r2, 2000));
  }
};

$('smsSendBtn').addEventListener('click', async () => {
  const n = $('pvRecipients').textContent, cost = $('pvCost').textContent;
  if (!confirm(`Send this message to ${n} parents? It will cost about KES ${cost} and cannot be undone.`)) return;
  const btn = $('smsSendBtn'); busy(btn, true); showErr('');
  const r = await API.post('/sms/send', { ...payload(), confirm: true, force: !!btn.dataset.force });
  if (!r?.ok) { busy(btn, false); showErr(r?.data?.message || 'Could not send. Try again.'); return; }
  await poll(r.data.logId, r.data.total);
  busy(btn, false); btn.disabled = true;
});

const loadLogs = async () => {
  const r = await API.get('/sms/logs');
  const box = $('smsLogs');
  if (!r?.ok) { box.innerHTML = '<p class="sms-hint">Could not load the list.</p>'; return; }
  const rows = r.data.logs || [];
  if (!rows.length) { box.innerHTML = '<p class="sms-hint">Nothing sent yet.</p>'; return; }
  const kind = { results: 'Results', report_ready: 'Report ready', at_risk: 'Below pass mark', custom: 'Notice' };
  box.innerHTML = rows.map(l => `<div class="sms-log">
    <b>${esc(kind[l.kind] || l.kind)}</b> · ${esc(l.label || '')}
    <span class="sms-pill ${esc(l.status)}">${l.status === 'sending' ? 'Sending' : l.status === 'stopped' ? 'Stopped' : 'Sent'}</span><br>
    ${l.sent} of ${l.total} delivered${l.failed ? `, ${l.failed} failed` : ''} · ${new Date(l.createdAt).toLocaleString('en-KE')} · ${esc(l.userName || '')}
    ${l.stopReason ? `<br><small>${esc(l.stopReason)}</small>` : ''}</div>`).join('');
};

$('phPrintBtn').addEventListener('click', () => {
  const cls = $('smsClass').selectedOptions[0]?.textContent || '';
  const rows = [...document.querySelectorAll('#phList .ph-row')].map((r, i) =>
    `<tr><td>${i + 1}</td><td>${esc(r.querySelector('.ph-name').childNodes[0].textContent)}</td><td>${esc(r.querySelector('input').value)}</td></tr>`).join('');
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

kindChanged();
/* Ping Africa sends nothing until the school has an approved Sender ID: say so and keep Send switched off */
const loadStatus = async () => {
  if (!state.admin) return;
  const r = await API.get('/sms/status');
  if (r?.ok && r.data.ready === false) {
    state.blocked = true;
    $('smsBlocked').hidden = false;
    $('smsBlocked').textContent = r.data.reason || 'Sending is paused for now.';
    $('smsSendBtn').disabled = true;
    $('smsSendBtn').title = 'Sending is paused until the Sender ID is approved.';
  }
};
loadStatus(); loadExams(); loadClasses();
if (state.admin) loadLogs();
else {                                  /* a class teacher manages phone numbers only; sending is the administrator's */
  $('smsStep2').hidden = true; $('smsPreviewCard').hidden = true; $('smsLogsCard').hidden = true;
  $('phTitle').textContent = "Parents' phone numbers";
  document.title = "Scholar Analytics — Parents' phone numbers";
  const h = document.querySelector('.topbar-title h1'); if (h) h.textContent = 'Parent phone numbers';
}
