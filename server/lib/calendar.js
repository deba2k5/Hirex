// iCalendar (RFC 5545) events for scheduled exams.
// Times are written in UTC, so an event lands at the same instant in every time zone and across daylight-saving changes.

const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Escape a TEXT value: backslash, semicolon, comma and newlines. */
export const icsText = (s) => String(s ?? '').replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');

/** Fold content lines longer than 75 octets, as the spec requires. */
export function foldLine(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts = [];
  let chunk = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(chunk);
      chunk = '';
      size = 0;
    }
    chunk += ch;
    size += n;
  }
  parts.push(chunk);
  return parts.join('\r\n ');
}

/**
 * One exam as a calendar file. A cancelled exam keeps its UID and gets a higher SEQUENCE,
 * so a calendar that already holds the event marks it cancelled instead of adding a copy.
 * `portal` must be a plain link: it is shared with the candidate's calendar provider.
 */
export function examCalendar(exam, portal, { now = new Date() } = {}) {
  const start = new Date(exam.startAt);
  const end = new Date(start.getTime() + exam.durationMin * 60_000);
  const cancelled = exam.status === 'cancelled';
  const sequence = Math.max(0, (Number(exam.scheduleVersion) || 1) - 1) + (cancelled ? 1 : 0);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hirex//Scheduled exams//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:exam-${exam._id}@hirex`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${icsText(`${cancelled ? 'Cancelled: ' : ''}${exam.title} (Hirex exam)`)}`,
    `DESCRIPTION:${icsText(cancelled
      ? 'This exam has been cancelled.'
      : `Proctored online exam, ${exam.durationMin} minutes. Join from your Hirex candidate portal: ${portal}`)}`,
    `URL:${portal}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'TRANSP:OPAQUE',
  ];
  if (!cancelled) {
    lines.push('BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:Exam starts in 30 minutes', 'END:VALARM');
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
