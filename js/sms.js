/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Parent SMS page
   Preview → confirm → send (background on the server) → progress + log
═══════════════════════════════════════════════════════════ */
const user = requireAuth(['admin']);
if (!user) throw new Error('Not authenticated');
initSidebar(user);

const $ = (id) => document.getElementById(id);
const esc = (s) => escapeHtml(String(s ?? ''));
const state = { exams: [], groups: {} };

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
  const r = await API.get('/classes');
  if (r?.ok) $('smsClass').innerHTML = '<option value="">Choose a class…</option><option value="__all">All classes (whole school)</option>' +
    (r.data.classes || []).map(c => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('');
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
  if (!id || id === '__all') { box.innerHTML = ''; $('phSummary').textContent = id ? 'Numbers are edited one class at a time. Choose a single class to edit them.' : 'Choose a class to see its learners and type each parent\'s number.'; return; }
  box.innerHTML = '<p class="sms-hint">Loading…</p>';
  const r = await API.get('/sms/phones?classId=' + id);
  if (!r?.ok) { box.innerHTML = ''; $('phSummary').textContent = r?.data?.message || 'Could not load the class. Try again.'; return; }
  const list = r.data.students || [];
  box.innerHTML = list.map(s => `<div class="ph-row"><div class="ph-name">${esc(s.fullName)}<small>${esc(s.parentName || s.admissionNo || '')}</small></div>
    <input type="tel" inputmode="tel" autocomplete="off" maxlength="40" data-id="${esc(s._id)}" data-orig="${esc(s.parentPhone)}" value="${esc(s.parentPhone)}" placeholder="07xx xxx xxx"
      aria-label="Parent phone for ${esc(s.fullName)}" class="${s.parentPhone ? (looksValid(s.parentPhone) ? 'ok' : 'bad') : ''}"/></div>`).join('') || '<p class="sms-hint">No learners in this class.</p>';
  $('phSaveBtn').hidden = !list.length;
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
  $('smsPosBox').hidden = $('smsKind').value !== 'results';
  $('smsTwoBox').hidden = $('smsKind').value !== 'results';
  if ($('smsKind').value !== 'results') { $('smsTwo').checked = false; $('smsExam1Box').hidden = true; }
  $('smsPreviewCard').hidden = true;
  showErr('');
};
$('smsKind').addEventListener('change', kindChanged);
['smsExam', 'smsPos', 'smsText'].forEach(id => $(id).addEventListener('input', () => { $('smsPreviewCard').hidden = true; }));
$('smsText').addEventListener('input', () => { $('smsCount').textContent = $('smsText').value.length; });

const payload = () => {
  const kind = $('smsKind').value;
  const cls = $('smsClass').value;
  const classId = cls && cls !== '__all' ? cls : undefined;
  if (kind === 'custom') return { kind, message: $('smsText').value, classId };
  const g = state.groups[$('smsExam').value];
  const groups = [];
  if (kind === 'results' && $('smsTwo').checked) { const e = state.groups[$('smsExam1').value]; if (e) groups.push(e.ids); }   /* earlier exam first */
  groups.push(g ? g.ids : []);
  return { kind, examGroups: groups, classId, showPosition: $('smsPos').checked };
};

$('smsPreviewBtn').addEventListener('click', async () => {
  showErr('');
  if (!$('smsClass').value) { showErr('Choose a class in step 1 (or "All classes") first.'); return; }
  const btn = $('smsPreviewBtn'); busy(btn, true);
  const r = await API.post('/sms/preview', payload());
  busy(btn, false);
  if (!r?.ok) { showErr(r?.data?.message || 'Could not prepare the preview. Try again.'); return; }
  const d = r.data;
  $('pvRecipients').textContent = d.recipients;
  $('pvCost').textContent = d.estimatedCostKES.toFixed(2);
  $('pvSegs').textContent = d.segments;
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
  $('smsSendBtn').disabled = !d.recipients;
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

kindChanged();
loadExams(); loadClasses(); loadLogs();
