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
  if (r?.ok) $('smsClass').innerHTML = '<option value="">Whole school</option>' +
    (r.data.classes || []).map(c => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('');
};

const kindChanged = () => {
  const custom = $('smsKind').value === 'custom';
  $('smsExamBox').hidden = custom;
  $('smsCustomBox').hidden = !custom;
  $('smsPosBox').hidden = $('smsKind').value !== 'results';
  $('smsPreviewCard').hidden = true;
  showErr('');
};
$('smsKind').addEventListener('change', kindChanged);
['smsExam', 'smsClass', 'smsPos', 'smsText'].forEach(id => $(id).addEventListener('input', () => { $('smsPreviewCard').hidden = true; }));
$('smsText').addEventListener('input', () => { $('smsCount').textContent = $('smsText').value.length; });

const payload = () => {
  const kind = $('smsKind').value;
  if (kind === 'custom') return { kind, message: $('smsText').value, classId: $('smsClass').value || undefined };
  const g = state.groups[$('smsExam').value];
  return { kind, examIds: g ? g.ids : [], showPosition: $('smsPos').checked };
};

$('smsPreviewBtn').addEventListener('click', async () => {
  showErr('');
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
