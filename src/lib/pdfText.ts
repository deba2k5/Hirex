// Reads the text layer of a PDF in the browser with pdf.js. The server reads the PDF too, but if its PDF
// reader is unavailable (a missing native module on the host) it falls back to this text, so a PDF CV never
// fails to upload just because of the server environment. Loaded on demand, so pdf.js stays out of the main bundle.

const MAX_PAGES = 30;
const MAX_CHARS = 60_000;

export async function pdfToText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  // pdf.js takes ownership of the buffer it is given, so hand it a copy and keep the caller's bytes intact
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
  try {
    const parts: string[] = [];
    let size = 0;
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && size < MAX_CHARS; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let line = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str;
        line += item.hasEOL ? '\n' : ' ';
      }
      parts.push(line);
      size += line.length;
      page.cleanup();
    }
    return parts.join('\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, MAX_CHARS);
  } finally {
    await doc.destroy();
  }
}
