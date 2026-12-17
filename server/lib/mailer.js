import { createHash } from 'node:crypto';
// Mail agent transport + templates.
// Transport, in order of preference:
//   RESEND_API_KEY                        -> Resend HTTP API
//   SMTP_HOST (+ SMTP_USER / SMTP_PASS)   -> any SMTP server (Gmail app password, Brevo, SES, Mailgun ...)
//   neither                               -> not configured: messages are logged in the outbox, not sent
import { log } from './logger.js';

let transporter = null;

// a pasted env value often carries quotes, spaces, a trailing newline or even the whole "RESEND_API_KEY=..." line
const resendKey = () => String(process.env.RESEND_API_KEY ?? '').trim().replace(/^RESEND_API_KEY\s*=\s*/i, '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();

/** Safe description of the configured key for error messages: never the key itself. */
export function resendKeyHint() {
  const k = resendKey();
  const fp = createHash('sha256').update(k).digest('hex').slice(0, 8);
  return `key fingerprint ${fp}, ${k.length} characters, ${k.startsWith('re_') ? 'starts with re_' : 'does NOT start with re_'}`;
}

export function mailConfig() {
  const from = (process.env.MAIL_FROM || process.env.SMTP_FROM || (process.env.SMTP_USER ? `Hirex <${process.env.SMTP_USER}>` : '')).trim().replace(/^(['"])(.*)\1$/, '$2');
  if (resendKey()) return { provider: 'resend', configured: Boolean(from), from };
  if (process.env.SMTP_HOST) return { provider: 'smtp', configured: Boolean(from), from, host: process.env.SMTP_HOST };
  return { provider: 'none', configured: false, from };
}

async function smtp() {
  if (transporter) return transporter;
  const { default: nodemailer } = await import('nodemailer');
  const port = Number(process.env.SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    pool: true,
    maxConnections: Number(process.env.SMTP_MAX_CONNECTIONS) || 3,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return transporter;
}

/** Send one message. Throws on failure; returns the provider's message id. */
export async function deliver({ to, subject, html, text, attachments }) {
  const cfg = mailConfig();
  if (!cfg.configured) throw Object.assign(new Error('Mail is not configured'), { code: 'not_configured' });
  if (cfg.provider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${resendKey()}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: cfg.from,
        to: [to],
        subject,
        html,
        text,
        attachments: attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString('base64') })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    const hint = res.status === 401 || res.status === 403 ? ` (${resendKeyHint()})` : '';
    if (!res.ok) throw Object.assign(new Error(`Resend ${res.status}: ${data?.message ?? 'send failed'}${hint}`), { retryable: res.status === 429 || res.status >= 500 });
    return data.id ?? null;
  }
  const t = await smtp();
  const info = await t.sendMail({ from: cfg.from, to, subject, html, text, attachments });
  return info.messageId ?? null;
}

// --------------------------------------------------------------------------- templates

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function formatWhen(date, timeZone) {
  const tz = timeZone || 'UTC';
  try {
    const d = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    const t = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);
    return { date: d, time: t, full: `${d}, ${t}` };
  } catch {
    const iso = date.toISOString().replace('T', ' ').slice(0, 16);
    return { date: iso.slice(0, 10), time: `${iso.slice(11)} UTC`, full: `${iso} UTC` };
  }
}

const gcalStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function calendarLink(exam, portal) {
  const end = new Date(exam.startAt.getTime() + exam.durationMin * 60_000);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${exam.title} (Hirex exam)`,
    dates: `${gcalStamp(exam.startAt)}/${gcalStamp(end)}`,
    details: `Proctored online exam on Hirex. Join from your candidate portal: ${portal}`,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** iCalendar invite, so the exam lands in any calendar app. */
export function icsFor(exam, portal) {
  const end = new Date(exam.startAt.getTime() + exam.durationMin * 60_000);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hirex//Scheduled exams//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${exam._id}@hirex`, `DTSTAMP:${gcalStamp(new Date())}`, `DTSTART:${gcalStamp(exam.startAt)}`, `DTEND:${gcalStamp(end)}`,
    `SUMMARY:${String(exam.title).replace(/[,;\n]/g, ' ')} (Hirex exam)`, `DESCRIPTION:Join from your Hirex candidate portal: ${portal}`, `URL:${portal}`,
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:Exam starts in 30 minutes', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.join('\r\n');
}

function shell({ preheader, eyebrow, heading, intro, rows, cta, note, footer }) {
  const rowHtml = rows
    .map(([k, v]) => `<tr><td style="padding:10px 0;color:#8a8f98;font-size:13px;width:120px;vertical-align:top">${esc(k)}</td><td style="padding:10px 0;color:#f4f1ea;font-size:15px;font-weight:600">${esc(v)}</td></tr>`)
    .join('');
  return `<!doctype html><html><body style="margin:0;background:#06070a;font-family:Segoe UI,Helvetica,Arial,sans-serif">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#06070a;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#0e1016;border:1px solid #23262f;border-radius:18px;overflow:hidden">
<tr><td style="padding:28px 32px 8px"><span style="font-size:20px;font-weight:700;color:#f4f1ea;letter-spacing:-.3px">Hire<span style="color:#d4ff3a">x</span></span></td></tr>
<tr><td style="padding:8px 32px 0"><p style="margin:0;color:#d4ff3a;font-size:11px;letter-spacing:2.4px;text-transform:uppercase;font-weight:700">${esc(eyebrow)}</p>
<h1 style="margin:10px 0 0;color:#f4f1ea;font-size:26px;line-height:1.2;font-weight:600">${esc(heading)}</h1>
<p style="margin:14px 0 0;color:#b9bdc6;font-size:15px;line-height:1.6">${intro}</p></td></tr>
<tr><td style="padding:18px 32px 4px"><table role="presentation" width="100%" style="border-top:1px solid #23262f;border-bottom:1px solid #23262f">${rowHtml}</table></td></tr>
${cta ? `<tr><td style="padding:22px 32px 4px"><a href="${esc(cta.href)}" style="display:inline-block;background:#d4ff3a;color:#06070a;text-decoration:none;font-weight:700;font-size:14px;padding:13px 26px;border-radius:999px">${esc(cta.label)}</a>${cta.secondary ? `&nbsp;&nbsp;<a href="${esc(cta.secondary.href)}" style="color:#b9bdc6;font-size:13px">${esc(cta.secondary.label)}</a>` : ''}</td></tr>` : ''}
${note ? `<tr><td style="padding:18px 32px 0;color:#8a8f98;font-size:13px;line-height:1.6">${note}</td></tr>` : ''}
<tr><td style="padding:26px 32px 28px;color:#5c616b;font-size:12px;line-height:1.6">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

const FOOTER = 'You are receiving this because you are registered as a candidate on Hirex. Sent by the Hirex mail agent.';

/**
 * Build one email for an exam.
 * kind: 'scheduled' | 'reminder' | 'rescheduled' | 'cancelled'
 */
export function examEmail(kind, exam, { name, portal, minutesLeft } = {}) {
  const when = formatWhen(exam.startAt, exam.timezone);
  const hello = name ? `Hi ${esc(String(name).split(/\s+/)[0])},` : 'Hello,';
  const rows = [
    ['Exam', exam.title],
    ['Type', exam.examTypeLabel || exam.examType || 'General'],
    ['Date', when.date],
    ['Starts at', when.time],
    ['Duration', `${exam.durationMin} minutes`],
    ['Questions', `${exam.questionCount} · ${exam.totalPoints} marks`],
  ];
  const checklist =
    'Before you begin: use a laptop or desktop with a working camera, join from Chrome or Edge, and be ready to share your screen. ' +
    'The exam is proctored and closes automatically when the time is up.';
  const cal = { href: calendarLink(exam, portal), label: 'Add to Google Calendar' };
  const note = exam.notes ? `<strong style="color:#f4f1ea">Note from the examiner:</strong> ${esc(exam.notes)}<br><br>${checklist}` : checklist;

  if (kind === 'reminder') {
    const mins = Math.max(1, Math.round(minutesLeft ?? 30));
    const minWord = `${mins} minute${mins === 1 ? '' : 's'}`;
    return {
      subject: `Reminder: ${exam.title} starts in ${minWord}`,
      html: shell({
        preheader: `${exam.title} starts at ${when.time}.`,
        eyebrow: `Starts in ${minWord}`,
        heading: `${exam.title} is about to begin`,
        intro: `${hello} this is a reminder that your exam starts in <strong style="color:#f4f1ea">${minWord}</strong>. Sign in a few minutes early to allow camera and screen-sharing checks.`,
        rows,
        cta: { href: portal, label: 'Open candidate portal' },
        note,
        footer: FOOTER,
      }),
      text: `${hello.replace(/<[^>]+>/g, '')}\n\nReminder: ${exam.title} starts in ${minWord} (${when.full}). Duration ${exam.durationMin} minutes.\nJoin from your candidate portal: ${portal}\n\n${checklist}`,
    };
  }
  if (kind === 'cancelled') {
    return {
      subject: `Cancelled: ${exam.title}`,
      html: shell({
        preheader: `${exam.title} on ${when.date} has been cancelled.`,
        eyebrow: 'Exam cancelled',
        heading: `${exam.title} has been cancelled`,
        intro: `${hello} the exam scheduled for <strong style="color:#f4f1ea">${esc(when.full)}</strong> will not take place. You do not need to do anything; we will email you if it is rescheduled.`,
        rows: rows.slice(0, 2),
        cta: null,
        note: null,
        footer: FOOTER,
      }),
      text: `${exam.title}, scheduled for ${when.full}, has been cancelled.`,
    };
  }
  const re = kind === 'rescheduled';
  return {
    subject: `${re ? 'Rescheduled' : 'Exam scheduled'}: ${exam.title} on ${when.date}`,
    html: shell({
      preheader: `${exam.title}: ${when.full}, ${exam.durationMin} minutes.`,
      eyebrow: re ? 'New date and time' : 'Exam scheduled',
      heading: re ? `${exam.title} has a new time` : `You're scheduled for ${exam.title}`,
      intro: `${hello} ${re ? 'the schedule of your exam has changed. The new details are below.' : 'an exam has been scheduled for you. It will appear in your candidate portal and opens at the start time.'} We will also send a reminder 30 minutes before it starts.`,
      rows,
      cta: { href: portal, label: 'Open candidate portal', secondary: cal },
      note,
      footer: FOOTER,
    }),
    text: `${exam.title}\n${re ? 'New time' : 'Scheduled'}: ${when.full}\nDuration: ${exam.durationMin} minutes\nQuestions: ${exam.questionCount}\nPortal: ${portal}\n\n${checklist}`,
    attachments: [{ filename: 'exam.ics', content: icsFor(exam, portal), contentType: 'text/calendar' }],
  };
}

export function testEmail(portal) {
  return {
    subject: 'Hirex mail agent: test message',
    html: shell({
      preheader: 'Your Hirex mail setup works.',
      eyebrow: 'Mail agent',
      heading: 'Mail delivery is working',
      intro: 'This test message confirms that Hirex can send exam schedules and reminders from this server.',
      rows: [['Sent at', new Date().toUTCString()]],
      cta: portal ? { href: portal, label: 'Open Hirex' } : null,
      note: null,
      footer: 'Sent from the Hirex admin console.',
    }),
    text: 'Mail delivery from Hirex is working.',
  };
}

export function logMailError(err, extra = {}) {
  log.warn('mail send failed', { ...extra, error: String(err?.message ?? err).slice(0, 300) });
}
