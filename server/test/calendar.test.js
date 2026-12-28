import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { examCalendar, foldLine, icsText } from '../lib/calendar.js';

const exam = (extra) => ({ _id: new ObjectId(), title: 'DSA, Round 1; final', startAt: new Date('2026-03-08T06:30:00Z'), durationMin: 90, status: 'published', scheduleVersion: 1, ...extra });
const field = (ics, name) => ics.replace(/\r\n /g, '').split('\r\n').find((l) => l.startsWith(`${name}:`))?.slice(name.length + 1);

test('times are absolute UTC instants, so time zones and daylight saving cannot shift them', () => {
  // 01:30 in New York on the day clocks spring forward; 08:00 in Kolkata; both are one fixed instant
  const ics = examCalendar(exam({ startAt: new Date('2026-03-08T06:30:00Z'), timezone: 'America/New_York' }), 'https://hirex.test');
  assert.equal(field(ics, 'DTSTART'), '20260308T063000Z');
  assert.equal(field(ics, 'DTEND'), '20260308T080000Z');
  const autumn = examCalendar(exam({ startAt: new Date('2026-11-01T05:30:00Z'), durationMin: 120, timezone: 'America/New_York' }), 'https://hirex.test');
  assert.equal(field(autumn, 'DTEND'), '20261101T073000Z');
});

test('a reschedule and a cancellation update the same event instead of adding a copy', () => {
  const base = exam();
  const first = examCalendar(base, 'https://hirex.test');
  const moved = examCalendar({ ...base, scheduleVersion: 2, startAt: new Date('2026-03-09T06:30:00Z') }, 'https://hirex.test');
  const off = examCalendar({ ...base, scheduleVersion: 2, status: 'cancelled' }, 'https://hirex.test');
  assert.equal(field(first, 'UID'), field(moved, 'UID'));
  assert.equal(field(first, 'UID'), field(off, 'UID'));
  assert.ok(Number(field(moved, 'SEQUENCE')) > Number(field(first, 'SEQUENCE')));
  assert.ok(Number(field(off, 'SEQUENCE')) > Number(field(moved, 'SEQUENCE')));
  assert.equal(field(moved, 'DTSTART'), '20260309T063000Z');
  assert.equal(field(off, 'STATUS'), 'CANCELLED');
  assert.equal(field(first, 'STATUS'), 'CONFIRMED');
  assert.doesNotMatch(off, /VALARM/);
});

test('the event links to the plain portal and holds no credentials', () => {
  const ics = examCalendar(exam(), 'https://hirex.test');
  assert.equal(field(ics, 'URL'), 'https://hirex.test');
  assert.doesNotMatch(ics, /token|bearer|jwt|password/i);
});

test('text is escaped and long lines are folded', () => {
  assert.equal(icsText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  const ics = examCalendar(exam({ title: 'x'.repeat(200) }), 'https://hirex.test');
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.match(field(ics, 'SUMMARY'), /^x{200} \(Hirex exam\)$/);
  const folded = foldLine('é'.repeat(80));
  assert.ok(folded.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(folded.replace(/\r\n /g, ''), 'é'.repeat(80));
});
