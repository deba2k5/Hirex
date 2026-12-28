// Code similarity: the pure fingerprinting (no database) and the recruiter routes (needs TEST_MONGODB_URI).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { dbTest, startApi } from './support/harness.js';
import { compare, compareBatch, fingerprints, pairEvidence, REPORT_FROM, tokenize } from '../lib/codeSimilarity.js';

const ORIGINAL = `def longest_unique(s):
    # sliding window over the string
    seen = {}
    best = 0
    left = 0
    for right, ch in enumerate(s):
        if ch in seen and seen[ch] >= left:
            left = seen[ch] + 1
        seen[ch] = right
        best = max(best, right - left + 1)
    return best

if __name__ == "__main__":
    print(longest_unique(input().strip()))
`;

// Same program: names changed, comments changed, blank lines and spacing changed.
const DISGUISED = `def solve(text):
    last_pos = {}   # where each char was seen

    answer = 0
    start = 0
    for idx, c in enumerate(text):
        if c in last_pos and last_pos[c] >= start:
            start = last_pos[c] + 1
        last_pos[c] = idx
        answer = max(answer, idx - start + 1)
    return answer

if __name__ == "__main__":
    print(solve(input().strip()))
`;

// A different, honest approach to the same problem.
const INDEPENDENT = `import sys

def count(s):
    n = len(s)
    res = 0
    for i in range(n):
        used = set()
        j = i
        while j < n and s[j] not in used:
            used.add(s[j])
            j += 1
        res = res if res > j - i else j - i
    return res

data = sys.stdin.readline().rstrip("\\n")
sys.stdout.write(str(count(data)) + "\\n")
`;

test('tokens ignore names, comments, strings and numbers', () => {
  const kinds = (code) => tokenize(code).map((x) => x.t);
  assert.deepEqual(kinds('x = 1  # one\nprint("hi")'), kinds('total = 42 // other\nprint(\'bye\')'));
  assert.deepEqual(kinds('/* block */ a + b'), kinds('c + d'));
});

test('renaming and re-commenting does not hide a copy; an independent solution is not matched', () => {
  const a = fingerprints(ORIGINAL);
  const r = compare(a, fingerprints(DISGUISED));
  assert.ok(r.score >= 75, `copy scored ${r.score}`);
  const honest = compare(a, fingerprints(INDEPENDENT));
  assert.ok(!honest || honest.score < REPORT_FROM, `independent scored ${honest?.score}`);
});

test('a batch compares only different students in the same language, and skips programs too short to judge', () => {
  const subs = [
    { id: 's1', userId: 'u1', language: 'python', code: ORIGINAL },
    { id: 's2', userId: 'u2', language: 'python', code: DISGUISED },
    { id: 's3', userId: 'u1', language: 'python', code: DISGUISED }, // same student again
    { id: 's4', userId: 'u3', language: 'javascript', code: DISGUISED },
    { id: 's5', userId: 'u4', language: 'python', code: 'print(1)' },
    { id: 's6', userId: 'u5', language: 'python', code: INDEPENDENT },
  ];
  const r = compareBatch(subs);
  const keys = r.pairs.map((p) => [p.a, p.b].sort().join('-'));
  assert.ok(keys.includes('s1-s2') || keys.includes('s2-s3'));
  assert.ok(!keys.includes('s1-s3'), 'same student is never paired');
  assert.ok(!keys.some((k) => k.includes('s4')), 'different language is never paired');
  assert.ok(!keys.some((k) => k.includes('s5')), 'too short');
  assert.ok(!keys.some((k) => k.includes('s6')), 'independent');
  assert.ok(r.tooShort >= 1);
  assert.equal(r.pairs[0].level, 'high');
});

test('code from the starter template is not evidence of copying', () => {
  const starter = { python: ORIGINAL };
  const r = compareBatch([
    { id: 'a', userId: 'u1', language: 'python', code: ORIGINAL },
    { id: 'b', userId: 'u2', language: 'python', code: DISGUISED },
  ], { starter });
  assert.equal(r.pairs.length, 0);
});

test('pair evidence points at the shared lines', () => {
  const ev = pairEvidence({ language: 'python', code: ORIGINAL }, { language: 'python', code: DISGUISED });
  assert.ok(ev.score >= 75);
  assert.ok(ev.aLines.includes(7) && ev.bLines.length > 5);
});

let api;
before(async () => {
  if (dbTest.skip) return;
  api = await startApi();
});
after(async () => api?.close());

async function setup() {
  const company = await api.generalCompany();
  const org = await api.org();
  const rec = await api.recruiter(org);
  const qid = new ObjectId();
  await api.db.collection('questionBank').insertOne({ _id: qid, companyId: company._id, round: 'coding1', qtype: 'coding', category: 'Strings', prompt: 'Longest substring without repeats\nGiven a string…', points: 10, starterCode: { python: 'def solve(s):\\n    pass\\n' } });
  const sub = async (code, department, fields = {}) => {
    const u = await api.candidate({ orgId: org._id, department, ...fields });
    const sessionId = new ObjectId();
    await api.db.collection('examSessions').insertOne({ _id: sessionId, userId: u._id, section: 'coding1', status: 'submitted', startedAt: new Date(), endedAt: new Date() });
    const { insertedId } = await api.db.collection('codeSubmissions').insertOne({ sessionId, userId: u._id, questionId: qid, language: 'python', code, passed: 5, total: 5, createdAt: new Date() });
    return { user: u, sessionId, id: String(insertedId) };
  };
  const a = await sub(ORIGINAL, 'CSE');
  const b = await sub(DISGUISED, 'ECE');
  const c = await sub(INDEPENDENT, 'CSE');
  return { org, rec, qid, a, b, c };
}

test('recruiters see matching pairs for their institution and can confirm or clear them', dbTest, async () => {
  const { rec, qid, a, b, c } = await setup();

  const list = await api.call('GET', '/api/admin/code-checks/questions', undefined, rec);
  assert.equal(list.status, 200);
  const q = list.body.questions.find((x) => x.id === String(qid));
  assert.equal(q.students, 3);
  assert.equal(q.title, 'Longest substring without repeats');

  const check = await api.call('GET', `/api/admin/code-checks/questions/${qid}`, undefined, rec);
  assert.equal(check.status, 200);
  assert.equal(check.body.compared, 3);
  assert.equal(check.body.pairs.length, 1);
  const pair = check.body.pairs[0];
  assert.deepEqual([pair.a.submissionId, pair.b.submissionId].sort(), [a.id, b.id].sort());
  assert.equal(pair.level, 'high');
  assert.equal(pair.review, null);
  assert.ok(![pair.a.submissionId, pair.b.submissionId].includes(c.id));

  const cse = await api.call('GET', `/api/admin/code-checks/questions/${qid}?branch=CSE`, undefined, rec);
  assert.equal(cse.body.pairs.length, 0, 'the department filter limits who is compared');

  const ev = await api.call('GET', `/api/admin/code-checks/questions/${qid}/pair?a=${a.id}&b=${b.id}`, undefined, rec);
  assert.equal(ev.status, 200);
  assert.match(ev.body.a.code, /longest_unique/);
  assert.ok(ev.body.a.matchedLines.length > 3);

  const noNote = await api.call('POST', `/api/admin/code-checks/questions/${qid}/pair/decision`, { a: a.id, b: b.id, decision: 'cleared', note: '' }, rec);
  assert.equal(noNote.status, 400, 'clearing needs a reason');

  const ok = await api.call('POST', `/api/admin/code-checks/questions/${qid}/pair/decision`, { a: a.id, b: b.id, decision: 'confirmed', score: pair.score }, rec);
  assert.equal(ok.status, 200);
  const flags = await api.db.collection('violations').find({ type: 'CODE_SIMILARITY' }).toArray();
  assert.deepEqual(flags.map((f) => String(f.sessionId)).sort(), [String(a.sessionId), String(b.sessionId)].sort());
  assert.ok(flags.every((f) => f.severity === 'high' && !f.review));

  // Confirming twice does not duplicate flags.
  await api.call('POST', `/api/admin/code-checks/questions/${qid}/pair/decision`, { a: b.id, b: a.id, decision: 'confirmed', score: pair.score }, rec);
  assert.equal(await api.db.collection('violations').countDocuments({ type: 'CODE_SIMILARITY' }), 2);

  const reviewed = await api.call('GET', `/api/admin/code-checks/questions/${qid}`, undefined, rec);
  assert.equal(reviewed.body.pairs[0].review.decision, 'confirmed');

  const cleared = await api.call('POST', `/api/admin/code-checks/questions/${qid}/pair/decision`, { a: a.id, b: b.id, decision: 'cleared', note: 'Both follow the textbook window solution' }, rec);
  assert.equal(cleared.status, 200);
  const after = await api.db.collection('violations').find({ type: 'CODE_SIMILARITY' }).toArray();
  assert.ok(after.every((f) => f.review?.status === 'dismissed' && f.review.note.includes('textbook')));

  const audit = await api.db.collection('auditEvents').find({ action: { $regex: /^code\.similarity_/ } }).toArray();
  assert.deepEqual(audit.map((x) => x.action).sort(), ['code.similarity_cleared', 'code.similarity_confirmed', 'code.similarity_confirmed']);
});

test('another institution cannot see or decide on these submissions', dbTest, async () => {
  const { qid, a, b } = await setup();
  const otherRec = await api.recruiter(await api.org());
  const check = await api.call('GET', `/api/admin/code-checks/questions/${qid}`, undefined, otherRec);
  assert.equal(check.status, 200);
  assert.equal(check.body.pairs.length, 0);
  const ev = await api.call('GET', `/api/admin/code-checks/questions/${qid}/pair?a=${a.id}&b=${b.id}`, undefined, otherRec);
  assert.equal(ev.status, 404);
  const dec = await api.call('POST', `/api/admin/code-checks/questions/${qid}/pair/decision`, { a: a.id, b: b.id, decision: 'confirmed' }, otherRec);
  assert.equal(dec.status, 404);
  const cand = await api.call('GET', '/api/admin/code-checks/questions', undefined, a.user);
  assert.equal(cand.status, 403);
});
