import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { parseQuestionId, storeRecording } from '../lib/recordings.js';

function fakeBucket() {
  const files = new Map();
  return {
    files,
    openUploadStream(filename, options) {
      const id = new ObjectId();
      return { id, end: (buffer, cb) => { files.set(String(id), { filename, options, buffer }); cb(); } };
    },
    delete: async (id) => { files.delete(String(id)); },
  };
}

test('malformed question ids are rejected before anything is uploaded', () => {
  for (const bad of ['bad-id', '', null, undefined, 'x'.repeat(24), '123456789012', { $ne: 1 }]) {
    assert.equal(parseQuestionId(bad), null, String(bad));
  }
  const id = new ObjectId();
  assert.equal(String(parseQuestionId(String(id))), String(id));
});

test('a recording whose database row fails to save is removed from storage', async () => {
  const bucket = fakeBucket();
  await assert.rejects(
    storeRecording(bucket, Buffer.from('media'), 'a.webm', {}, async () => { throw new Error('insert failed'); }),
    /insert failed/,
  );
  assert.equal(bucket.files.size, 0);
});

test('a saved recording keeps its file and passes the file id to the row', async () => {
  const bucket = fakeBucket();
  let saved;
  await storeRecording(bucket, Buffer.from('media'), 'a.webm', { contentType: 'audio/webm' }, async (fileId) => { saved = fileId; });
  assert.equal(bucket.files.size, 1);
  assert.ok(bucket.files.has(String(saved)));
});
