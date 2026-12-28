import { ObjectId } from 'mongodb';

/** A question id as an ObjectId, or null when it is not a 24-character hex id. */
export function parseQuestionId(value) {
  const id = String(value ?? '');
  return /^[a-f\d]{24}$/i.test(id) ? new ObjectId(id) : null;
}

/**
 * Uploads a recording, then runs `record(fileId)` to save its database row.
 * If saving the row fails the upload is deleted, so no orphaned file is left behind.
 */
export async function storeRecording(bucket, buffer, filename, options, record) {
  const uploadStream = bucket.openUploadStream(filename, options);
  await new Promise((resolve, reject) => {
    uploadStream.end(buffer, (err) => (err ? reject(err) : resolve()));
  });
  const fileId = uploadStream.id;
  try {
    return await record(fileId);
  } catch (err) {
    await bucket.delete(fileId).catch(() => {});
    throw err;
  }
}
