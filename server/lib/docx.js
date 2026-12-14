// Minimal .docx text extraction: a .docx is a ZIP; the text lives in word/document.xml.
// Reads the ZIP central directory, inflates that one entry and strips the WordprocessingML tags.
import { inflateRawSync } from 'node:zlib';

const MAX_XML = 20 * 1024 * 1024;

function findEntry(buf, name) {
  // End-of-central-directory record: signature 0x06054b50, within the last 64 KiB + 22 bytes.
  const min = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not_a_zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const entryName = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (entryName === name) return { method, compSize, localOffset };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/** Plain text of a .docx file, one line per paragraph. Throws on files that are not .docx. */
export function docxToText(buf) {
  const entry = findEntry(buf, 'word/document.xml');
  if (!entry) throw new Error('not_a_docx');
  const lo = entry.localOffset;
  if (buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('bad_zip');
  const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
  const raw = buf.subarray(start, start + entry.compSize);
  let xml;
  if (entry.method === 0) xml = raw;
  else if (entry.method === 8) xml = inflateRawSync(raw, { maxOutputLength: MAX_XML });
  else throw new Error('unsupported_compression');
  return xml
    .toString('utf8')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>|<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}
