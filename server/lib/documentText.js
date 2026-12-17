// Plain text from an uploaded document: PDF, DOCX or plain text. Shared by CV upload and question-paper import.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const MAX_UPLOAD_BASE64 = 12_000_000; // ~9 MB of file

/**
 * @param {{ fileName?: string, text?: string, fileBase64?: string, contentType?: string }} input
 * @param {string} what  how the document is called in error messages ("CV", "question paper")
 */
export async function extractDocumentText({ fileName = '', text, fileBase64, contentType } = {}, what = 'file') {
  if (!fileBase64) return typeof text === 'string' ? text : '';
  if (typeof fileBase64 !== 'string' || fileBase64.length > MAX_UPLOAD_BASE64) {
    throw Object.assign(new Error(`The ${what} is too large (9 MB maximum).`), { status: 400 });
  }
  const lower = String(fileName).toLowerCase();
  const buf = Buffer.from(fileBase64, 'base64');
  if (contentType === 'application/pdf' || lower.endsWith('.pdf') || buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    return pdfText(buf, what);
  }
  if (contentType === DOCX_TYPE || lower.endsWith('.docx')) {
    const { docxToText } = await import('./docx.js');
    try {
      return docxToText(buf);
    } catch {
      throw Object.assign(new Error('That Word file could not be read. Save it again as .docx or PDF.'), { status: 422 });
    }
  }
  if (contentType?.startsWith('text/') || /\.(txt|md|text)$/.test(lower)) return buf.toString('utf8');
  if (lower.endsWith('.doc')) throw Object.assign(new Error(`Old .doc files are not supported. Save the ${what} as .docx or PDF.`), { status: 400 });
  throw Object.assign(new Error(`Upload the ${what} as PDF, DOCX or TXT.`), { status: 400 });
}

/**
 * Minimal 2D DOMMatrix. pdf.js needs a DOMMatrix global when it loads, but it only draws with it, and text
 * extraction draws nothing. Used only when @napi-rs/canvas cannot be loaded.
 */
export class MiniDOMMatrix {
  constructor(init) {
    const [a, b, c, d, e, f] = Array.isArray(init) || ArrayBuffer.isView(init) ? init : [1, 0, 0, 1, 0, 0];
    Object.assign(this, { a, b, c, d, e, f });
  }
  get m11() { return this.a; } get m12() { return this.b; } get m21() { return this.c; }
  get m22() { return this.d; } get m41() { return this.e; } get m42() { return this.f; }
  get is2D() { return true; }
  get isIdentity() { return this.a === 1 && !this.b && !this.c && this.d === 1 && !this.e && !this.f; }
  static #mul(x, y) {
    return [x.a * y.a + x.c * y.b, x.b * y.a + x.d * y.b, x.a * y.c + x.c * y.d, x.b * y.c + x.d * y.d,
      x.a * y.e + x.c * y.f + x.e, x.b * y.e + x.d * y.f + x.f];
  }
  #set(v) { [this.a, this.b, this.c, this.d, this.e, this.f] = v; return this; }
  multiplySelf(m) { return this.#set(MiniDOMMatrix.#mul(this, new MiniDOMMatrix(m && 'a' in m ? [m.a, m.b, m.c, m.d, m.e, m.f] : m))); }
  preMultiplySelf(m) { return this.#set(MiniDOMMatrix.#mul(new MiniDOMMatrix(m && 'a' in m ? [m.a, m.b, m.c, m.d, m.e, m.f] : m), this)); }
  multiply(m) { return new MiniDOMMatrix([this.a, this.b, this.c, this.d, this.e, this.f]).multiplySelf(m); }
  translateSelf(x = 0, y = 0) { return this.multiplySelf([1, 0, 0, 1, x, y]); }
  translate(x, y) { return this.multiply([1, 0, 0, 1, x ?? 0, y ?? 0]); }
  scaleSelf(sx = 1, sy = sx) { return this.multiplySelf([sx, 0, 0, sy, 0, 0]); }
  scale(sx = 1, sy = sx) { return this.multiply([sx, 0, 0, sy, 0, 0]); }
  invertSelf() {
    const det = this.a * this.d - this.b * this.c;
    if (!det) return this.#set([NaN, NaN, NaN, NaN, NaN, NaN]);
    const { a, b, c, d, e, f } = this;
    return this.#set([d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]);
  }
  inverse() { return new MiniDOMMatrix([this.a, this.b, this.c, this.d, this.e, this.f]).invertSelf(); }
  transformPoint(p = {}) { const x = p.x ?? 0, y = p.y ?? 0; return { x: this.a * x + this.c * y + this.e, y: this.b * x + this.d * y + this.f, z: 0, w: 1 }; }
}

let pdfGlobalsSet = false;

/**
 * pdf.js loads @napi-rs/canvas with a require the serverless bundler cannot see, so on Vercel it was left out
 * and every PDF failed with "DOMMatrix is not defined". Require it here with a static string so it is traced
 * into the bundle, and fall back to MiniDOMMatrix if the native module still cannot load.
 */
function ensurePdfGlobals() {
  if (pdfGlobalsSet) return;
  pdfGlobalsSet = true;
  try {
    const canvas = require('@napi-rs/canvas');
    globalThis.DOMMatrix ??= canvas.DOMMatrix;
    globalThis.ImageData ??= canvas.ImageData;
    globalThis.Path2D ??= canvas.Path2D;
  } catch {
    /* native module missing on this platform: text extraction works without it */
  }
  globalThis.DOMMatrix ??= MiniDOMMatrix;
}

let workerSet = false;

/**
 * pdf.js loads its worker with a dynamic import that serverless bundlers do not see, so on Vercel the worker
 * file was missing and every PDF failed. Point pdf.js at the worker explicitly: require.resolve with a static
 * string is traced into the bundle (and vercel.json lists the file in includeFiles as well).
 */
async function pdfText(buf, what) {
  ensurePdfGlobals();
  const { PDFParse } = await import('pdf-parse');
  if (!workerSet) {
    try {
      PDFParse.setWorker(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href);
    } catch {
      /* fall back to pdf.js's own lookup */
    }
    workerSet = true;
  }
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    const parsed = await parser.getText();
    return parsed.text ?? '';
  } catch (err) {
    const msg = String(err?.message ?? err);
    if (/password/i.test(msg)) throw Object.assign(new Error(`This ${what} PDF is password-protected. Remove the password and upload it again.`), { status: 422 });
    if (/Invalid PDF|corrupt|bad XRef|FormatError/i.test(msg)) throw Object.assign(new Error(`This ${what} PDF looks damaged. Export it again (File → Save as PDF) and retry.`), { status: 422 });
    throw Object.assign(new Error(`The ${what} PDF could not be read (${msg.slice(0, 120)}). Try saving it again as PDF, or upload DOCX.`), { status: 422 });
  } finally {
    await parser.destroy().catch(() => {});
  }
}
