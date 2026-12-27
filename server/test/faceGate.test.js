import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { GATE_PENDING, GATE_REVIEW, enrollOnce, gateOutcome } from '../lib/faceGate.js';

test('no combination of browser claims opens the exam', () => {
  for (const identityPassed of [true, false]) {
    for (const livenessClaimed of [true, false]) {
      for (const previousAttempts of [0, 1, 2, 3]) {
        const { status } = gateOutcome({ identityPassed, livenessClaimed, previousAttempts });
        assert.ok([GATE_PENDING, GATE_REVIEW].includes(status), status);
      }
    }
  }
});

test('a passing check waits for a recruiter; failures retry, then wait too', () => {
  assert.equal(gateOutcome({ identityPassed: true, livenessClaimed: true }).reason, 'manual_review');
  assert.deepEqual(gateOutcome({ identityPassed: false, livenessClaimed: true, previousAttempts: 0 }), { status: GATE_PENDING, attempts: 1, reason: 'identity' });
  assert.equal(gateOutcome({ identityPassed: true, livenessClaimed: false, previousAttempts: 1 }).reason, 'liveness');
  assert.equal(gateOutcome({ identityPassed: false, livenessClaimed: true, previousAttempts: 2 }).reason, 'max_attempts');
});

test('enrollment only ever inserts, and losing a race counts as already enrolled', async () => {
  let update;
  const dbWith = (updateOne) => ({ collection: () => ({ updateOne }) });
  const userId = new ObjectId();
  assert.equal(await enrollOnce(dbWith(async (_f, u) => { update = u; return { upsertedCount: 1 }; }), userId, [1]), true);
  assert.deepEqual(Object.keys(update), ['$setOnInsert']);
  assert.equal(await enrollOnce(dbWith(async () => ({ upsertedCount: 0 })), userId, [2]), false);
  assert.equal(await enrollOnce(dbWith(async () => { throw Object.assign(new Error('dup'), { code: 11000 }); }), userId, [2]), false);
  await assert.rejects(enrollOnce(dbWith(async () => { throw new Error('down'); }), userId, [2]), /down/);
});

test('scheduled exams use the face gate unless switched off', async () => {
  const { scheduledFaceGateOn } = await import('../lib/faceGate.js');
  assert.equal(scheduledFaceGateOn({}), true);
  assert.equal(scheduledFaceGateOn({ FACE_GATE_SCHEDULED: 'off' }), false);
  assert.equal(scheduledFaceGateOn({ FACE_GATE_SCHEDULED: 'OFF' }), false);
  assert.equal(scheduledFaceGateOn({ FACE_GATE_SCHEDULED: 'on' }), true);
});

test('a held session keeps its paper closed', async () => {
  const { heldAtGate } = await import('../lib/faceGate.js');
  assert.equal(heldAtGate({ status: GATE_PENDING }), true);
  assert.equal(heldAtGate({ status: GATE_REVIEW }), true);
  assert.equal(heldAtGate({ status: 'in_progress' }), false);
  assert.equal(heldAtGate(null), false);
});

test('rejoining cannot skip the face gate', async () => {
  const { rejoinStatus } = await import('../lib/faceGate.js');
  assert.equal(rejoinStatus({ status: 'abandoned', faceGatePassedAt: null }, true), GATE_PENDING);
  assert.equal(rejoinStatus({ status: GATE_PENDING, faceGatePassedAt: null }, true), GATE_PENDING);
  assert.equal(rejoinStatus({ status: GATE_REVIEW, faceGatePassedAt: null }, true), GATE_REVIEW);
  assert.equal(rejoinStatus({ status: 'abandoned', faceGatePassedAt: new Date() }, true), 'in_progress');
  assert.equal(rejoinStatus({ status: 'abandoned' }, true), 'in_progress'); // started before the gate shipped
  assert.equal(rejoinStatus({ status: 'abandoned', faceGatePassedAt: null }, false), 'in_progress');
});
