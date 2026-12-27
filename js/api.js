/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Shared API Helper
   File: frontend/js/api.js
   Used by every page to talk to the backend
═══════════════════════════════════════════════════════════ */

/* When the pages are served by the API server itself (the Docker deployment), the API is on the same address.
   Only the old Vercel site and a developer's own computer still talk to the Render address. */
const API_BASE_URL = (() => {
  try {
    const h = location.hostname;
    if (/^https?:$/.test(location.protocol) && !/\.vercel\.app$/.test(h) && !/^(localhost|127\.|192\.168\.|10\.)/.test(h)) return `${location.origin}/api`;
  } catch { /* fall through */ }
  return 'https://scholar-analytics-api.onrender.com/api';
})();

/* Same-website route to the API (see vercel.json). Only used on the real website, not on a local test server. */
const SITE_API = '/api';
const proxyUsable = () => {
  try {
    if (!/^https?:$/.test(location.protocol)) return false;
    if (/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)) return false;
    return Date.now() > Number(sessionStorage.getItem('sa_direct_until') || 0);
  } catch { return false; }
};
const markProxyBad = () => {
  try { sessionStorage.setItem('sa_direct_until', String(Date.now() + 5 * 60 * 1000)); } catch { /* ignore */ }
};
/* Our own server always answers in JSON. Anything else (a web page, a plain error) came from the middle. */
const looksLikeOurApi = (res) => {
  const type = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
  return /json/i.test(type);
};


/* ══════════════════════════════════════════════════════════
   SERVER WAKE-UP (Render free hosting sleeps when idle)
══════════════════════════════════════════════════════════ */
const WAKE_RETRIES = 3;   // 4 tries x 25s: enough for a sleeping server to wake, short enough to tell you it failed
const WAKE_DELAY   = () => window.SA_WAKE_DELAY || 4000;

/* The server is woken and the request retried quietly: no message is shown on the screen */
const showWakeBanner = () => {
  const old = document.getElementById('saWakeBanner');
  if (old) old.remove();
};

/* Start waking the server as soon as any page opens, so it is ready by the time you need it */
/* Only once every 4 minutes per browser tab session, not on every page, so it does not eat the request allowance */
try {
  const last = Number(sessionStorage.getItem('sa_wake_at') || 0);
  if (Date.now() - last > 4 * 60 * 1000) {
    sessionStorage.setItem('sa_wake_at', String(Date.now()));
    fetch(`${proxyUsable() ? SITE_API : API_BASE_URL}/health`, { method: 'GET', cache: 'no-store' }).catch(() => {});
  }
} catch { /* ignore */ }

/* ══════════════════════════════════════════════════════════
   TOKEN HELPERS
══════════════════════════════════════════════════════════ */
/* Text that came from the database (names, titles, remarks) must go through this before it is put into a page
   with innerHTML, so a name such as <img onerror=...> is shown as text and never runs. */
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
window.escapeHtml = escapeHtml;

const Auth = {

  getToken: () => {
    try { return localStorage.getItem('sa_token'); } catch { return null; }
  },

  getUser: () => {
    try {
      return JSON.parse(localStorage.getItem('sa_user'));
    } catch {
      return null;
    }
  },

  getSchool: () => {
    try {
      return JSON.parse(localStorage.getItem('sa_school'));
    } catch {
      return null;
    }
  },

  setSession: (token, user) => {
    localStorage.setItem('sa_token', token);
    localStorage.setItem('sa_user', JSON.stringify(user));
    if (user.school) {
      localStorage.setItem('sa_school', JSON.stringify(user.school));
    }
  },

  clearSession: () => {
    try { sessionStorage.removeItem('sa_myclasses'); } catch (e) {}
    try { Object.keys(localStorage).filter(k => k.startsWith('sa_cache:')).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
    localStorage.removeItem('sa_token');
    localStorage.removeItem('sa_user');
    localStorage.removeItem('sa_school');
    localStorage.removeItem('sa_viewing');
    localStorage.removeItem('sa_backup');
  },

  isLoggedIn: () =>
    !!localStorage.getItem('sa_token'),

  isSuperAdmin: () => {
    const user = Auth.getUser();
    return user?.role === 'superadmin';
  },

  isAdmin: () => {
    const user = Auth.getUser();
    return ['admin', 'superadmin'].includes(user?.role);
  },
};

/* ══════════════════════════════════════════════════════════
   CORE FETCH WRAPPER
══════════════════════════════════════════════════════════ */

/*
 * Endpoints that should NEVER trigger the "session expired" auto-redirect,
 * because a 401 from them means "bad credentials / not yet authenticated",
 * not "your existing session died". Add other public/unauthenticated
 * auth endpoints here if you hit the same issue (e.g. reset-password).
 */
const AUTH_ENDPOINTS_EXEMPT_FROM_401_REDIRECT = [
  '/auth/login',
  '/auth/setup-account',
  '/auth/reset-password',
  '/auth/forgot-password',
];

/* Lets guard.js tell the person when the server is slow or answered with an error,
   instead of a silent "Loading…" */
window.SA_NET = window.SA_NET || { seq: 0, pending: {}, errors: [] };

const noteNetError = (endpoint, res) => {
  const status = res ? res.status : 0;
  const msg = res && res.data && res.data.message ? res.data.message : '';
  if (!res) return;   /* a redirect (e.g. to login) is not an error */
  const worth = status === 0 || status === 429 || status >= 500;
  if (!worth) return;
  const list = window.SA_NET.errors;
  list.push({ at: Date.now(), endpoint: String(endpoint).split('?')[0], status, message: msg });
  if (list.length > 10) list.shift();
};

/* Lists that rarely change are kept for 20 seconds (so moving between pages is instant)
   and, if the server cannot be reached, the last saved copy is shown instead of nothing. */
const CACHEABLE = ['/classes', '/exams', '/subjects', '/settings'];
const FRESH_MS  = 20 * 1000;
const STALE_MS  = 7 * 24 * 60 * 60 * 1000;
const cacheKey = (endpoint, method) => {
  if (method !== 'GET') return null;
  const path = String(endpoint).split('?')[0];
  if (!CACHEABLE.includes(path)) return null;
  const tok = Auth.getToken();
  return tok ? `sa_cache:${tok.slice(-12)}:${endpoint}` : null;
};
const readCache = (key) => {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
};
const writeCache = (key, data) => {
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), data })); } catch { /* storage full or blocked */ }
};
const clearCaches = () => {
  try {
    Object.keys(localStorage).filter(k => k.startsWith('sa_cache:')).forEach(k => localStorage.removeItem(k));
  } catch { /* ignore */ }
};

const apiFetch = async (endpoint, options = {}) => {

  const method = String(options.method || 'GET').toUpperCase();
  const ckey = cacheKey(endpoint, method);
  if (ckey) {
    const hit = readCache(ckey);
    if (hit && Date.now() - hit.t < FRESH_MS) return { ok: true, status: 200, data: hit.data, cached: true };
  }

  const netId = ++window.SA_NET.seq;
  window.SA_NET.pending[netId] = Date.now();
  let res;
  try { res = await apiFetchInner(endpoint, options); }
  finally { delete window.SA_NET.pending[netId]; }

  if (ckey) {
    if (res && res.ok) writeCache(ckey, res.data);
    else if (res && (res.status === 0 || res.status >= 500)) {
      const hit = readCache(ckey);
      if (hit && Date.now() - hit.t < STALE_MS) {
        noteNetError(endpoint, res);
        return { ok: true, status: 200, data: hit.data, stale: true };
      }
    }
  } else if (method !== 'GET' && res && res.ok) {
    clearCaches();
  }
  noteNetError(endpoint, res);
  return res;
};

const apiFetchInner = async (endpoint, options = {}) => {

  const token = Auth.getToken();

  const config = {
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    ...options,
  };

  try {

    /* Render's free server sleeps when idle and takes up to a minute to wake.
       Reads (and login) are retried while it wakes up, with a friendly notice. */
    const canRetry = (options.method || 'GET') === 'GET' || endpoint.startsWith('/auth/login');
    const maxRetries = canRetry ? WAKE_RETRIES : 0;
    const wakeTimer = setTimeout(() => showWakeBanner(true), 4000);

    let response = null;
    let lastError = null;

    /* Reads go through this same website first (Vercel passes them to the server), so the phone
       only needs ONE connection and no extra permission check. If that route does not answer
       properly, the old direct route is used, and remembered for 5 minutes. */
    const viaSite = String(options.method || 'GET').toUpperCase() === 'GET' && proxyUsable();

    try {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const useSite = viaSite && proxyUsable();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 25000);
        try {
          response = await fetch(`${useSite ? SITE_API : API_BASE_URL}${endpoint}`, { ...config, signal: controller.signal });
          clearTimeout(timeout);
          lastError = null;
          if (useSite && !looksLikeOurApi(response)) {
            markProxyBad();
            attempt--;            /* try the same request again, directly, without using up a retry */
            continue;
          }
          /* 502/503/504 = the server is still starting */
          if ([502, 503, 504].includes(response.status) && attempt < maxRetries) {
            await new Promise(r => setTimeout(r, WAKE_DELAY()));
            continue;
          }
          break;
        } catch (err) {
          clearTimeout(timeout);
          lastError = err;
          if (useSite) { markProxyBad(); attempt--; lastError = null; continue; }
          if (attempt >= maxRetries) break;
          await new Promise(r => setTimeout(r, WAKE_DELAY()));
        }
      }
    } finally {
      clearTimeout(wakeTimer);
      showWakeBanner(false);
    }

    if (lastError) throw lastError;

    let data = {};

    try {
      data = await response.json();
    } catch {
      data = { success: false, message: 'Invalid server response' };
    }

    /* Signed in on another device */
    if (response.status === 401 && data.errorCode === 'SESSION_REPLACED') {
      try { Auth.clearSession(); } catch (e) {}
      window.location.href = (location.pathname.indexOf('/pages/') !== -1 ? '../pages/' : 'pages/') + 'login.html?reason=SESSION_REPLACED';
      throw new Error(data.message || 'Signed in on another device');
    }

    /* School locked */
    if (
      data.errorCode === 'SCHOOL_LOCKED' ||
      data.errorCode === 'SUBSCRIPTION_EXPIRED'
    ) {
      Auth.clearSession();
      window.location.href = '../pages/login.html?reason=' + data.errorCode;
      return;
    }

    /*
     * Token expired / invalid session.
     * Only auto-redirect when:
     *   1. We actually had a token to begin with (a real session existed), AND
     *   2. This wasn't a call to an unauthenticated auth endpoint like /auth/login,
     *      where a 401 just means "wrong credentials" and should be handled by
     *      the caller, not treated as a dead session.
     */
    const isExemptAuthEndpoint = AUTH_ENDPOINTS_EXEMPT_FROM_401_REDIRECT
      .some(exempt => endpoint.startsWith(exempt));

    if (response.status === 401 && token && !isExemptAuthEndpoint) {
      Auth.clearSession();
      window.location.href = '../pages/login.html?reason=SESSION_EXPIRED';
      return;
    }

    return { ok: response.ok, status: response.status, data };

  } catch (error) {

    console.error('API Error:', error.message);

    return {
      ok: false,
      status: 0,
      data: {
        success: false,
        message: error.name === 'AbortError'
          ? 'Request timed out. Please try again.'
          : 'The server is starting up. Please wait a moment and try again.',
      },
    };
  }
};

/* ══════════════════════════════════════════════════════════
   API METHODS
══════════════════════════════════════════════════════════ */
const API = {

  get: (endpoint) =>
    apiFetch(endpoint, { method: 'GET' }),

  post: (endpoint, body) =>
    apiFetch(endpoint, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),

  put: (endpoint, body) =>
    apiFetch(endpoint, {
      method: 'PUT',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),

  patch: (endpoint, body) =>
    apiFetch(endpoint, {
      method: 'PATCH',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),

  delete: (endpoint, body = null) =>
    apiFetch(endpoint, {
      method: 'DELETE',
      body: body ? JSON.stringify(body) : null,
    }),
};

/* ══════════════════════════════════════════════════════════
   TOAST NOTIFICATIONS
══════════════════════════════════════════════════════════ */
const showToast = (message, type = 'success') => {

  document.querySelectorAll('.sa-toast').forEach(t => t.remove());

  const icons = {
    success: 'fa-circle-check',
    error  : 'fa-circle-xmark',
    warning: 'fa-triangle-exclamation',
    info   : 'fa-circle-info',
  };

  const colours = {
    success: 'linear-gradient(135deg,#1e8449,#27ae60)',
    error  : 'linear-gradient(135deg,#c0392b,#e74c3c)',
    warning: 'linear-gradient(135deg,#d68910,#f39c12)',
    info   : 'linear-gradient(135deg,#1a6fa8,#2e86c1)',
  };

  const toast = document.createElement('div');
  toast.className = 'sa-toast';
  toast.style.cssText = `
    position:fixed;bottom:28px;right:28px;z-index:9999;
    display:flex;align-items:center;gap:12px;
    padding:14px 22px;border-radius:14px;
    background:${colours[type]};color:white;
    font-family:var(--font-body,sans-serif);
    font-size:0.875rem;font-weight:600;
    max-width:380px;
    box-shadow:0 8px 32px rgba(0,0,0,0.25);
    animation:toastSlideIn 0.4s cubic-bezier(0.16,1,0.3,1);
  `;

  const icon = document.createElement('i');
  icon.className = `fas ${icons[type]}`;
  icon.style.fontSize = '18px';
  icon.style.flexShrink = '0';

  const text = document.createElement('span');
  text.textContent = message;

  toast.appendChild(icon);
  toast.appendChild(text);

  if (!document.getElementById('sa-toast-style')) {
    const style = document.createElement('style');
    style.id = 'sa-toast-style';
    style.textContent = `
      @keyframes toastSlideIn{
        from{opacity:0;transform:translateX(40px) scale(0.95);}
        to{opacity:1;transform:translateX(0) scale(1);}
      }
      @keyframes toastSlideOut{
        from{opacity:1;}
        to{opacity:0;transform:translateX(40px);}
      }
    `;
    document.head.appendChild(style);
  }

  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'toastSlideOut 0.3s ease forwards';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
};

/* ══════════════════════════════════════════════════════════
   BUTTON LOADING HELPER
══════════════════════════════════════════════════════════ */
const setButtonLoading = (button, loading, text = 'Loading...') => {
  if (!button) return;
  if (loading) {
    button.dataset.original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${text}`;
  } else {
    button.disabled = false;
    button.innerHTML = button.dataset.original;
  }
};

/* ══════════════════════════════════════════════════════════
   PAGE AUTH GUARD
══════════════════════════════════════════════════════════ */
const requireAuth = (allowedRoles = []) => {

  if (!Auth.isLoggedIn()) {
    window.location.href = '../pages/login.html';
    return null;
  }

  const user = Auth.getUser();

  /* A librarian has one place to be */
  if (user?.role === 'librarian' && !allowedRoles.includes('librarian')) {
    window.location.href = '../pages/library-desk.html';
    return null;
  }

  if (allowedRoles.length && !allowedRoles.includes(user?.role)) {
    window.location.href = '../pages/dashboard.html';
    return null;
  }

  return user;
};

/* ══════════════════════════════════════════════════════════
   SIDEBAR INITIALISER
══════════════════════════════════════════════════════════ */
const initSidebar = (user) => {

  const initials = user?.fullName
    ?.trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('') || '??';

  const roleLabels = {
    admin     : 'Administrator',
    teacher   : 'Teacher',
    librarian : 'Librarian',
    superadmin: 'Super Admin',
  };

  const roleLabel = roleLabels[user?.role] || user?.role;

  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  set('sidebarAvatar',   initials);
  set('sidebarUserName', user?.fullName || 'User');
  set('sidebarUserRole', roleLabel);
  set('topbarAvatar',    initials);
  set('topbarUserName',  user?.fullName?.split(' ')[0] || 'User');
  set('dropdownName',    user?.fullName || '--');
  set('dropdownEmail',   user?.email    || '--');

  const adminMenu = document.getElementById('adminMenu');
  if (adminMenu) {
    adminMenu.style.display =
      ['admin', 'superadmin'].includes(user?.role) ? 'block' : 'none';
  }

  /* Report Settings is for the administrator only */
  if (!['admin', 'superadmin'].includes(user?.role)) document.querySelectorAll('.nav-item[href="report-settings.html"]').forEach((a) => a.remove());

  /* A class teacher gets a "Parent phones" link (admins already have it under Administration) */
  if (user?.role === 'teacher' && !document.querySelector('.nav-item[href="parents.html"]')) {
    const addLink = () => {
      const nav = document.querySelector('.sidebar-nav') || document.querySelector('.sidebar');
      const anchor = document.querySelector('.nav-item[href="students.html"]');
      if (!nav || !anchor || document.querySelector('.nav-item[href="parents.html"]')) return;
      const a = document.createElement('a');
      a.href = 'parents.html'; a.className = 'nav-item' + (location.pathname.endsWith('/parents.html') ? ' active' : '');
      a.innerHTML = '<i class="fas fa-address-book"></i><span>Parents</span>';
      anchor.after(a);
    };
    let mine = null;
    try { mine = JSON.parse(sessionStorage.getItem('sa_myclasses') || 'null'); } catch (e) { /* ignore */ }
    if (mine && Date.now() - mine.at < 5 * 60 * 1000) { if (mine.n > 0) addLink(); }
    else API.get('/classes/mine').then(r => {
      const n = r?.ok ? (r.data.classes || []).length : 0;
      try { sessionStorage.setItem('sa_myclasses', JSON.stringify({ at: Date.now(), n })); } catch (e) { /* ignore */ }
      if (n > 0) addLink();
    });
  }

  /* Top-right term badge: the term and year the admin entered in Settings.
     Drawn from the saved copy at once, then refreshed from the server. */
  const paintTerm = () => {
    const el = document.getElementById('currentTerm');
    if (!el) return;
    const a = Auth.getSchool()?.academic;
    el.textContent = (a && a.currentTerm && a.currentYear)
      ? `Term ${a.currentTerm} \u2022 ${a.currentYear}` : '';
    document.querySelectorAll('#heroTerm').forEach(h => { h.textContent = el.textContent; });
  };
  window.paintTermBadge = paintTerm;
  paintTerm();

  /* The school's own name (from Settings) in the top heading and under "Scholar Analytics" in the menu, on every page */
  const paintSchoolName = () => {
    const sch = Auth.getSchool() || {};
    const name = sch.schoolName || sch.name || '';
    if (!name) return;
    ['heroSchool', 'sidebarSchool'].forEach(id => { const e = document.getElementById(id); if (e) e.textContent = name; });
  };
  window.paintSchoolName = paintSchoolName;
  paintSchoolName();
  if (Auth.getSchool() && user?.role !== 'superadmin' && !localStorage.getItem('sa_viewing')) {
    API.get('/settings').then(r => {
      const fresh = r?.ok && r.data?.school;
      if (!fresh) return;
      const sch = Auth.getSchool() || {};
      if (fresh.academic) sch.academic = { ...(sch.academic || {}), ...fresh.academic };
      if (fresh.schoolName) sch.schoolName = fresh.schoolName;
      localStorage.setItem('sa_school', JSON.stringify(sch));
      paintTerm();
      paintSchoolName();
    }).catch(() => {});
  }

  /* Sidebar toggle */
  const sidebar        = document.getElementById('sidebar');
  const sidebarClose   = document.getElementById('sidebarClose');
  const sidebarOverlay = document.getElementById('sidebarOverlay');
  const hamburger      = document.getElementById('hamburger');

  const openSidebar  = () => {
    sidebar?.classList.add('open');
    sidebarOverlay?.classList.add('active');
    document.body.style.overflow = 'hidden';
  };

  const closeSidebar = () => {
    sidebar?.classList.remove('open');
    sidebarOverlay?.classList.remove('active');
    document.body.style.overflow = '';
  };

  hamburger?.addEventListener('click', openSidebar);
  sidebarClose?.addEventListener('click', closeSidebar);
  sidebarOverlay?.addEventListener('click', closeSidebar);

  if (!window.__sidebarEventsBound) {
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeSidebar();
    });
    window.__sidebarEventsBound = true;
  }

  /* User dropdown */
  const userMenuBtn  = document.getElementById('userMenuBtn');
  const userDropdown = document.getElementById('userDropdown');

  userMenuBtn?.addEventListener('click', e => {
    e.stopPropagation();
    const open = userDropdown?.classList.toggle('open');
    userMenuBtn?.classList.toggle('open', open);
  });

  document.addEventListener('click', e => {
    if (!userMenuBtn?.contains(e.target)) {
      userDropdown?.classList.remove('open');
      userMenuBtn?.classList.remove('open');
    }
  });

  /* Logout */
  const handleLogout = async () => {
    /* free this device's place (3 devices are allowed); never wait more than 1.5 s */
    try { await Promise.race([API.post('/auth/logout', {}), new Promise(r => setTimeout(r, 1500))]); } catch { /* ignore */ }
    Auth.clearSession();
    window.location.href = '../pages/login.html';
  };

  document.getElementById('logoutBtn')?.addEventListener('click', handleLogout);
  document.getElementById('dropdownLogout')?.addEventListener('click', handleLogout);
};

/* ══════════════════════════════════════════════════════════
   SKELETON LOADERS
══════════════════════════════════════════════════════════ */
const Skeleton = {

  table: (rows = 5, cols = 6) =>
    Array(rows).fill(0).map(() => `
      <tr>
        ${Array(cols).fill(0).map((_, i) => `
          <td>
            <div class="skeleton skeleton-text ${
              i === 0 ? 'w25' : i === cols - 1 ? 'w50' : 'w75'
            }"></div>
          </td>
        `).join('')}
      </tr>
    `).join(''),

  card: (lines = 3) => `
    <div class="skeleton-card">
      <div class="skeleton skeleton-text lg w50" style="margin-bottom:12px;"></div>
      ${Array(lines).fill(0).map((_, i) => `
        <div class="skeleton skeleton-text ${i === lines - 1 ? 'w50' : 'w100'}"
          style="margin-bottom:8px;"></div>
      `).join('')}
    </div>
  `,

  grid: (count = 6) =>
    Array(count).fill(0).map(() => Skeleton.card()).join(''),

  stats: (count = 5) =>
    Array(count).fill(0).map(() => `
      <div style="display:flex;align-items:center;gap:12px;flex:1;padding:4px 8px;">
        <div class="skeleton skeleton-circle" style="width:36px;height:36px;"></div>
        <div style="flex:1;">
          <div class="skeleton skeleton-text lg w50" style="margin-bottom:6px;"></div>
          <div class="skeleton skeleton-text sm w75"></div>
        </div>
      </div>
    `).join(''),
};

/* ══════════════════════════════════════════════════════════
   AUTO-INJECT SKELETON CSS
══════════════════════════════════════════════════════════ */
(() => {
  if (document.getElementById('sa-skeleton-style')) return;

  const style = document.createElement('style');
  style.id = 'sa-skeleton-style';
  style.textContent = `
    .skeleton{
      position:relative;overflow:hidden;
      background:#e5e7eb;border-radius:8px;
    }
    .skeleton::after{
      content:'';position:absolute;inset:0;
      transform:translateX(-100%);
      background:linear-gradient(90deg,transparent,rgba(255,255,255,0.65),transparent);
      animation:skeletonShimmer 1.2s infinite;
    }
    @keyframes skeletonShimmer{ 100%{ transform:translateX(100%); } }
    .skeleton-text{ height:12px; }
    .skeleton-text.sm{ height:8px; }
    .skeleton-text.lg{ height:16px; }
    .skeleton-circle{ border-radius:50%; }
    .skeleton-card{ padding:18px;border-radius:18px;background:#fff;border:1px solid #edf2f7; }
    .w25{ width:25%; }
    .w50{ width:50%; }
    .w75{ width:75%; }
    .w100{ width:100%; }
  `;
  document.head.appendChild(style);
})();

/* ══════════════════════════════════════════════════════════
   NO SERVICE WORKER — remove any old one still on this device
══════════════════════════════════════════════════════════ */
if ('serviceWorker' in navigator) {
  /* the only worker allowed is the small Marks Entry one (marks-sw.js, offline marks) */
  navigator.serviceWorker.getRegistrations()
    .then(regs => regs.forEach(r => {
      const u = (r.active || r.waiting || r.installing)?.scriptURL || '';
      if (!/\/marks-sw\.js$/.test(u)) r.unregister();
    }))
    .catch(() => {});
  if (window.caches) {
    caches.keys()
      .then(names => names.forEach(n => { if (n.startsWith('scholar-analytics')) caches.delete(n); }))
      .catch(() => {});
  }
}

/* ══════════════════════════════════════════════════════════
   ONLINE / OFFLINE DETECTION
══════════════════════════════════════════════════════════ */
const updateOnlineStatus = () => {
  const isOnline = navigator.onLine;
  let indicator  = document.getElementById('connectionStatus');

  if (!indicator) {
    indicator = document.createElement('div');
    indicator.id = 'connectionStatus';
    indicator.style.cssText = `
      position:fixed;bottom:20px;left:50%;transform:translateX(-50%);
      padding:8px 20px;border-radius:999px;font-size:13px;font-weight:700;
      font-family:var(--font-body,DM Sans,sans-serif);z-index:9999;
      transition:all 0.3s ease;display:none;align-items:center;gap:8px;
      box-shadow:0 4px 20px rgba(0,0,0,0.20);
    `;
    document.body.appendChild(indicator);
  }

  if (!isOnline) {
    indicator.style.display    = 'flex';
    indicator.style.background = '#e74c3c';
    indicator.style.color      = 'white';
    indicator.innerHTML        = '<i class="fas fa-wifi" style="opacity:0.7;"></i> You are offline';
  } else {
    indicator.style.display    = 'flex';
    indicator.style.background = '#27ae60';
    indicator.style.color      = 'white';
    indicator.innerHTML        = '<i class="fas fa-wifi"></i> Back online';
    setTimeout(() => { indicator.style.display = 'none'; }, 3000);
  }
};

window.addEventListener('online',  updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);

/* ══════════════════════════════════════════════════════════
   PWA INSTALL PROMPT
══════════════════════════════════════════════════════════ */
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;

  const banner = document.createElement('div');
  banner.id    = 'pwaInstallBanner';
  banner.style.cssText = `
    position:fixed;bottom:20px;right:20px;
    background:#0a2540;color:white;
    padding:14px 18px;border-radius:12px;
    box-shadow:0 8px 32px rgba(0,0,0,0.25);
    display:flex;align-items:center;gap:12px;
    z-index:9998;font-family:var(--font-body,DM Sans,sans-serif);
    font-size:13px;max-width:300px;
    animation:slideUp 0.4s ease;
    border:1px solid rgba(255,255,255,0.10);
  `;

  banner.innerHTML = `
    <div style="font-size:28px;">📱</div>
    <div style="flex:1;">
      <p style="font-weight:700;margin-bottom:3px;">Install Scholar Analytics</p>
      <p style="opacity:0.65;font-size:12px;">Add to your home screen for quick access</p>
    </div>
    <div style="display:flex;flex-direction:column;gap:6px;">
      <button id="pwaInstallBtn" style="
        background:#2ecc71;color:white;border:none;
        padding:6px 14px;border-radius:6px;
        font-weight:700;font-size:12px;cursor:pointer;font-family:inherit;
      ">Install</button>
      <button id="pwaDismissBtn" style="
        background:transparent;color:rgba(255,255,255,0.50);
        border:none;font-size:11px;cursor:pointer;font-family:inherit;
      ">Not now</button>
    </div>`;

  document.body.appendChild(banner);

  document.getElementById('pwaInstallBtn')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    console.log('[PWA] Install outcome:', outcome);
    deferredInstallPrompt = null;
    banner.remove();
  });

  document.getElementById('pwaDismissBtn')?.addEventListener('click', () => {
    banner.remove();
  });
});

window.addEventListener('appinstalled', () => {
  console.log('[PWA] App installed!');
  deferredInstallPrompt = null;
});

/* Banners from the SuperAdmin + "Report a problem" button for school users */
(function () {
  const start = () => {
    try {
      if (!Auth.getToken()) return;
      const u = Auth.getUser();

      /* SuperAdmin is looking at a school (read-only): show a bar with a way back */
      const viewing = localStorage.getItem('sa_viewing');
      if (viewing && u && u.role !== 'superadmin') {
        const bar = document.createElement('div');
        bar.style.cssText = 'position:sticky;top:0;z-index:99997;background:#6c3483;color:#fff;font:14px/1.4 sans-serif;padding:8px 12px;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap';
        const t = document.createElement('span');
        t.textContent = 'Read-only view of ' + viewing + '. Nothing you do here can change their data.';
        const b = document.createElement('button');
        b.textContent = 'Exit view';
        b.style.cssText = 'background:#fff;color:#6c3483;border:0;border-radius:6px;padding:4px 12px;cursor:pointer;font-weight:600';
        b.onclick = () => {
          try {
            const bk = JSON.parse(localStorage.getItem('sa_backup') || 'null');
            Object.keys(localStorage).filter(k => k.startsWith('sa_cache:')).forEach(k => localStorage.removeItem(k));
            ['sa_school', 'sa_viewing', 'sa_backup'].forEach(k => localStorage.removeItem(k));
            if (bk && bk.token) { localStorage.setItem('sa_token', bk.token); localStorage.setItem('sa_user', JSON.stringify(bk.user)); }
          } catch (e) { /* ignore */ }
          window.location.href = (location.pathname.indexOf('/pages/') !== -1 ? '' : 'pages/') + 'sa-schools.html';
        };
        bar.appendChild(t); bar.appendChild(b);
        document.body.insertBefore(bar, document.body.firstChild);
        return;   /* no banners / Help button while viewing */
      }

      if (!u || u.role === 'superadmin') return;
      if (/login|setup|reset|forgot|diag/.test(location.pathname)) return;
      const s = document.createElement('script');
      s.src = (location.pathname.indexOf('/pages/') !== -1 ? '../js/' : 'js/') + 'notices.js';
      document.body.appendChild(s);
    } catch (e) { /* never block the page */ }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
