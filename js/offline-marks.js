/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Offline marks entry
   File: js/offline-marks.js

   What it does (Marks Entry page only):
   1. OfflineMarks.get(url)  – like API.get, but a good answer is kept on the phone and
      used when the network is down (class list, exams, subjects, mark sheets).
   2. OfflineMarks.enqueue() – marks typed while offline are kept in IndexedDB.
   3. OfflineMarks.flush()   – sends them to POST /marks/bulk when the connection is back.
      Safe to retry: the server ignores a mark it already has, and reports a mark that
      somebody else changed meanwhile instead of overwriting it.
   4. A small chip ("3 marks waiting") with a panel to send now / settle conflicts.

   Nothing here changes how online saving works.
═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const DB_NAME = 'sa-offline', DB_VER = 1;
  const RETRY_STATUS = (s) => s === 0 || s === 502 || s === 503 || s === 504;
  let dbp = null;

  const user = () => { try { return JSON.parse(localStorage.getItem('sa_user') || 'null'); } catch (e) { return null; } };
  const uid  = () => String(user()?._id || user()?.id || user()?.email || '');
  const escH = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) :
    String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])));

  /* ── IndexedDB (promise wrapper) ───────────────────────── */
  const open = () => dbp || (dbp = new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('no indexedDB'));
    const rq = indexedDB.open(DB_NAME, DB_VER);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      if (!db.objectStoreNames.contains('cache'))  db.createObjectStore('cache',  { keyPath: 'key' });
      if (!db.objectStoreNames.contains('queue'))  db.createObjectStore('queue',  { keyPath: 'key' });
    };
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  }));
  const tx = async (store, mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode), s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then(r => { out = r; }, reject);
      t.oncomplete = () => resolve(out);
      t.onerror = t.onabort = () => reject(t.error);
    });
  };
  const rq2p = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  const safe = async (fn, fallback) => { try { return await fn(); } catch (e) { console.warn('Offline store:', e.message); return fallback; } };

  /* ── 1. Cached GET ─────────────────────────────────────── */
  const get = async (url) => {
    const r = await API.get(url);
    const me = uid();
    if (r?.ok && r.data && me) {
      safe(() => tx('cache', 'readwrite', s => rq2p(s.put({ key: me + '|' + url, at: Date.now(), data: r.data })))).catch(() => {});
      return r;
    }
    if (r && RETRY_STATUS(r.status) && me) {
      const hit = await safe(() => tx('cache', 'readonly', s => rq2p(s.get(me + '|' + url))), null);
      if (hit?.data) return { ok: true, status: 200, data: hit.data, fromCache: true, cachedAt: hit.at };
    }
    return r;
  };

  /* ── 2. Queue ──────────────────────────────────────────── */
  const qkey = (m) => [uid(), m.examId, m.subjectId, m.studentId].join('|');

  /* m: { examId, subjectId, classId, studentId, score|null, absent, label } */
  const enqueue = async (items) => {
    const me = uid(), now = Date.now();
    if (!me || !items.length) return 0;
    await safe(() => tx('queue', 'readwrite', s => Promise.all(items.map(m =>
      rq2p(s.put({ key: qkey(m), userId: me, status: 'pending', editedAt: now, ...m }))))));
    refresh();
    return items.length;
  };

  const all = async () => {
    const me = uid();
    const rows = await safe(() => tx('queue', 'readonly', s => rq2p(s.getAll())), []);
    return rows.filter(r => r.userId === me);
  };

  /* marks typed offline for one sheet, so the teacher sees them again after a reload */
  const pendingFor = async (examId, subjectId) => {
    const map = {};
    (await all()).forEach(r => { if (r.examId === examId && r.subjectId === subjectId) map[r.studentId] = r.absent ? 'A' : r.score; });
    return map;
  };

  const remove = (keys) => safe(() => tx('queue', 'readwrite', s => Promise.all(keys.map(k => rq2p(s.delete(k))))));
  const putRows = (rows) => safe(() => tx('queue', 'readwrite', s => Promise.all(rows.map(r => rq2p(s.put(r))))));

  /* ── 3. Send ───────────────────────────────────────────── */
  let flushing = false;
  const flush = async () => {
    if (flushing || !navigator.onLine || !localStorage.getItem('sa_token')) return { sent: 0, skipped: true };
    flushing = true;
    let sent = 0;
    try {
      const rows = (await all()).filter(r => r.status === 'pending' || r.status === 'keep-mine');
      const groups = {};
      rows.forEach(r => { (groups[[r.examId, r.subjectId, r.classId].join('|')] = groups[[r.examId, r.subjectId, r.classId].join('|')] || []).push(r); });

      for (const g of Object.values(groups)) {
        const res = await API.post('/marks/bulk', {
          examId: g[0].examId, subjectId: g[0].subjectId, classId: g[0].classId,
          marks: g.map(r => ({ studentId: r.studentId, score: r.absent ? null : r.score, absent: !!r.absent,
            editedAt: r.editedAt, force: r.status === 'keep-mine' })),
        });
        if (!res) break;                                        /* api.js is sending the teacher to log in; the marks stay here */
        if (RETRY_STATUS(res.status)) break;                    /* still no connection: try again later */
        if (!res.ok) {                                          /* refused (closed exam, locked school…): keep and explain */
          g.forEach(r => { r.status = 'error'; r.message = res.data?.message || ('Refused (' + res.status + ')'); });
          await putRows(g);
          continue;
        }
        const out = res.data?.results || {};
        const bad = new Map((out.errors || []).map(e => [String(e.student), e.error]));
        const conf = new Map((out.conflicts || []).map(c => [String(c.student), c]));
        const done = [], keep = [];
        g.forEach(r => {
          if (conf.has(r.studentId)) {
            const c = conf.get(r.studentId);
            keep.push({ ...r, status: 'conflict', serverScore: c.serverScore, serverAbsent: c.serverAbsent, serverUpdatedAt: c.serverUpdatedAt });
          } else if (bad.has(r.studentId)) {
            keep.push({ ...r, status: 'error', message: bad.get(r.studentId) });
          } else done.push(r.key);
        });
        await remove(done); await putRows(keep);
        sent += done.length;
      }
    } finally { flushing = false; refresh(); }
    return { sent };
  };

  /* ── 4. Chip + panel ───────────────────────────────────── */
  let chip, panel, openPanel = false;
  const css = `
  #saOffChip{position:fixed;left:14px;bottom:70px;z-index:9990;display:none;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:999px;border:0;cursor:pointer;font:700 13px/1 'DM Sans',system-ui,sans-serif;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.25)}
  #saOffChip.wait{background:#b45f06}#saOffChip.bad{background:#a51c30}#saOffChip.ok{background:#1f7a45}
  #saOffPanel{position:fixed;left:14px;bottom:122px;z-index:9991;width:min(380px,calc(100vw - 28px));max-height:60vh;overflow:auto;background:#fff;color:#17233b;border:1px solid #e6e1d6;border-radius:14px;box-shadow:0 14px 40px rgba(0,0,0,.3);display:none;font:14px/1.45 'DM Sans',system-ui,sans-serif}
  #saOffPanel h4{margin:0;padding:14px 16px;font-size:15px;border-bottom:1px solid #eee}
  #saOffPanel .r{padding:10px 16px;border-bottom:1px solid #f1eee6}
  #saOffPanel .b{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 14px;margin:6px 6px 0 0;border-radius:8px;border:1px solid #0A1931;background:#0A1931;color:#fff;font:600 13px inherit;cursor:pointer}
  #saOffPanel .b.o{background:#fff;color:#0A1931}
  #saOffPanel small{color:#667085}`;

  const ensureUi = () => {
    if (chip) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    chip = document.createElement('button'); chip.id = 'saOffChip'; chip.type = 'button';
    panel = document.createElement('div'); panel.id = 'saOffPanel';
    chip.addEventListener('click', () => { openPanel = !openPanel; render(); });
    document.body.appendChild(panel); document.body.appendChild(chip);
    panel.addEventListener('click', onPanelClick);
  };

  let lastRows = [];
  const refresh = async () => { if (!document.body) return; ensureUi(); lastRows = await all(); render(); };

  const label = (r) => `${escH(r.label || 'Learner')} <small>${r.absent ? 'absent' : escH(r.score)}</small>`;

  const render = () => {
    const pend = lastRows.filter(r => r.status === 'pending' || r.status === 'keep-mine');
    const conf = lastRows.filter(r => r.status === 'conflict');
    const errs = lastRows.filter(r => r.status === 'error');
    if (!lastRows.length) { chip.style.display = 'none'; panel.style.display = 'none'; return; }
    chip.style.display = 'inline-flex';
    chip.className = (conf.length || errs.length) ? 'bad' : 'wait';
    chip.innerHTML = '<i class="fas fa-cloud-arrow-up"></i> ' + (conf.length || errs.length
      ? `${conf.length + errs.length} need${conf.length + errs.length === 1 ? 's' : ''} attention`
      : `${pend.length} mark${pend.length === 1 ? '' : 's'} waiting to send`);
    panel.style.display = openPanel ? 'block' : 'none';
    if (!openPanel) return;
    panel.innerHTML = `<h4>Marks saved on this phone</h4>` +
      (pend.length ? `<div class="r">${pend.length} waiting to send. ${navigator.onLine ? '' : '<br><small>No internet. They will be sent automatically when it returns.</small>'}
        <br><button class="b" data-a="send">Send now</button></div>` : '') +
      conf.map(r => `<div class="r"><b>${escH(r.label || 'Learner')}</b><br>
        <small>Changed on the server while you were offline.</small><br>
        Server: <b>${r.serverAbsent ? 'absent' : escH(r.serverScore)}</b> · Yours: <b>${r.absent ? 'absent' : escH(r.score)}</b><br>
        <button class="b o" data-a="server" data-k="${escH(r.key)}">Keep server's</button>
        <button class="b" data-a="mine" data-k="${escH(r.key)}">Keep mine</button></div>`).join('') +
      errs.map(r => `<div class="r"><b>${label(r)}</b><br><small>${escH(r.message || 'Could not be saved')}</small><br>
        <button class="b o" data-a="drop" data-k="${escH(r.key)}">Discard</button>
        <button class="b" data-a="retry" data-k="${escH(r.key)}">Try again</button></div>`).join('');
  };

  const onPanelClick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const a = b.dataset.a, k = b.dataset.k;
    const row = lastRows.find(r => r.key === k);
    if (a === 'send') { b.disabled = true; await flush(); return; }
    if (!row) return;
    if (a === 'server' || a === 'drop') await remove([k]);
    if (a === 'mine')  await putRows([{ ...row, status: 'keep-mine' }]);
    if (a === 'retry') await putRows([{ ...row, status: 'pending', message: '' }]);
    await refresh();
    if (a === 'mine' || a === 'retry') flush();
    if (a === 'server') window.dispatchEvent(new CustomEvent('sa-offline-changed'));
  };

  /* ── Auto-send + service worker (shell for this page only) ─ */
  const start = () => {
    refresh().then(() => { if (lastRows.length) flush(); });
    window.addEventListener('online', () => flush());
    setInterval(() => { if (lastRows.some(r => r.status === 'pending' || r.status === 'keep-mine')) flush(); }, 30000);
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('../marks-sw.js', { scope: '../' }).catch(() => {});
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.OfflineMarks = { get, enqueue, flush, pendingFor, pending: all, refresh, retryable: RETRY_STATUS };
})();
