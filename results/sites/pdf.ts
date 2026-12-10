// A one-font PDF holding lines of plain text, for a fake site's file downloads (a syllabus, a project spec...).
import { createHash } from 'node:crypto';

/** The text of every PDF made here, by the SHA-256 of its bytes: what a site that is handed one back can read of it. */
const made = new Map<string, string>();

/** The text of a PDF made here, from its SHA-256 (hex); undefined for any other file. */
export const textOfPdf = (sha256: string): string | undefined => made.get(sha256);

const escape = (line: string) => line.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?');

/** The text, wrapped at about 90 characters, as a PDF of as many pages as it needs. */
export function pdf(text: string): Buffer {
  const lines = text.split('\n').flatMap((line) => {
    const out: string[] = [];
    let rest = line;
    while (rest.length > 90) {
      const cut = rest.lastIndexOf(' ', 90) > 40 ? rest.lastIndexOf(' ', 90) : 90;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    out.push(rest);
    return out;
  });
  const perPage = 50;
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(1, lines.length); i += perPage) pages.push(lines.slice(i, i + perPage));
  const objects: string[] = [];
  // 1 catalog, 2 pages, 3 font, then a page and its content stream for each page
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (const [i, page] of pages.entries()) {
    const stream = ['BT', '/F1 11 Tf', '14 TL', '50 760 Td', ...page.map((line) => `(${escape(line)}) Tj T*`), 'ET'].join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const [i, body] of objects.entries()) {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = Buffer.from(out, 'latin1');
  made.set(createHash('sha256').update(bytes).digest('hex'), text);
  return bytes;
}
