import crypto from 'node:crypto';

// bump the version suffix to regenerate every problem's generated tests
export const TESTS_VERSION = 'v2';
export const PUBLIC_GENERATED = 3; // generated tests shown to the candidate, on top of the problem's own examples

export const testKey = (q) => crypto.createHash('sha1').update(`${TESTS_VERSION}\n${q.prompt}\n${q.description ?? ''}`).digest('hex');
