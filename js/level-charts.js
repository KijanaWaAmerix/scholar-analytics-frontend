/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — performance-level bar charts
   Used by the Dashboard and the Analytics page.
   • Every bar reaches the PERFORMANCE LEVEL of its average (e.g. an average of 62% is ME1, so the bar stops at ME1).
   • Junior School (Grades 7-9) uses the 8 KJSEA levels; Primary (Grades 1-6) uses the 4 levels EE, ME, AE, BE.
   • The scales are the same ones used for results and report cards.
═══════════════════════════════════════════════════════════ */
(function () {
  /* lowest first: the bar height is the position in this list (1 = lowest level) */
  const JUNIOR = [
    { code: 'BE2', min: 1,  colour: '#922b21' },
    { code: 'BE1', min: 11, colour: '#c0392b' },
    { code: 'AE2', min: 21, colour: '#ca6f1e' },
    { code: 'AE1', min: 31, colour: '#d68910' },
    { code: 'ME2', min: 41, colour: '#2980b9' },
    { code: 'ME1', min: 58, colour: '#1a6fa8' },
    { code: 'EE2', min: 75, colour: '#27ae60' },
    { code: 'EE1', min: 90, colour: '#1e8449' },
  ];
  const PRIMARY = [
    { code: 'BE', min: 0,  colour: '#c0392b' },
    { code: 'AE', min: 21, colour: '#d68910' },
    { code: 'ME', min: 41, colour: '#2980b9' },
    { code: 'EE', min: 75, colour: '#1e8449' },
  ];

  const bandOfGrade = (g) => (Number(g) <= 6 ? 'primary' : 'junior');
  const scale = (band) => (band === 'primary' ? PRIMARY : JUNIOR);

  /* → { rank, code, colour }; rank 0 = no result yet */
  const levelFor = (avg, band) => {
    const v = Number(avg);
    if (!isFinite(v) || v <= 0) return { rank: 0, code: '', colour: '#cbd5e1' };
    const r = Math.round(v);
    const s = scale(band);
    let rank = 0;
    s.forEach((l, i) => { if (r >= l.min) rank = i + 1; });
    if (!rank) rank = 1;
    return { rank, code: s[rank - 1].code, colour: s[rank - 1].colour };
  };

  /* writes the level code (ME1, EE2 …) above every bar */
  const topLabels = {
    id: 'levelTopLabels',
    afterDatasetsDraw(chart, _a, opts) {
      const meta = chart.getDatasetMeta(0);
      const codes = (opts && opts.codes) || [];
      const ctx = chart.ctx;
      ctx.save();
      ctx.font = '700 11px DM Sans, sans-serif';
      ctx.fillStyle = '#334155';
      const horizontal = chart.options.indexAxis === 'y';
      ctx.textAlign = horizontal ? 'left' : 'center';
      ctx.textBaseline = horizontal ? 'middle' : 'bottom';
      meta.data.forEach((bar, i) => {
        if (!codes[i]) return;
        if (horizontal) ctx.fillText(codes[i], bar.x + 5, bar.y);
        else ctx.fillText(codes[i], bar.x, bar.y - 4);
      });
      ctx.restore();
    },
  };

  /* items: [{ label, avg, extra? }]  → a Chart.js config */
  function config(items, band, opts = {}) {
    const s = scale(band);
    const lv = items.map(i => levelFor(i.avg, band));
    const horizontal = !!opts.horizontal;
    const levelAxis = {
      min: 0, max: s.length,
      ticks: {
        stepSize: 1, font: { size: 11 }, color: '#718096',
        callback: (v) => (v >= 1 && v <= s.length ? s[v - 1].code : ''),
      },
      grid: { color: 'rgba(209,220,235,0.5)' },
      title: { display: true, text: 'Performance level', color: '#718096', font: { size: 11 } },
    };
    const catAxis = { grid: { display: false }, ticks: { font: { size: 11 }, color: '#4a5568' } };
    return {
      type: 'bar',
      data: {
        labels: items.map(i => i.label),
        datasets: [{
          label: 'Performance level',
          data: lv.map(l => l.rank),
          backgroundColor: lv.map(l => l.colour),
          borderRadius: 6, borderSkipped: false, maxBarThickness: 56,
        }],
      },
      plugins: [topLabels],
      options: {
        indexAxis: horizontal ? 'y' : 'x',
        responsive: true, maintainAspectRatio: false,
        layout: { padding: horizontal ? { right: 30 } : { top: 18 } },
        plugins: {
          legend: { display: false },
          levelTopLabels: { codes: lv.map(l => l.code) },
          tooltip: {
            backgroundColor: '#0a2540',
            callbacks: {
              title: (c) => (opts.titles && opts.titles[c[0].dataIndex]) || c[0].label,
              label: (c) => {
                const i = c.dataIndex;
                const out = [` Average: ${items[i].avg}%`, ` Level: ${lv[i].code || 'no marks yet'}`];
                if (items[i].extra) out.push(' ' + items[i].extra);
                return out;
              },
            },
          },
        },
        scales: horizontal ? { x: levelAxis, y: catAxis } : { x: catAxis, y: levelAxis },
      },
    };
  }

  window.LevelCharts = { bandOfGrade, levelFor, config, JUNIOR, PRIMARY };
})();
