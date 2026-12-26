/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Dashboard
   File: js/dashboard.js  Version: 3.1 (wired to real endpoints)
═══════════════════════════════════════════════════════════ */

const currentUser = requireAuth();
if (!currentUser) throw new Error('Not authenticated');
initSidebar(currentUser);

const PASS_MARK = 41;
const state = { classes: [], exams: [], latestExam: null, charts: {} };

/* ══════════════════════════════════════════════════════════
   HELPERS
══════════════════════════════════════════════════════════ */
const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const e = $(id); if (e) e.textContent = v ?? '--'; };
const hide = (el) => { if (el) el.style.display = 'none'; };
const esc = (s = '') => String(s).replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const num = (v) => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;

const AV_COLOURS = ['av-blue','av-green','av-orange','av-purple','av-teal','av-red'];
const getInitials = (n = '') => n.trim().split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

const get = async (url) => {
  try {
    const r = await API.get(url);
    return r?.ok ? r.data : null;
  } catch (e) { console.warn('Dashboard fetch failed:', url, e); return null; }
};

const animateValue = (el, end, duration, suffix = '') => {
  if (!el) return;
  if (num(end) === null) { el.textContent = '--'; return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min((now - t0) / duration, 1);
    const v = end * (1 - Math.pow(1 - p, 3));
    el.textContent = (Number.isInteger(end) ? Math.round(v).toLocaleString() : v.toFixed(1)) + suffix;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};

const emptyState = (el, msg, icon = 'fa-inbox', action) => {
  if (!el) return;
  el.innerHTML = `<div class="empty"><i class="fas ${icon}" aria-hidden="true"></i><p>${esc(msg)}</p>${
    action ? `<a class="btn-retry" href="${esc(action.href)}">${esc(action.label)}</a>` : ''}</div>`;
};
const errorState = (el, msg, retryId) => {
  if (!el) return;
  el.innerHTML = `<div class="empty is-error"><i class="fas fa-circle-exclamation" aria-hidden="true"></i><p>${esc(msg)}</p>${
    retryId ? `<button type="button" class="btn-retry" id="${retryId}">Try again</button>` : ''}</div>`;
};
const setBusy = (btn, on) => { if (btn) { btn.classList.toggle('is-busy', on); btn.disabled = on; } };
const skeletonRows = (n) => Array.from({ length: n }, () =>
  '<div class="sk-row"><span class="sk sk-circle"></span><div style="flex:1"><div class="sk sk-line" style="width:55%"></div><div class="sk sk-line" style="width:35%"></div></div></div>').join('');
const chartLoading = (on) => document.querySelectorAll('.chart-box').forEach(b => b.classList.toggle('is-loading', on));

const makeChart = (key, canvas, config) => {
  if (state.charts[key]) state.charts[key].destroy();
  state.charts[key] = new Chart(canvas, config);
};

const killChart = (key) => { if (state.charts[key]) { state.charts[key].destroy(); delete state.charts[key]; } };

/* Latest exam = newest by date; falls back to the last one returned */
const pickLatestExam = (exams) => {
  if (!exams.length) return null;
  const dated = exams.filter(e => e.createdAt || e.date);
  if (dated.length) {
    return [...dated].sort((a, b) =>
      new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt))[0];
  }
  return exams[exams.length - 1];
};

/* ══════════════════════════════════════════════════════════
   WELCOME + TERM BADGE
══════════════════════════════════════════════════════════ */
const initWelcome = () => {
  const first = currentUser?.fullName?.split(' ')[0] || 'there';
  const school = Auth.getSchool() || {};
  const name = school.schoolName || school.name || 'your school';
  setText('welcomeTitle', `Welcome back, ${first}`);
  setText('welcomeSub', `Here is a summary of ${name} today.`);
  setText('heroSchool', name);
  setText('sidebarSchool', name);
  setText('todayDate', new Date().toLocaleDateString('en-KE',
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
};

const initTermBadge = () => {
  const ex = state.latestExam;
  const year = ex?.year
    || (ex && (ex.date || ex.createdAt) ? new Date(ex.date || ex.createdAt).getFullYear() : null)
    || new Date().getFullYear();
  const label = ex?.term ? `Term ${ex.term} • ${year}` : String(year);
  setText('currentTerm', label); setText('heroTerm', label);
};

/* ══════════════════════════════════════════════════════════
   KPI CARDS
══════════════════════════════════════════════════════════ */
const setTrend = (id, d, suffix = '%') => {
  const t = $(id);
  if (!t) return;
  if (d === null || !isFinite(d)) { t.textContent = ''; return; }
  t.className = 'kpi-trend ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
  t.innerHTML = `<i class="fas fa-arrow-trend-${d >= 0 ? 'up' : 'down'}"></i> ${d > 0 ? '+' : ''}${d.toFixed(1)}${suffix}`;
};

const initKPIs = (stats, trend, extra = {}) => {
  stats = stats || {};
  const avg  = num(stats.latestStats?.avg);
  const pass = num(stats.latestStats?.passRate);
  const classes = num(stats.totalClasses) ?? (state.classes.length || null);

  animateValue($('kpiStudents'), num(stats.totalStudents) ?? num(extra.total), 1000);
  animateValue($('kpiClasses'),  classes, 1000);
  animateValue($('kpiAverage'),  avg,  1000, '%');
  animateValue($('kpiPassRate'), pass, 1000, '%');
  animateValue($('kpiActive'),   num(extra.active), 1000);

  setText('kpiStudentsSub', 'Enrolled learners');
  setText('kpiClassesSub',  classes !== null ? 'Across all grades' : '');
  setText('kpiAverageSub',  state.latestExam ? `${state.latestExam.name}` : 'Latest exam result');
  setText('kpiPassSub',     `Learners at or above ${PASS_MARK}%`);
  setText('kpiActiveSub',   num(extra.inactive) ? `${extra.inactive} inactive` : 'Currently enrolled');

  /* Teachers: administrators only (the /users endpoint is admin-only) */
  const tc = $('kpiTeachersCard');
  if (extra.teachers === null || extra.teachers === undefined) { if (tc) tc.hidden = true; }
  else {
    if (tc) tc.hidden = false;
    animateValue($('kpiTeachers'), extra.teachers, 1000);
    setText('kpiTeachersSub', 'Active teaching staff');
  }

  /* only the average has real history, so it is the only trend shown */
  const pts = (trend || []).filter(p => num(p.avg) !== null);
  setTrend('kpiAverageTrend', pts.length >= 2 ? pts[pts.length - 1].avg - pts[pts.length - 2].avg : null);
  setTrend('kpiStudentsTrend', null); setTrend('kpiPassTrend', null);
};

/* ══════════════════════════════════════════════════════════
   TREND   → GET /analytics/trend[?classId=]   { trend:[{label,avg}] }
══════════════════════════════════════════════════════════ */
const drawTrend = (key, canvasId, trend, band, emptyText) => {
  const canvas = $(canvasId);
  if (!canvas) return;
  if (!trend.length) {
    killChart(key);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '13px DM Sans, sans-serif'; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
    ctx.fillText(emptyText, canvas.width / 2, canvas.height / 2);
    return;
  }
  makeChart(key, canvas, LevelCharts.config(trend.map(t => ({ label: t.label, avg: t.avg })), band,
    { titles: trend.map(t => t.label) }));
};

/* Junior (Grades 7-9) and Primary (Grades 1-6) are drawn as separate bar charts. */
const initTrendCharts = (parts) => {
  hide(document.querySelector('.dash-chart-legend'));
  const jBlock = $('trendJuniorBlock'), pBlock = $('trendPrimaryBlock');
  const showJ = parts.junior !== null, showP = parts.primary !== null && parts.primary.length > 0;
  if (jBlock) jBlock.hidden = !showJ;
  if (pBlock) pBlock.hidden = !showP;
  if (showJ) drawTrend('trend', 'performanceTrendChart', parts.junior, 'junior', 'No exam results yet');
  else killChart('trend');
  if (showP) drawTrend('trendPrimary', 'performanceTrendChartPrimary', parts.primary, 'primary', 'No exam results yet');
  else killChart('trendPrimary');
};

/* ══════════════════════════════════════════════════════════
   SUBJECTS → GET /analytics/subject-performance?classId=&examId=
              { performance:[{code, subjectName, avg}] }
══════════════════════════════════════════════════════════ */
const barColour = (v) => v >= 75 ? '#1a5276' : v >= 58 ? '#2980b9' : v >= PASS_MARK ? '#e67e22' : '#e74c3c';

const loadSubjectChart = async (classId) => {
  const canvas = $('subjectPerfChart');
  if (!canvas) return;
  if (!classId || !state.latestExam) { killChart('subject'); return; }

  const data = await get(`/analytics/subject-performance?classId=${classId}&examId=${state.latestExam._id}`);
  const perf = data?.performance || [];
  if (!perf.length) { killChart('subject'); return; }

  const cls  = state.classes.find(c => c._id === classId);
  const band = LevelCharts.bandOfGrade(cls ? cls.grade : 7);
  makeChart('subject', canvas, LevelCharts.config(
    perf.map(x => ({ label: x.code, avg: x.avg })), band,
    { horizontal: true, titles: perf.map(x => x.subjectName) }));
};

/* ══════════════════════════════════════════════════════════
   GRADES → GET /analytics/grade-distribution?examId=   { dist:{EE1:n..}, total }
══════════════════════════════════════════════════════════ */
const GRADE_COLOURS = {
  EE1:'#1e8449', EE2:'#27ae60', ME1:'#1a6fa8', ME2:'#2980b9',
  AE1:'#d68910', AE2:'#ca6f1e', BE1:'#c0392b', BE2:'#922b21',
};

const initGradeChart = (data) => {
  const canvas = $('gradeDistChart');
  const legend = $('gradeDistLegend');
  if (!canvas) return;

  const dist = data?.dist || {};
  const grades = Object.keys(dist);
  const counts = Object.values(dist);
  const total  = data?.total ?? counts.reduce((a, b) => a + b, 0);

  if (!grades.length || !total) { killChart('grades'); emptyState(legend, 'No graded results yet', 'fa-chart-pie', { href: 'marks.html', label: 'Enter marks' }); return; }

  makeChart('grades', canvas, {
    type: 'doughnut',
    data: { labels: grades, datasets: [{ data: counts, backgroundColor: grades.map(g => GRADE_COLOURS[g]),
      borderColor: '#fff', borderWidth: 2, hoverOffset: 6 }] },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '68%',
      plugins: { legend: { display: false },
        tooltip: { backgroundColor: '#0a2540',
          callbacks: { label: c => ` ${c.label}: ${c.parsed} learners (${Math.round(c.parsed / total * 100)}%)` } } },
    },
  });

  legend.innerHTML = grades.map((g, i) => `
    <div class="legend-row">
      <span class="legend-dot" style="background:${GRADE_COLOURS[g]};"></span>
      <span>${g}</span><b>${counts[i]}</b><em>${Math.round(counts[i] / total * 100)}%</em>
    </div>`).join('');
};

/* ══════════════════════════════════════════════════════════
   AT RISK → GET /analytics/at-risk?examId=   { atRisk:[{fullName, className, avg}] }
══════════════════════════════════════════════════════════ */
const initNeedsAttention = (atRisk) => {
  const el = $('needsAttentionList');
  setText('alertCount', atRisk.length);
  if (!el) return;
  if (!atRisk.length) return emptyState(el, `No learners below ${PASS_MARK}%`, 'fa-circle-check');
  el.innerHTML = atRisk.slice(0, 5).map(s => `
    <div class="li">
      <span class="person-av">${esc(getInitials(s.fullName))}</span>
      <div class="li-main"><div class="li-title">${esc(s.fullName)}</div><div class="li-text">${esc(s.className)}</div></div>
      <div class="li-end">${num(s.avg) !== null ? (+s.avg).toFixed(1) + '%' : '--'}</div>
    </div>`).join('');
};

/* ══════════════════════════════════════════════════════════
   FILTERS
══════════════════════════════════════════════════════════ */
const fillClassFilters = () => {
  const opts = state.classes.map(c => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('');
  const trendSel = $('trendClassFilter');
  const subjSel  = $('subjectClassFilter');
  if (trendSel) trendSel.innerHTML = '<option value="all">All Classes</option>' + opts;
  if (subjSel)  subjSel.innerHTML  = opts;            // subjects need a specific class
};

const loadTrend = async (classId = 'all') => {
  let parts;
  if (classId !== 'all') {
    /* one class chosen: show it in its own band's chart */
    const cls  = state.classes.find(c => c._id === classId);
    const band = LevelCharts.bandOfGrade(cls ? cls.grade : 7);
    const data = await get(`/analytics/trend?classId=${classId}`);
    const trend = data?.trend || [];
    parts = band === 'primary' ? { junior: null, primary: trend } : { junior: trend, primary: null };
    if (band === 'primary') { parts.junior = null; }
  } else {
    const [j, p] = await Promise.all([get('/analytics/trend?level=junior'), get('/analytics/trend?level=primary')]);
    if (j && j.level === undefined) {
      /* older server without the split: show everything as one chart */
      parts = { junior: j.trend || [], primary: null };
    } else {
      parts = { junior: j?.trend || [], primary: p?.trend || [] };
    }
  }
  initTrendCharts(parts);
  const main = (parts.junior && parts.junior.length >= (parts.primary || []).length) ? parts.junior : (parts.primary || []);
  return main;
};

$('trendClassFilter')?.addEventListener('change', (e) => loadTrend(e.target.value));
$('subjectClassFilter')?.addEventListener('change', (e) => loadSubjectChart(e.target.value));

/* ══════════════════════════════════════════════════════════
   NEWEST LEARNERS + GENDER → GET /students?sort=newest&limit=6  { students, stats }
══════════════════════════════════════════════════════════ */
const initGenderChart = (st) => {
  const canvas = $('genderChart'), legend = $('genderLegend');
  if (!canvas) return;
  const male = num(st?.male) || 0, female = num(st?.female) || 0, total = male + female;
  if (!total) { killChart('gender'); emptyState(legend, 'No learners enrolled yet', 'fa-user-graduate', { href: 'students.html', label: 'Add a learner' }); return; }
  makeChart('gender', canvas, {
    type: 'doughnut',
    data: { labels: ['Boys', 'Girls'], datasets: [{ data: [male, female], backgroundColor: ['#0A1931', '#A51C30'], borderColor: '#fff', borderWidth: 3, hoverOffset: 6 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '70%',
      plugins: { legend: { display: false }, tooltip: { backgroundColor: '#0A1931',
        callbacks: { label: c => ` ${c.label}: ${c.parsed} (${Math.round(c.parsed / total * 100)}%)` } } } },
  });
  legend.innerHTML = [['Boys', male, '#0A1931'], ['Girls', female, '#A51C30']].map(([n, v, c]) => `
    <div class="legend-row"><span class="legend-dot" style="background:${c}"></span><span>${n}</span><b>${v}</b><em>${Math.round(v / total * 100)}%</em></div>`).join('');
};

const renderLearners = (students) => {
  const body = $('learnersBody');
  if (!body) return;
  if (!students.length) {
    body.innerHTML = `<tr><td colspan="4" style="padding:0">${'<div></div>'}</td></tr>`;
    emptyState(body.querySelector('div'), 'No learners have been added yet.', 'fa-user-graduate', { href: 'students.html', label: 'Add a learner' });
    return;
  }
  body.innerHTML = students.map(s => `
    <tr>
      <td><div class="person"><span class="person-av">${esc(getInitials(s.fullName))}</span>
        <div style="min-width:0"><div class="person-name">${esc(s.fullName)}</div>
        <div class="person-sub">${esc(s.admissionNo || '')}</div></div></div></td>
      <td>${esc(s.class?.name || '—')}</td>
      <td>${s.gender === 'male' ? 'Boy' : s.gender === 'female' ? 'Girl' : '—'}</td>
      <td><span class="badge ${s.isActive === false ? 'inactive' : 'active'}">${s.isActive === false ? 'Inactive' : 'Active'}</span></td>
    </tr>`).join('');
};

const learnersLoading = () => {
  const body = $('learnersBody');
  if (body) body.innerHTML = `<tr><td colspan="4" style="padding:0">${skeletonRows(5)}</td></tr>`;
};
const learnersError = () => {
  const body = $('learnersBody');
  if (!body) return;
  body.innerHTML = '<tr><td colspan="4" style="padding:0"><div></div></td></tr>';
  errorState(body.querySelector('div'), 'Could not load learners.', 'learnersRetry');
  $('learnersRetry')?.addEventListener('click', loadLearners);
};

const loadLearners = async () => {
  learnersLoading();
  const data = await get('/students?sort=newest&limit=6');
  if (!data) { learnersError(); initGenderChart(null); return null; }
  renderLearners(data.students || []);
  initGenderChart(data.stats);
  return data.stats || {};
};

/* ══════════════════════════════════════════════════════════
   ANNOUNCEMENTS → GET /notices/announcements   (also feeds the bell)
══════════════════════════════════════════════════════════ */
const LEVEL_ICON = { info: 'fa-circle-info', warning: 'fa-triangle-exclamation', urgent: 'fa-bullhorn' };
const loadAnnouncements = async () => {
  const el = $('announceList');
  if (el) el.innerHTML = skeletonRows(2);
  const data = await get('/notices/announcements');
  if (!data) { errorState(el, 'Could not load announcements.', 'annRetry'); $('annRetry')?.addEventListener('click', loadAnnouncements); return; }
  const list = data.announcements || [];
  const badge = $('notifBadge');
  if (badge) { badge.textContent = list.length; badge.hidden = !list.length; }
  if (!list.length) {
    emptyState(el, 'No announcements right now.', 'fa-bell-slash');
    return;
  }
  const date = (d) => d ? new Date(d).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' }) : '';
  el.innerHTML = list.slice(0, 3).map(a => `
    <div class="li"><span class="li-ic ${esc(a.level || 'info')}"><i class="fas ${LEVEL_ICON[a.level] || LEVEL_ICON.info}"></i></span>
      <div class="li-main"><div class="li-title">${esc(a.title)}</div><div class="li-text">${esc(a.message)}</div>
      <div class="li-text" style="font-size:.7rem">${date(a.createdAt)}</div></div></div>`).join('');
  const nl = $('notifList');
  if (nl) nl.innerHTML = list.map(a => `<div class="notif-item"><strong>${esc(a.title)}</strong><span>${esc(a.message)}</span></div>`).join('');
};

const notifBtn = $('notifBtn'), notifMenu = $('notifMenu');
notifBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = notifMenu.hidden;
  notifMenu.hidden = !open;
  notifBtn.setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', (e) => { if (notifMenu && !notifMenu.hidden && !$('notifWrap').contains(e.target)) { notifMenu.hidden = true; notifBtn.setAttribute('aria-expanded', 'false'); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && notifMenu) notifMenu.hidden = true; });

$('topSearch')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('topSearchInput').value.trim();
  location.href = 'students.html' + (q ? '?search=' + encodeURIComponent(q) : '');
});

/* ══════════════════════════════════════════════════════════
   BANNER (error / slow)
══════════════════════════════════════════════════════════ */
const showBanner = (title, text, info) => {
  const b = $('dashError'); if (!b) return;
  setText('dashErrorTitle', title); setText('dashErrorText', ' ' + text);
  b.classList.toggle('is-info', !!info);
  b.hidden = false;
};
const hideBanner = () => { const b = $('dashError'); if (b) b.hidden = true; };

/* ══════════════════════════════════════════════════════════
   LOAD EVERYTHING
══════════════════════════════════════════════════════════ */
let loadSeq = 0;
const loadDashboard = async () => {
  const seq = ++loadSeq;
  hideBanner();
  $('kpiGrid')?.classList.add('is-loading');
  chartLoading(true);
  /* never stay on "loading": tell the person if it is slow (a sleeping server can take ~40 s) */
  const slow = setTimeout(() => showBanner('Still working…', 'The server is waking up, this can take up to a minute.', true), 12000);

  try {
    /* independent requests start together */
    const trendP = loadTrend('all');
    const learnersP = loadLearners();
    const annP = loadAnnouncements();
    const teachersP = currentUser?.role === 'admin' ? get('/users') : Promise.resolve(null);
    const [ov, classData, examData] = await Promise.all([
      get('/analytics/overview'), get('/classes'), get('/exams'),
    ]);

    state.classes = classData?.classes || [];
    state.exams   = examData?.exams || [];
    state.latestExam = pickLatestExam(state.exams);
    fillClassFilters();
    initTermBadge();

    const examId = state.latestExam?._id;
    const firstClass = state.classes[0]?._id;

    const [trend, grades, risk, stu, users] = await Promise.all([
      trendP,
      examId ? get(`/analytics/grade-distribution?examId=${examId}`) : null,
      examId ? get(`/analytics/at-risk?examId=${examId}`) : null,
      learnersP, teachersP, annP,
    ]);
    if (seq !== loadSeq) return;

    const atRisk = risk?.atRisk || [];
    const teachers = users ? (users.users || []).filter(u => u.role === 'teacher' && u.isActive !== false).length : null;
    initKPIs(ov?.stats, trend, { total: stu?.total, active: stu?.active, inactive: stu?.inactive, teachers });
    initGradeChart(grades);
    initNeedsAttention(atRisk);
    await loadSubjectChart(firstClass);
    setText('subjectChartSub', state.latestExam ? state.latestExam.name : 'Level reached in each learning area');

    if (!ov && !classData && !examData) {
      showBanner('We could not load your dashboard.', 'Check your connection and try again.');
    }
  } catch (e) {
    console.error('Dashboard failed', e);
    showBanner('Something went wrong.', 'Please try again.');
  } finally {
    clearTimeout(slow);
    if (seq === loadSeq) {
      /* the "waking up" notice goes away once data arrived */
      const b = $('dashError');
      if (b && b.classList.contains('is-info')) b.hidden = true;
      $('kpiGrid')?.classList.remove('is-loading');
      chartLoading(false);
    }
  }
};

const runLoad = async (btn) => {
  setBusy(btn, true);
  await loadDashboard();
  setBusy(btn, false);
};

$('refreshBtn')?.addEventListener('click', async () => {
  await runLoad($('refreshBtn'));
  if ($('dashError')?.hidden) showToast('Dashboard refreshed', 'success');
});
$('dashRetry')?.addEventListener('click', () => runLoad($('dashRetry')));

initWelcome();
loadDashboard();
