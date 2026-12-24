/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — SuperAdmin Dashboard
   File: js/sa-dashboard.js
═══════════════════════════════════════════════════════════ */

/* ── Auth guard — superadmin only ─────────────────────────── */
const saUser = Auth.getUser();
if (!saUser || saUser.role !== 'superadmin') {
  window.location.href = 'sa-login.html';
}

/* Set name */
const nameEl = document.getElementById('saAdminName');
if (nameEl) nameEl.textContent = saUser?.fullName?.split(' ')[0] || 'SuperAdmin';

/* Logout */
document.getElementById('saLogoutBtn')?.addEventListener('click', () => {
  Auth.clearSession();
  window.location.href = 'sa-login.html';
});

/* ══════════════════════════════════════════════════════════
   LOAD DASHBOARD
══════════════════════════════════════════════════════════ */
const loadDashboard = async () => {
  const result = await API.get('/superadmin/dashboard');

  if (!result?.ok) {
    showToast('Failed to load dashboard.', 'error');
    return;
  }

  const { stats, recentSchools } = result.data;

  /* KPI cards */
  const set = (id, val) => {
    const e = document.getElementById(id);
    if (e) e.textContent = val ?? '--';
  };

  set('kpiTotalSchools',   stats.totalSchools);
  set('kpiActiveSchools',  stats.activeSchools);
  set('kpiLockedSchools',  stats.lockedSchools);
  set('kpiExpiringSoon',   stats.expiringSoon);
  set('kpiTotalUsers',     stats.totalUsers);
  set('kpiTotalStudents',  stats.totalStudents);

  /* Recent schools table */
  renderRecentSchools(recentSchools || []);

  renderAttention(result.data.attention);
  renderMonths('revenueBox', result.data.revenueByMonth, r => 'KES ' + Number(r.total || 0).toLocaleString());
  renderMonths('growthBox', result.data.newSchoolsByMonth, r => String(r.n));
  loadPayments();
};

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const renderMonths = (id, rows, fmt) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = (rows && rows.length)
    ? rows.map(r => `<div>${MONTHS[(r._id.m || 1) - 1]} ${escapeHtml(String(r._id.y))}: <strong>${escapeHtml(fmt(r))}</strong></div>`).join('')
    : '<div style="color:var(--text-soft);">Nothing yet</div>';
};

const renderAttention = (a) => {
  const el = document.getElementById('attentionBox');
  if (!el || !a) return;
  const fmt = d => d ? new Date(d).toLocaleDateString('en-KE', { day:'numeric', month:'short' }) : '—';
  const group = (title, list, extra) => list && list.length
    ? `<div style="margin-bottom:10px;"><strong>${title} (${list.length})</strong>` +
      list.map(x => `<div>• ${escapeHtml(x.schoolName || '')} <span style="color:var(--text-soft);">${escapeHtml(extra(x))}</span></div>`).join('') + '</div>'
    : '';
  const html =
    group('Expiring within 7 days', a.expiringIn7Days, x => fmt(x.subscription && x.subscription.expiryDate)) +
    group('Expired but still open', a.expiredButOpen, x => fmt(x.subscription && x.subscription.expiryDate)) +
    group('Locked', a.locked, x => x.lockedReason || '') +
    group('No login for 30 days', a.inactive30Days, x => x.lastLogin ? 'last ' + fmt(x.lastLogin) : 'never logged in');
  el.innerHTML = html || '<span style="color:var(--text-soft);">All good — nothing needs attention.</span>';
};

const loadPayments = async () => {
  const el = document.getElementById('paymentsBox');
  const r = await API.get('/superadmin/payments');
  if (!el) return;
  const list = (r.ok && r.data.payments) || [];
  el.innerHTML = list.length
    ? list.slice(0, 8).map(p => `<div>${escapeHtml(p.school && p.school.schoolName || '')}: KES ${Number(p.amount || 0).toLocaleString()} ${p.reference ? '· ' + escapeHtml(p.reference) : ''}</div>`).join('')
    : '<div style="color:var(--text-soft);">No payments recorded yet</div>';
};

const renderRecentSchools = (schools) => {
  const tbody = document.getElementById('recentSchoolsBody');
  if (!tbody) return;

  if (!schools.length) {
    tbody.innerHTML = `
      <tr><td colspan="6" style="text-align:center;padding:32px;color:rgba(255,255,255,0.30);">
        No schools found. Create the first school.
      </td></tr>`;
    return;
  }

  tbody.innerHTML = schools.map(s => {
    const expiry   = s.subscription?.expiryDate
      ? new Date(s.subscription.expiryDate).toLocaleDateString('en-KE',{day:'numeric',month:'short',year:'numeric'})
      : '—';

    const statusHtml = `
      <span class="sa-status ${s.status}">
        <span class="sa-status-dot"></span>
        ${s.status.charAt(0).toUpperCase()+s.status.slice(1)}
      </span>`;

    const planHtml = `
      <span class="sa-plan ${s.subscription?.plan || 'trial'}">
        ${s.subscription?.plan || 'trial'}
      </span>`;

    return `
      <tr>
        <td style="font-weight:600;color:white;">${escapeHtml(s.schoolName)}</td>
        <td>${statusHtml}</td>
        <td>${planHtml}</td>
        <td style="color:rgba(255,255,255,0.55);">--</td>
        <td style="font-size:var(--text-xs);color:rgba(255,255,255,0.40);">${expiry}</td>
        <td>
          <a href="sa-schools.html" class="sa-btn-info" style="font-size:0.70rem;padding:5px 10px;">
            <i class="fas fa-arrow-right"></i> Manage
          </a>
        </td>
      </tr>`;
  }).join('');
};

/* Auto-lock expired */
document.getElementById('autoLockBtn')?.addEventListener('click', async () => {
  const btn = document.getElementById('autoLockBtn');
  if (btn) btn.disabled = true;

  const result = await API.post('/superadmin/auto-lock-expired', {});

  if (btn) btn.disabled = false;

  if (!result?.ok) { showToast('Failed.', 'error'); return; }

  showToast(result.data.message, 'success');
  loadDashboard();
});

loadDashboard();