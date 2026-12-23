/* Scholar Analytics - page guard (plain old JavaScript on purpose, so it runs on any phone).
   If a page cannot finish loading, it says WHY on the screen instead of "Loading..." forever,
   and offers Retry and a one-tap connection check. */
(function () {
  var API_HEALTH = (/^https?:$/.test(location.protocol) && !/\.vercel\.app$/.test(location.hostname) && !/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname) ? location.origin : 'https://scholar-analytics-api.onrender.com') + '/api/health';
  var errs = [];
  var bar = null, shownAt = 0;

  function add(msg) { if (errs.length < 6 && msg) errs.push(String(msg).slice(0, 140)); }

  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && (t.src || t.href)) { add('could not load ' + String(t.src || t.href).split('?')[0].split('/').pop()); return; }
    add((e.message || 'script error') + (e.filename ? ' [' + String(e.filename).split('/').pop() + ':' + (e.lineno || '') + ']' : ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    add('promise: ' + (e.reason && e.reason.message ? e.reason.message : e.reason));
  });

  function slowestMs() {
    var net = window.SA_NET, now = Date.now(), worst = 0, k;
    if (!net) return 0;
    for (k in net.pending) { if (Object.prototype.hasOwnProperty.call(net.pending, k)) { worst = Math.max(worst, now - net.pending[k]); } }
    return worst;
  }
  function stillLoadingText() {
    var ids = ['topbarUserName', 'sidebarUserName'], i, n;
    for (i = 0; i < ids.length; i++) { n = document.getElementById(ids[i]); if (n && /Loading/.test(n.textContent || '')) return true; }
    return false;
  }
  function oldBrowser() {
    try { new Function('a', 'return a?.b ?? 1'); return ''; }
    catch (e) { return 'Your browser is too old for this app. Please update Chrome (or Safari) from the Play Store / App Store.'; }
  }

  function el(tag, css, text) { var n = document.createElement(tag); if (css) n.style.cssText = css; if (text) n.textContent = text; return n; }

  function ensureBar() {
    if (bar) return bar;
    bar = el('div', 'position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#1b2a41;color:#fff;font:14px/1.4 sans-serif;padding:12px 14px;box-shadow:0 -4px 16px rgba(0,0,0,.35)');
    bar.id = 'saGuard';
    document.body.appendChild(bar);
    return bar;
  }
  function hide() { if (bar && bar.parentNode) bar.parentNode.removeChild(bar); bar = null; }

  function button(label, fn) {
    var b = el('button', 'margin:8px 8px 0 0;padding:8px 14px;border:0;border-radius:6px;background:#f2c66d;color:#1b2a41;font-weight:700;font-size:14px', label);
    b.onclick = fn; return b;
  }

  function timeIt(url, ms, label, out, done) {
    var t0 = Date.now(), finished = false, ctl = null, timer;
    function end(text) { if (finished) return; finished = true; clearTimeout(timer); out.appendChild(el('div', '', label + ': ' + text)); done(); }
    try { ctl = new AbortController(); } catch (e) { ctl = null; }
    timer = setTimeout(function () { if (ctl) ctl.abort(); end('no answer after ' + Math.round(ms / 1000) + 's'); }, ms);
    fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { end('OK (' + r.status + ') in ' + (Date.now() - t0) + ' ms'); })
      .catch(function (e) { end('failed (' + (e && e.name === 'AbortError' ? 'timed out' : (e && e.message) || 'error') + ') after ' + (Date.now() - t0) + ' ms'); });
  }

  function runCheck(out) {
    out.textContent = 'Checking...';
    var lines = el('div', 'margin-top:6px;font-size:13px;opacity:.95');
    out.appendChild(lines);
    var n = 0;
    function one() { n++; if (n === 2) { lines.appendChild(el('div', 'margin-top:4px', 'Screenshot this box and send it to support.')); } }
    lines.appendChild(el('div', '', 'Browser: ' + (navigator.userAgent || '').slice(0, 110)));
    timeIt('../js/guard.js?t=' + Date.now(), 15000, 'App files (Vercel)', lines, one);
    timeIt(API_HEALTH + '?t=' + Date.now(), 20000, 'Server (Render)', lines, one);
  }

  /* The newest server problem from the last 20 seconds (no answer, 429, or a 5xx) */
  function recentServerError() {
    var list = window.SA_NET && window.SA_NET.errors, i, now = Date.now();
    if (!list) return null;
    for (i = list.length - 1; i >= 0; i--) { if (now - list[i].at < 20000) return list[i]; }
    return null;
  }
  function describe(e) {
    if (e.status === 0) return 'Could not reach the server (' + e.endpoint + '). Check your internet, then Retry.';
    if (e.status === 429) return 'The server says too many requests were sent. Wait a minute, then Retry.';
    return 'The server had a problem (error ' + e.status + (e.message ? ': ' + e.message : '') + ') on ' + e.endpoint + '. Retry in a moment.';
  }

  function render() {
    var old = oldBrowser(), slow = slowestMs(), stuck = stillLoadingText() && (Date.now() - t0 > 10000);
    var srvErr = recentServerError();
    if (!old && slow < 8000 && !stuck && !srvErr && !errs.length) { if (shownAt && Date.now() - shownAt > 1500) { hide(); shownAt = 0; } return; }
    if (!old && slow < 8000 && !stuck && !srvErr) { return; }   /* a stray error alone is not shown */
    var key = old ? 'o' : srvErr ? 'e' + srvErr.at : slow >= 8000 ? 's' + Math.floor(slow / 5000) : 'x';
    var b = ensureBar();
    if (b.getAttribute('data-k') === key) return;
    b.setAttribute('data-k', key);
    b.innerHTML = '';
    shownAt = Date.now();
    var msg = old ? old
      : srvErr ? describe(srvErr)
      : slow >= 8000 ? 'Still connecting to the server (' + Math.round(slow / 1000) + 's). Your network is slow, or the server is waking up. Please wait, or retry.'
      : 'This page could not finish loading.';
    b.appendChild(el('div', 'font-weight:700', msg));
    if (!old && errs.length) b.appendChild(el('div', 'margin-top:4px;font-size:12px;opacity:.85', 'Details: ' + errs.slice(0, 3).join(' | ')));
    var out = el('div', '');
    b.appendChild(button('Retry', function () { location.reload(); }));
    b.appendChild(button('Check connection', function () { runCheck(out); }));
    b.appendChild(button('Full test', function () { location.href = '../pages/diag.html'; }));
    b.appendChild(out);
  }

  var t0 = Date.now();
  function start() { setInterval(render, 1000); }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
