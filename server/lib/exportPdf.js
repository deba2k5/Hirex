// "Download my data" as a readable PDF: the same records as the JSON export, laid out for a person to read.
// Long items (code, chats) are shortened here; the JSON export is the complete, machine-readable copy.
import PDFDocument from 'pdfkit';

const INK = '#111418';
const MUTED = '#6b7078';
const RULE = '#d9dce1';
const ACCENT = '#5b7a00';
const MAX_CODE_LINES = 200;
const MAX_TEXT = 4000;

const SECTION_NAMES = {
  english: 'English communication', aptitude: 'Aptitude', aiTechnical: 'AI technical', coding1: 'Coding I', coding2: 'Coding II',
  technical_interview: 'Technical interview', hr: 'HR interview', scheduled: 'Scheduled exam',
};
const NOTICE_NAMES = { camera: 'Camera and screen during exams', microphone: 'Microphone for spoken answers', recording: 'Saving spoken and video answers', face_enrollment: 'Face enrollment' };
const FLAG_REVIEW = { dismissed: 'dismissed by a reviewer', upheld: 'upheld by a reviewer', confirmed: 'upheld by a reviewer' };

/** The built-in PDF fonts cover Latin-1 and common punctuation; anything else shows as "?" (the JSON keeps it). */
const clean = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[^\t\n\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g, '?');
const clip = (v, n = MAX_TEXT) => { const s = clean(v); return s.length > n ? `${s.slice(0, n)}… (shortened; the JSON download has it all)` : s; };
const when = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  return Number.isNaN(+x) ? '—' : `${x.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
};
const bytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n ?? 0) / 1024))} KB`);
const sectionName = (s) => SECTION_NAMES[s] ?? (s ? String(s) : 'Full assessment');
const firstLine = (s) => clean(s).split('\n')[0].slice(0, 160);

function sessionScore(s) {
  for (const k of ['overallPct', 'scheduledPct', s.section ? `${s.section}Pct` : null]) if (k && typeof s[k] === 'number') return `${Math.round(s[k])}%`;
  return null;
}

/** Builds the PDF and resolves with its bytes. `questions` maps question id → { prompt, round, category }. */
export function exportPdf(bundle, { questions = new Map() } = {}) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 64, left: 54, right: 54 }, bufferPages: true, info: { Title: 'Your Hirex data', Author: 'Hirex', Subject: 'Data export' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });

  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;
  const room = (h) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage(); };

  const h1 = (text) => { doc.font('Helvetica-Bold').fontSize(22).fillColor(INK).text(clean(text), left, doc.y); };
  const h2 = (text, note) => {
    room(70);
    doc.moveDown(1.1);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(clean(text), left);
    const y = doc.y + 3;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.y = y + 7;
    if (note) doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(clean(note), left, doc.y, { width }).moveDown(0.4);
  };
  const h3 = (text, meta) => {
    room(44);
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text(clean(text), left, doc.y, { width });
    if (meta) doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(clean(meta), left, doc.y + 1, { width });
    doc.moveDown(0.25);
  };
  const para = (text, { color = INK, size = 9.5, indent = 0 } = {}) => {
    room(16);
    doc.font('Helvetica').fontSize(size).fillColor(color).text(clip(text), left + indent, doc.y, { width: width - indent });
  };
  const empty = (text) => para(text, { color: MUTED, size: 9 });
  const field = (label, value, { labelWidth = 130 } = {}) => {
    const v = clean(value ?? '—') || '—';
    doc.font('Helvetica').fontSize(9.5);
    const h = Math.max(doc.heightOfString(v, { width: width - labelWidth }), 12);
    room(h + 3);
    const y = doc.y;
    doc.fillColor(MUTED).text(clean(label), left, y, { width: labelWidth - 8 });
    doc.fillColor(INK).text(v, left + labelWidth, y, { width: width - labelWidth });
    doc.y = Math.max(doc.y, y + h) + 3;
  };
  const code = (src, lang) => {
    const lines = clean(src).split('\n');
    const shown = lines.slice(0, MAX_CODE_LINES).map((l) => l.replace(/\t/g, '    ')).join('\n') || ' ';
    doc.font('Courier').fontSize(8);
    // Code may run over several pages: draw the box per page slice.
    let remaining = shown;
    let first = true;
    while (remaining) {
      room(40);
      const avail = doc.page.height - doc.page.margins.bottom - doc.y - 12;
      let part = remaining;
      if (doc.heightOfString(part, { width: width - 16 }) > avail) {
        const ls = remaining.split('\n');
        let n = ls.length;
        while (n > 1 && doc.heightOfString(ls.slice(0, n).join('\n'), { width: width - 16 }) > avail) n = Math.floor(n * 0.8);
        part = ls.slice(0, n).join('\n');
        remaining = ls.slice(n).join('\n');
      } else remaining = '';
      const y = doc.y;
      const ph = doc.heightOfString(part, { width: width - 16 }) + 12;
      doc.rect(left, y, width, ph).fillColor('#f4f5f7').fill();
      if (first && lang) doc.font('Helvetica-Bold').fontSize(7).fillColor(ACCENT).text(clean(lang).toUpperCase(), left + width - 90, y + 4, { width: 84, align: 'right' });
      doc.font('Courier').fontSize(8).fillColor(INK).text(part, left + 8, y + 6, { width: width - 16 });
      doc.y = y + ph + 4;
      first = false;
      if (remaining) doc.addPage();
    }
    if (lines.length > MAX_CODE_LINES) para(`… ${lines.length - MAX_CODE_LINES} more lines in the JSON download.`, { color: MUTED, size: 8.5 });
  };
  const q = (id) => questions.get(String(id));

  /* ---------------------------------------------------------------- cover */
  doc.rect(0, 0, doc.page.width, 6).fillColor(ACCENT).fill();
  doc.y = doc.page.margins.top;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(ACCENT).text('HIREX', left, doc.y, { characterSpacing: 2 });
  doc.moveDown(0.6);
  h1('Your data');
  doc.font('Helvetica').fontSize(9.5).fillColor(MUTED)
    .text(`Exported ${when(bundle.exportedAt)}. Everything Hirex stores about your account, in readable form. The JSON download under "Your data" has the same records in full, including recordings and snapshots to download.`, left, doc.y + 4, { width });

  const a = bundle.account ?? {};
  h2('Account');
  field('Name', a.displayName);
  field('Email', a.email);
  field('Role', a.role);
  if (a.department) field('Department', a.department);
  if (a.enrollmentNo) field('Enrollment no.', a.enrollmentNo);
  if (a.year) field('Year', a.year);
  field('Account created', when(a.createdAt));
  field('Signed in with', a.auth0Sub ? 'Auth0' : a.googleId ? 'Google' : 'Email and password');

  h2('Permissions you gave', 'Each choice is recorded with the version of the notice you were shown.');
  if (!bundle.consent?.length) empty('You have not been asked for any permission yet.');
  for (const c of bundle.consent ?? []) field(NOTICE_NAMES[c.notice] ?? c.notice ?? 'Notice', `${c.choice ?? '—'} · ${when(c.at ?? c.createdAt)} · notice version ${c.version ?? '?'}`, { labelWidth: 190 });

  h2('Face description');
  if (bundle.face?.stored) {
    field('Stored', `Yes, since ${when(bundle.face.createdAt)}`);
    para('A list of 128 numbers that describes your face, not a photo. The numbers are in the JSON download.', { color: MUTED, size: 9 });
  } else empty('None stored.');

  /* ---------------------------------------------------------------- attempts */
  const bySession = (rows) => { const m = new Map(); for (const r of rows ?? []) { const k = String(r.sessionId); m.set(k, [...(m.get(k) ?? []), r]); } return m; };
  const answers = bySession(bundle.answers);
  const subs = bySession(bundle.codeSubmissions);
  const flags = bySession(bundle.proctoringFlags);
  const voice = bySession(bundle.voiceAnswers);
  const edits = bySession(bundle.codeEditHistory);
  const chats = bySession(bundle.assistantChats);

  h2('Exam attempts', `${bundle.sessions?.length ?? 0} attempt${bundle.sessions?.length === 1 ? '' : 's'}.`);
  if (!bundle.sessions?.length) empty('No attempts yet.');
  for (const s of bundle.sessions ?? []) {
    const id = String(s._id);
    const score = sessionScore(s);
    h3(`${s.examTitle ? clean(s.examTitle) : sectionName(s.section)}`, [s.status?.replace(/_/g, ' '), `started ${when(s.startedAt ?? s.createdAt)}`, s.endedAt ? `ended ${when(s.endedAt)}` : null, score ? `score ${score}` : null].filter(Boolean).join(' · '));

    const rs = answers.get(id) ?? [];
    if (rs.length) {
      para(`Answers (${rs.length})`, { size: 9, color: MUTED });
      rs.forEach((r, i) => {
        const question = q(r.questionId);
        room(30);
        doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(`${i + 1}. ${question ? firstLine(question.prompt) : 'Question'}`, left + 8, doc.y + 2, { width: width - 8 });
        const pts = typeof r.review?.score === 'number' ? r.review.score : r.score;
        para(`${r.answer === undefined || r.answer === null || r.answer === '' ? '(no answer)' : typeof r.answer === 'string' ? r.answer : JSON.stringify(r.answer)}${typeof pts === 'number' ? `   [${pts} pts]` : ''}`, { size: 9, indent: 16 });
      });
    }
    for (const v of voice.get(id) ?? []) {
      const question = q(v.questionId);
      room(30);
      doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(`Spoken answer${question ? `: ${firstLine(question.prompt)}` : ''}`, left + 8, doc.y + 2, { width: width - 8 });
      para(v.transcript ? `“${v.transcript}”` : '(no transcript)', { size: 9, indent: 16 });
      if (typeof v.aiScore === 'number' || v.feedback) para(`AI grade ${v.aiScore ?? '—'}/10${v.feedback ? ` · ${v.feedback}` : ''}`, { size: 8.5, indent: 16, color: MUTED });
    }
    for (const c of subs.get(id) ?? []) {
      const question = q(c.questionId);
      room(60);
      doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(`Code: ${question ? firstLine(question.prompt) : 'coding question'}`, left + 8, doc.y + 4, { width: width - 8 });
      para(`${c.language ?? ''} · ${typeof c.total === 'number' && c.total ? `${c.passed}/${c.total} tests passed` : 'not judged'} · submitted ${when(c.createdAt)}`, { size: 8.5, color: MUTED, indent: 16 });
      code(c.code, c.language);
    }
    const ed = edits.get(id) ?? [];
    if (ed.length) {
      const n = ed.reduce((t, e) => t + (e.events?.length ?? 0), 0);
      para(`Code edit history: ${n} recorded edit${n === 1 ? '' : 's'} in ${ed.length} part${ed.length === 1 ? '' : 's'} (the edits themselves are in the JSON download).`, { size: 9, color: MUTED });
    }
    for (const ch of chats.get(id) ?? []) {
      para(`Assistant chat (${ch.messages?.length ?? 0} messages)`, { size: 9, color: MUTED });
      for (const m of ch.messages ?? []) para(`${m.role === 'user' ? 'You' : 'Assistant'}: ${m.content}`, { size: 9, indent: 16 });
    }
    const fl = flags.get(id) ?? [];
    if (fl.length) {
      para(`Proctoring flags (${fl.length})`, { size: 9, color: MUTED });
      for (const f of fl) {
        para(`• ${when(f.createdAt)} · ${clean(f.severity ?? '')} · ${f.message ?? f.type}${f.review?.status ? ` · ${FLAG_REVIEW[f.review.status] ?? f.review.status}` : ''}`, { size: 9, indent: 12 });
        if (f.explanation?.text ?? (typeof f.explanation === 'string' ? f.explanation : null)) para(`Your explanation: ${f.explanation?.text ?? f.explanation}`, { size: 8.5, indent: 24, color: MUTED });
      }
    }
    if (!rs.length && !(voice.get(id) ?? []).length && !(subs.get(id) ?? []).length && !fl.length) empty('No answers recorded in this attempt.');
  }

  /* ---------------------------------------------------------------- other records */
  h2('CVs');
  if (!bundle.cvs?.length) empty('None uploaded.');
  for (const c of bundle.cvs ?? []) {
    field('File', c.fileName ?? '(generated)');
    if (c.profile?.skills?.length || c.skills?.length) field('Skills', (c.profile?.skills ?? c.skills).join(', '));
    field('Saved', when(c.updatedAt ?? c.createdAt));
  }

  h2('Assistive technology');
  if (!bundle.assistiveTechnologyEvents?.length) empty('None recorded.');
  for (const e of bundle.assistiveTechnologyEvents ?? []) field(when(e.createdAt), `${e.kind ?? e.type ?? 'event'}${e.exempt ? ' (exempt)' : ''}`);

  h2('Face checks');
  if (!bundle.faceChecks?.length) empty('None.');
  else field('Checks before exams', `${bundle.faceChecks.length} (${bundle.faceChecks.filter((f) => f.ok || f.passed || f.status === 'passed').length} passed)`);

  h2('Review requests');
  if (!bundle.reviewRequests?.length) empty('None.');
  for (const r of bundle.reviewRequests ?? []) field(when(r.createdAt), `${r.status ?? ''}${r.message ? ` · ${clip(r.message, 400)}` : ''}${r.resolutionNote ? ` · reply: ${clip(r.resolutionNote, 400)}` : ''}`);

  h2('Payments');
  if (!bundle.payments?.length) empty('None.');
  for (const p of bundle.payments ?? []) {
    const amount = typeof p.amount === 'number' ? `${(p.amount / 100).toFixed(2)} ${p.currency ?? 'INR'}` : '';
    field(when(p.paidAt ?? p.createdAt), [p.planName ?? p.planId, amount, p.status, p.refundedAmount ? `refunded ${(p.refundedAmount / 100).toFixed(2)}` : null].filter(Boolean).join(' · '));
  }

  h2('Recordings and snapshots', 'Open "Your data" and use the JSON download to get each file; the links there work while you are signed in.');
  const rec = bundle.files?.recordings ?? [];
  const snap = bundle.files?.snapshots ?? [];
  field('Recordings', rec.length ? `${rec.length} file${rec.length === 1 ? '' : 's'}, ${bytes(rec.reduce((t, f) => t + (f.bytes ?? 0), 0))}` : 'None');
  field('Snapshots', snap.length ? `${snap.length} image${snap.length === 1 ? '' : 's'}, ${bytes(snap.reduce((t, f) => t + (f.bytes ?? 0), 0))}` : 'None');

  /* ---------------------------------------------------------------- footers */
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // writing in the footer area must not start a new page
    const y = doc.page.height - 40;
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
    doc.text(`Hirex · Your data · ${clean(a.email ?? '')}`, left, y, { width: width / 2, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, left + width / 2, y, { width: width / 2, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
