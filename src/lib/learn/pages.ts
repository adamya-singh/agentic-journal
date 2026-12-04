// A PDF of his material made into something a run can actually look at: its pages counted, its text extracted with
// the page breaks marked, and every page drawn onto contact sheets (six pages a sheet, each labelled with its page
// number). The rebuild showed that a model told to "read" a 718-page folder skims extracted text and marks it all
// read; with the sheets in front of it, looking at every page is the easy path. Poppler (pdfinfo, pdftotext,
// pdftoppm) does the reading and drawing, ImageMagick's montage the sheets; without montage each page is its own PNG.
//
// Everything drawn is kept under the card's work/pages/<pdf name>/ in OpenClaw's workspace and reused until the PDF
// changes; only the files of the current read step are drawn. Parallel runs may draw at once: each draws into a
// folder of its own and puts it in place under the card's lock, so a PDF drawn twice at once is drawn whole once.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { cardFolder, learnDataDir, withCardLock } from './store.ts';

/** A page with less extracted text than this is a picture: it has to be looked at, not read as text. */
export const THIN_PAGE_CHARS = 200;
/** Pages a contact sheet holds (2 across, 3 down). */
export const SHEET_PAGES = 6;

const has = new Map<string, boolean>();
function installed(program: string, versionArg: string): boolean {
  if (has.has(program)) return has.get(program)!;
  let there: boolean;
  try {
    execFileSync(program, [versionArg], { stdio: 'ignore', timeout: 10_000 });
    there = true;
  } catch (e) {
    // Some print their version and exit non-zero; only a missing program means it is not there.
    there = (e as NodeJS.ErrnoException).code !== 'ENOENT';
  }
  has.set(program, there);
  return there;
}
/** Whether poppler can be run here. LEARN_PDF_TOOLS_DISABLED=1 pretends it cannot (tests). */
export const pdfToolsAvailable = () => process.env.LEARN_PDF_TOOLS_DISABLED !== '1' && installed('pdfinfo', '-v') && installed('pdftotext', '-v') && installed('pdftoppm', '-v');
const montageAvailable = () => process.env.LEARN_MONTAGE_DISABLED !== '1' && installed('montage', '-version');

export type PdfFacts = { pages: number; thinPages: number[] } | null;
const factsFile = (id: string) => path.join(learnDataDir(), id, 'pdf-facts.json');

/** A PDF's pages split out of pdftotext's output (it ends every page with a form feed). */
function pdfText(abs: string): string[] {
  const text = execFileSync('pdftotext', ['-enc', 'UTF-8', abs, '-'], { encoding: 'utf8', timeout: 300_000, maxBuffer: 512 * 1024 * 1024 });
  return text.split('\f');
}
function readFacts(abs: string): PdfFacts {
  try {
    const info = execFileSync('pdfinfo', [abs], { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
    if (!Number.isInteger(pages) || pages < 1) return null;
    const each = pdfText(abs);
    const thinPages: number[] = [];
    for (let page = 1; page <= pages; page++) if ((each[page - 1] ?? '').replace(/\s+/g, ' ').trim().length < THIN_PAGE_CHARS) thinPages.push(page);
    return { pages, thinPages };
  } catch {
    return null;
  }
}

/**
 * Pages and picture pages of the card's PDFs, by path relative to the card's folder, kept in the data dir until a
 * file changes. Null for a PDF that could not be read, and for every PDF when poppler is not here.
 */
export function pdfFactsOf(id: string, files: { path: string; abs: string; bytes: number; mtime: number }[]): Map<string, PdfFacts> {
  const out = new Map<string, PdfFacts>();
  if (!pdfToolsAvailable()) return out;
  type Cache = Record<string, { key: string; facts: PdfFacts }>;
  const read = (): Cache => { try { return JSON.parse(fs.readFileSync(factsFile(id), 'utf8')); } catch { return {}; } };
  const cache = read();
  const fresh: Cache = {};
  for (const f of files) {
    const key = `${f.mtime}-${f.bytes}`;
    if (cache[f.path]?.key !== key) fresh[f.path] = { key, facts: readFacts(f.abs) };
    out.set(f.path, (fresh[f.path] ?? cache[f.path])!.facts);
  }
  // Counted outside the lock (slow); merged into what other runs counted meanwhile under it.
  if (Object.keys(fresh).length > 0) withCardLock(id, () => writeJsonFileAtomic(factsFile(id), { ...read(), ...fresh }));
  return out;
}

/** The folder a PDF's drawings go in: its path under sources/, flattened ("lecture-notes/09-vae.pdf" → "lecture-notes__09-vae"). */
export const pagesDirName = (rel: string) => rel.replace(/^sources\//, '').replace(/\.pdf$/i, '').split('/').join('__');
export const pagesDir = (id: string, rel: string) => path.join(cardFolder(id), 'work', 'pages', pagesDirName(rel));

export interface Sheet { file: string; pages: [number, number] }
export interface DrawnPdf { text: string; sheets: Sheet[] }

/** What drawn.json in `dir` says was drawn, when it was drawn from this version of the PDF and its files are there. */
function drawnOf(dir: string, key: string): DrawnPdf | null {
  try {
    const done = JSON.parse(fs.readFileSync(path.join(dir, 'drawn.json'), 'utf8')) as { key: string } & DrawnPdf;
    if (done.key === key && fs.existsSync(done.text) && done.sheets.every((s) => fs.existsSync(s.file))) return { text: done.text, sheets: done.sheets };
  } catch { /* not drawn yet */ }
  return null;
}

/**
 * A PDF's text (page breaks marked "--- page N ---") and its contact sheets, drawn once per version of the file.
 * Null when poppler is not here or the PDF cannot be read.
 */
export function drawPdf(id: string, rel: string): DrawnPdf | null {
  if (!pdfToolsAvailable()) return null;
  const abs = path.join(cardFolder(id), rel);
  let stat: fs.Stats;
  try { stat = fs.statSync(abs); } catch { return null; }
  const dir = pagesDir(id, rel);
  const key = `${Math.round(stat.mtimeMs)}-${stat.size}`;
  const done = drawnOf(dir, key);
  if (done) return done;
  // Drawn in a folder of this process's own; the files are named as they will be once it is put in place.
  const tmp = `${dir}.drawing-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const final = (file: string) => path.join(dir, path.basename(file));
  const trash: string[] = [tmp];
  try {
    fs.mkdirSync(tmp, { recursive: true });
    // The text, with each page marked, so a page of the text and a page of the sheets can be matched.
    const each = pdfText(abs);
    const info = execFileSync('pdfinfo', [abs], { encoding: 'utf8', timeout: 60_000 });
    const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]) || Math.max(1, each.length - 1);
    fs.writeFileSync(path.join(tmp, 'text.txt'), Array.from({ length: pages }, (_, i) => `--- page ${i + 1} ---\n${(each[i] ?? '').trimEnd()}\n`).join('\n'));
    // Every page as a PNG named by its number ("7.png"), so montage's %t label reads "page 7".
    execFileSync('pdftoppm', ['-png', '-scale-to', '800', abs, path.join(tmp, 'p')], { stdio: 'ignore', timeout: 900_000 });
    const drawn = new Map<number, string>();
    for (const name of fs.readdirSync(tmp)) {
      const m = /^p-0*(\d+)\.png$/.exec(name);
      if (!m) continue;
      const to = path.join(tmp, `${Number(m[1])}.png`);
      fs.renameSync(path.join(tmp, name), to);
      drawn.set(Number(m[1]), to);
    }
    const numbers = [...drawn.keys()].sort((a, b) => a - b);
    const sheets: Sheet[] = [];
    if (montageAvailable()) {
      for (let i = 0; i < numbers.length; i += SHEET_PAGES) {
        const group = numbers.slice(i, i + SHEET_PAGES);
        const from = group[0]!, to = group.at(-1)!;
        const file = path.join(tmp, `sheet-${from}-${to}.png`);
        execFileSync('montage', ['-label', 'page %t', '-pointsize', '22', ...group.map((n) => drawn.get(n)!), '-tile', '2x3', '-geometry', '+8+8', file], { stdio: 'ignore', timeout: 300_000 });
        sheets.push({ file: final(file), pages: [from, to] });
      }
    } else {
      for (const n of numbers) sheets.push({ file: final(drawn.get(n)!), pages: [n, n] });
    }
    const result: DrawnPdf = { text: final('text.txt'), sheets };
    fs.writeFileSync(path.join(tmp, 'drawn.json'), JSON.stringify({ key, ...result }, null, 2));
    // Put in place, unless another run drew the same version meanwhile (then its drawing stands and this one goes).
    return withCardLock(id, () => {
      const other = drawnOf(dir, key);
      if (other) return other;
      if (fs.existsSync(dir)) {
        const old = `${dir}.old-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
        fs.renameSync(dir, old);
        trash.push(old);
      }
      fs.renameSync(tmp, dir);
      return result;
    });
  } catch (e) {
    console.error(`learn: could not draw ${rel}:`, e instanceof Error ? e.message : e);
    return null;
  } finally {
    for (const t of trash) fs.rmSync(t, { recursive: true, force: true });
  }
}
