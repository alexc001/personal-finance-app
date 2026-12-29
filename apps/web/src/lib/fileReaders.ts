/**
 * Reads files the user picks, entirely in this browser tab. Nothing here sends file contents
 * anywhere: PDFs and spreadsheets are turned into text/rows locally, and only the figures the
 * user confirms are saved through the app's normal API.
 */

export class PdfPasswordError extends Error {
  constructor(public readonly incorrect: boolean) { super(incorrect ? 'Incorrect password' : 'Password required'); }
}

/** Text of a PDF as visual lines, top to bottom, page by page. */
export async function readPdfLines(file: File, password?: string): Promise<{ lines: string[]; pages: number }> {
  // Loaded only when a PDF is actually opened, so the rest of the app stays small and fast.
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const data = new Uint8Array(await file.arrayBuffer());
  // No scripting or form features are enabled: we only read text.
  const task = pdfjs.getDocument({ data, password, standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, enableXfa: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    void task.destroy();
    const err = e as { name?: string; code?: number };
    if (err?.name === 'PasswordException') throw new PdfPasswordError(err.code === 2);
    throw e;
  }
  const lines: string[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items = content.items
        .filter((it): it is typeof it & { str: string; transform: number[]; width: number; height: number } => 'str' in it && typeof it.str === 'string')
        .filter((it) => it.str.trim() !== '')
        .map((it) => ({ s: it.str, x: it.transform[4]!, y: it.transform[5]!, w: it.width, h: Math.abs(it.height) || Math.abs(it.transform[3]!) || 10 }));
      // Group pieces of text that sit on the same baseline into one line, left to right.
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const rows: { y: number; h: number; parts: typeof items }[] = [];
      for (const it of items) {
        const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, Math.min(r.h, it.h) * 0.45));
        if (row) row.parts.push(it); else rows.push({ y: it.y, h: it.h, parts: [it] });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) {
        r.parts.sort((a, b) => a.x - b.x);
        let text = '';
        let end = -Infinity;
        for (const part of r.parts) {
          const gap = part.x - end;
          if (text && gap > part.h * 0.15) text += gap > part.h * 2 ? '   ' : ' ';
          text += part.s;
          end = part.x + part.w;
        }
        lines.push(text.trim());
      }
      page.cleanup();
    }
  } finally {
    void task.destroy();
  }
  return { lines, pages: doc.numPages };
}

/** Every sheet of an .xlsx file as rows of text, ready for the same column-mapping step as a CSV. */
export async function readSpreadsheet(file: File): Promise<{ name: string; rows: string[][] }[]> {
  const { default: readXlsxFile } = await import('read-excel-file/browser');
  const sheets = await readXlsxFile(file);
  return sheets.map((s) => ({
    name: s.sheet,
    rows: s.data
      .map((row) => row.map((c) => {
        if (c == null) return '';
        if (c instanceof Date) return Number.isNaN(c.getTime()) ? '' : c.toISOString().slice(0, 10);
        if (typeof c === 'number') return String(Math.round(c * 100) / 100);
        return String(c);
      }))
      .filter((row) => row.some((c) => c.trim() !== '')),
  })).filter((s) => s.rows.length > 0);
}

export type FileKind = 'pdf' | 'csv' | 'xlsx' | 'unsupported';
export function fileKind(f: File): FileKind {
  const n = f.name.toLowerCase();
  if (n.endsWith('.pdf') || f.type === 'application/pdf') return 'pdf';
  if (n.endsWith('.csv') || f.type === 'text/csv') return 'csv';
  if (n.endsWith('.xlsx')) return 'xlsx';
  return 'unsupported';
}
