/* ═══════════════════════════════════════════════════════════
   SCHOLAR ANALYTICS — Library lists (print, PDF, CSV)
   Used by the teacher page and the librarian desk.
   A list comes from POST .../batches/:id/snapshot, which also saves
   the soft copy in Backblaze B2 so it can be opened again any time.
═══════════════════════════════════════════════════════════ */

const LibraryPrint = (() => {
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const STATUS = { out: 'With learner', pending: 'Sent back, to be checked', returned: 'Returned' };

  const spec = (snap) => {
    const lost = snap.kind === 'lost';
    const s = snap.summary || {};
    const school = (Auth.getSchool && Auth.getSchool()) || {};
    return {
      orientation: 'portrait',
      title: lost ? 'BOOKS NOT RETURNED' : 'BOOKS ISSUED',
      subtitle: `${snap.className} – ${snap.subjectName}`,
      meta: [
        [['SCHOOL', school.name || ''], ['BOOK', snap.title]],
        [['BOOKS ISSUED', String(s.issued ?? '')], ['GIVEN OUT', `${s.given ?? 0} books, ${s.learners ?? 0} learners`]],
        [['DATE', day(snap.createdOn)], [lost ? 'NOT RETURNED' : 'RETURNED', String(lost ? (s.notReturned ?? snap.rows.length) : (s.returned ?? 0))]],
      ],
      columns: [
        { header: 'No.',          width: 7 },
        { header: 'Book number',  width: 22 },
        { header: 'Learner',      width: 41 },
        { header: 'Given',        width: 14 },
        { header: lost ? 'Status' : 'Status', width: 16 },
      ],
      rows: snap.rows.map((r, i) => [String(i + 1), r.code, r.studentName, day(r.givenOn), STATUS[r.status] || r.status]),
      font: 'times',
      fillPages: true,
    };
  };

  const name = (snap) => DocExport.safeName(`${snap.kind === 'lost' ? 'Not-returned' : 'Books-issued'}-${snap.className}-${snap.subjectName}-${snap.title}`);

  const pdf   = (snap) => DocExport.downloadPdf([spec(snap)], name(snap));
  const print = (snap) => DocExport.printPdf([spec(snap)]);

  const csv = (snap) => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['No.', 'Book number', 'Learner', 'Given', 'Status'].map(q).join(',')]
      .concat(snap.rows.map((r, i) => [i + 1, r.code, r.studentName, day(r.givenOn), STATUS[r.status] || r.status].map(q).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name(snap)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return { pdf, print, csv, day };
})();
