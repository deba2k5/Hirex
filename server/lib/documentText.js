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

let workerSet = false;

/**
 * pdf.js loads its worker with a dynamic import that serverless bundlers do not see, so on Vercel the worker
 * file was missing and every PDF failed. Point pdf.js at the worker explicitly: require.resolve with a static
 * string is traced into the bundle (and vercel.json lists the file in includeFiles as well).
 */
async function pdfText(buf, what) {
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
