// Integrity flag review. A recruiter confirms or dismisses each flag; the candidate may explain one.
// A dismissed flag stays on record (with who dismissed it and why) but no longer counts against the attempt.
export const DECISIONS = ['confirmed', 'dismissed'];
export const NOTE_MAX = 1000;

/** Mongo filter for the flags that still count. Merge it into any violation count. */
export const countingFlags = (query = {}) => ({ ...query, 'review.status': { $ne: 'dismissed' } });

/** A flag as the report shows it. */
export const flagDto = (v) => ({
  id: String(v._id),
  type: v.type,
  severity: v.severity,
  message: v.message,
  createdAt: v.createdAt,
  review: v.review ? { status: v.review.status, note: v.review.note ?? '', at: v.review.at } : null,
  explanation: v.explanation ? { text: v.explanation.text, at: v.explanation.at } : null,
});

/** Cleans a free-text note: a trimmed string of at most NOTE_MAX characters. Returns null when unusable. */
export function cleanNote(value, { required = false } = {}) {
  if (value == null || value === '') return required ? null : '';
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length > NOTE_MAX) return null;
  if (required && !text) return null;
  return text;
}
