import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv } from '../lib/csv.js';
import { EXPORT_HEADER, exportFileName, filterRoster, rosterCsv, sortRoster } from '../lib/examExport.js';

const row = (extra) => ({
  userId: 'u', name: 'Asha Rao', email: 'asha@uni.test', department: 'CSE', enrollmentNo: 'E1', sessionId: 's',
  status: 'submitted', startedAt: new Date('2026-12-28T10:00:00Z'), endedAt: new Date('2026-12-28T11:00:00Z'),
  score: 8, maxScore: 10, pct: 80, violations: 1, integrityScore: 92, ...extra,
});

test('cells that a spreadsheet would run as a formula are neutralised', () => {
  for (const bad of ['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd']) {
    assert.ok(csvCell(bad).replace(/^"/, '').startsWith("'"), bad);
  }
  assert.equal(csvCell(-5), '-5', 'real numbers stay numbers');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(new Date('2026-01-01T00:00:00Z')), '2026-01-01T00:00:00.000Z');
  assert.ok(toCsv([['a']]).startsWith('\uFEFF'));
});

test('the export applies the portal search and status filters', () => {
  const roster = [row(), row({ name: 'Ravi', email: 'ravi@uni.test', department: 'ECE', status: 'not_started', pct: null }), row({ name: 'Mina', enrollmentNo: 'X9', status: 'in_progress', pct: null })];
  assert.equal(filterRoster(roster, {}).length, 3);
  assert.deepEqual(filterRoster(roster, { q: 'ece' }).map((r) => r.name), ['Ravi']);
  assert.deepEqual(filterRoster(roster, { q: 'x9' }).map((r) => r.name), ['Mina']);
  assert.deepEqual(filterRoster(roster, { status: 'submitted,in_progress' }).map((r) => r.name), ['Asha Rao', 'Mina']);
  assert.deepEqual(filterRoster(roster, { q: 'uni.test', status: 'not_started' }).map((r) => r.name), ['Ravi']);
  assert.deepEqual(sortRoster(roster).map((r) => r.name), ['Asha Rao', 'Mina', 'Ravi']);
});

test('rows and counts match the selection, with the export time and no answer data', () => {
  const at = new Date('2026-12-28T12:34:56Z');
  const csv = rosterCsv([row({ name: '=cmd()' }), row({ status: 'auto_submitted' })], at);
  const lines = csv.replace('\uFEFF', '').trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], EXPORT_HEADER.join(','));
  assert.ok(lines[1].startsWith("'=cmd()"));
  assert.ok(lines.slice(1).every((l) => l.endsWith(at.toISOString())));
  assert.match(lines[2], /Auto-submitted/);
  assert.doesNotMatch(csv, /answer|embedding|descriptor/i);
});

test('download names are safe in a header', () => {
  const name = exportFileName('Final "Round"; DSA / 2026\r\n', new Date('2026-12-28T10:30:00Z'));
  assert.equal(name, 'Final_Round_DSA_2026-results-20261228T1030Z.csv');
});
