/* School users: announcement banners + "Report a problem" */
(function () {
  const esc = (typeof escapeHtml === 'function') ? escapeHtml : (t => String(t).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'));
  const COLORS = { info: '#1a5276', warning: '#b9770e', urgent: '#b3261e' };

  async function banners() {
    const r = await API.get('/notices/announcements');
    if (!r.ok) return;
    let hidden = [];
    try { hidden = JSON.parse(sessionStorage.getItem('sa_hidden_notices') || '[]'); } catch (e) {}
    (r.data.announcements || []).filter(a => hidden.indexOf(a._id) === -1).forEach(a => {
      const d = document.createElement('div');
      d.style.cssText = 'position:relative;z-index:9000;color:#fff;padding:8px 40px 8px 14px;font:14px/1.4 sans-serif;background:' + (COLORS[a.level] || COLORS.info);
      d.innerHTML = '<strong>' + esc(a.title) + '</strong> — ' + esc(a.message) +
        '<button aria-label="Dismiss" style="position:absolute;right:10px;top:6px;background:none;border:0;color:#fff;font-size:18px;cursor:pointer">×</button>';
      d.querySelector('button').onclick = () => {
        d.remove(); hidden.push(a._id);
        try { sessionStorage.setItem('sa_hidden_notices', JSON.stringify(hidden)); } catch (e) {}
      };
      document.body.insertBefore(d, document.body.firstChild);
    });
  }

  function helpButton() {
    const b = document.createElement('button');
    b.textContent = '? Help';
    b.style.cssText = 'position:fixed;right:12px;bottom:60px;z-index:9001;background:#1a5276;color:#fff;border:0;border-radius:20px;padding:8px 14px;font:13px sans-serif;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    b.onclick = openHelp;
    document.body.appendChild(b);
  }

  async function openHelp() {
    const w = document.createElement('div');
    w.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:12px';
    w.innerHTML = '<div style="background:#fff;color:#222;border-radius:12px;max-width:480px;width:100%;max-height:90vh;overflow:auto;padding:16px;font:14px sans-serif">' +
      '<h3 style="margin:0 0 8px">Report a problem</h3>' +
      '<input id="hSub" maxlength="120" placeholder="Short title" style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box"/>' +
      '<textarea id="hMsg" maxlength="2000" rows="4" placeholder="What went wrong?" style="width:100%;padding:8px;box-sizing:border-box"></textarea>' +
      '<div id="hOut" style="margin:6px 0;font-size:13px"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button id="hClose">Close</button><button id="hSend" style="background:#1a5276;color:#fff;border:0;padding:6px 14px;border-radius:6px">Send</button></div>' +
      '<h4 style="margin:12px 0 6px">My reports</h4><div id="hList">Loading…</div></div>';
    document.body.appendChild(w);
    w.querySelector('#hClose').onclick = () => w.remove();
    const list = async () => {
      const r = await API.get('/notices/support');
      const el = w.querySelector('#hList');
      const t = (r.ok && r.data.tickets) || [];
      el.innerHTML = t.length ? t.map(x => '<div style="border-top:1px solid #ddd;padding:6px 0"><strong>' + esc(x.subject) + '</strong> <em>(' + esc(x.status) + ')</em><div>' + esc(x.message) + '</div>' +
        (x.replies || []).map(p => '<div style="margin-left:10px;color:#1a5276">↳ ' + esc(p.from === 'superadmin' ? 'Support' : 'You') + ': ' + esc(p.text) + '</div>').join('') + '</div>').join('') : 'No reports yet.';
    };
    w.querySelector('#hSend').onclick = async () => {
      const out = w.querySelector('#hOut');
      const subject = w.querySelector('#hSub').value, message = w.querySelector('#hMsg').value;
      const r = await API.post('/notices/support', { subject, message });
      out.style.color = r.ok ? '#1e7e34' : '#b3261e';
      out.textContent = r.ok ? 'Sent. We will reply here.' : ((r.data && r.data.message) || 'Could not send.');
      if (r.ok) { w.querySelector('#hSub').value = ''; w.querySelector('#hMsg').value = ''; list(); }
    };
    list();
  }

  banners();
  helpButton();
})();
