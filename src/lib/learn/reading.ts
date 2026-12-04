// What OpenClaw has read of his material. The first real build read "extracted texts" and never opened a 43-page
// practice workshop or the lecture PDFs that are only pictures, so whole subjects were missing from the map. Every
// file under the card's sources/ now has to be accounted for in a ledger (read whole, in part, or skipped and why,
// and how many questions it holds) before the card can be ready.
//
// The inventory lists the files with what can be told without reading them: a PDF's pages, and which pages have
// next to no text (pictures: slides exported as images, scans), which OpenClaw must look at, not extract. The ledger
// is kept beside card.json in the data dir (reading.json), not in OpenClaw's workspace, so it cannot be edited by hand.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { cardFolder, learnDataDir, LearnError } from './store.ts';

export type FileKind = 'pdf' | 'text' | 'image' | 'notebook' | 'other';
export const READ_STATES = ['whole', 'part', 'skipped'] as const;
export interface ReadingEntry {
  path: string;                        // relative to the card's folder: 'sources/workshop.pdf'
  read: typeof READ_STATES[number];
  why?: string;                        // required unless read is 'whole'
  questions: number;                   // questions in it the target could ask, not already counted in another file
  gives: string;                       // what the file gives the card
  at: string;                          // ISO time it was recorded
}
export interface InventoryFile {
  path: string; bytes: number; kind: FileKind;
  pages?: number; thinPages?: number[];   // PDFs, when pdfinfo and pdftotext are installed
  lines?: number;                         // text files
  entry: ReadingEntry | null;
}

/** A page with less extracted text than this is a picture: it has to be looked at, not read as text. */
export const THIN_PAGE_CHARS = 200;
const TEXT = new Set(['txt', 'md', 'markdown', 'tex', 'csv', 'tsv', 'json', 'py', 'm', 'r', 'jl', 'c', 'cpp', 'h', 'java', 'js', 'ts', 'html', 'xml', 'yaml', 'yml', 'rst', 'log']);
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg', 'heic']);
export function kindOf(file: string): FileKind {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'ipynb') return 'notebook';
  if (IMAGE.has(ext)) return 'image';
  return TEXT.has(ext) ? 'text' : 'other';
}

const readingFile = (id: string) => path.join(learnDataDir(), id, 'reading.json');
const pdfCacheFile = (id: string) => path.join(learnDataDir(), id, 'pdf-facts.json');

export function readLedger(id: string): ReadingEntry[] {
  try {
    const raw = JSON.parse(fs.readFileSync(readingFile(id), 'utf8')) as { entries?: ReadingEntry[] };
    return Array.isArray(raw.entries) ? raw.entries : [];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new LearnError(`The reading ledger of "${id}" could not be read. Check learn/${id}/reading.json.`, 500);
  }
}

/** Every file under the card's sources/, as paths relative to the card's folder; hidden and empty files are left out. */
export function sourceFiles(id: string): { path: string; abs: string; bytes: number; mtime: number }[] {
  const folder = cardFolder(id);
  const out: { path: string; abs: string; bytes: number; mtime: number }[] = [];
  const walk = (rel: string) => {
    let names: fs.Dirent[];
    try { names = fs.readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      if (d.name.startsWith('.')) continue;
      const child = `${rel}/${d.name}`;
      if (d.isDirectory()) walk(child);
      else if (d.isFile()) {
        const stat = fs.statSync(path.join(folder, child));
        if (stat.size > 0) out.push({ path: child, abs: path.join(folder, child), bytes: stat.size, mtime: Math.round(stat.mtimeMs) });
      }
    }
  };
  walk('sources');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Files under sources/ with no ledger entry. Cheap: no file is opened. */
export function unreadFiles(id: string): string[] {
  const read = new Set(readLedger(id).map((e) => e.path));
  return sourceFiles(id).map((f) => f.path).filter((p) => !read.has(p));
}

// ---- A PDF's pages, through poppler's pdfinfo and pdftotext.

let toolsThere: boolean | null = null;
/** Whether pdfinfo and pdftotext can be run here. LEARN_PDF_TOOLS_DISABLED=1 pretends they cannot (tests). */
export function pdfToolsAvailable(): boolean {
  if (process.env.LEARN_PDF_TOOLS_DISABLED === '1') return false;
  if (toolsThere !== null) return toolsThere;
  try {
    execFileSync('pdfinfo', ['-v'], { stdio: 'ignore', timeout: 10_000 });
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore', timeout: 10_000 });
    toolsThere = true;
  } catch (e) {
    // `-v` exits non-zero on some versions; only a missing program means they are not there.
    toolsThere = (e as NodeJS.ErrnoException).code !== 'ENOENT';
  }
  return toolsThere;
}

type PdfFacts = { pages: number; thinPages: number[] } | null;
function pdfFacts(abs: string): PdfFacts {
  try {
    const info = execFileSync('pdfinfo', [abs], { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
    if (!Number.isInteger(pages) || pages < 1) return null;
    // pdftotext ends every page with a form feed, so the text splits into the pages.
    const text = execFileSync('pdftotext', ['-enc', 'UTF-8', abs, '-'], { encoding: 'utf8', timeout: 120_000, maxBuffer: 256 * 1024 * 1024 });
    const each = text.split('\f');
    const thinPages: number[] = [];
    for (let page = 1; page <= pages; page++) if ((each[page - 1] ?? '').replace(/\s+/g, ' ').trim().length < THIN_PAGE_CHARS) thinPages.push(page);
    return { pages, thinPages };
  } catch {
    return null;
  }
}

/** Every file under sources/ with what can be told of it, and its ledger entry. PDF facts are kept until the file changes. */
export function inventory(id: string) {
  const ledger = new Map(readLedger(id).map((e) => [e.path, e]));
  const tools = pdfToolsAvailable();
  let cache: Record<string, { key: string; facts: PdfFacts }> = {};
  try { cache = JSON.parse(fs.readFileSync(pdfCacheFile(id), 'utf8')); } catch { /* none yet */ }
  let cacheChanged = false;
  const files: InventoryFile[] = sourceFiles(id).map((f) => {
    const kind = kindOf(f.path);
    const file: InventoryFile = { path: f.path, bytes: f.bytes, kind, entry: ledger.get(f.path) ?? null };
    if (kind === 'pdf' && tools) {
      const key = `${f.mtime}-${f.bytes}`;
      let facts = cache[f.path]?.key === key ? cache[f.path]!.facts : undefined;
      if (facts === undefined) {
        facts = pdfFacts(f.abs);
        cache[f.path] = { key, facts };
        cacheChanged = true;
      }
      if (facts) Object.assign(file, { pages: facts.pages, thinPages: facts.thinPages });
    }
    if (kind === 'text') {
      try { file.lines = fs.readFileSync(f.abs, 'utf8').split('\n').length; } catch { /* unreadable: no count */ }
    }
    // The entry goes last, so the facts about the file read first.
    const { entry, ...rest } = file;
    return { ...rest, entry };
  });
  if (cacheChanged) writeJsonFileAtomic(pdfCacheFile(id), cache);
  return {
    files,
    unread: files.filter((f) => !f.entry).map((f) => f.path),
    ...(tools ? {} : { note: 'pdfinfo and pdftotext are not installed here, so PDFs carry no pages or thinPages: open each PDF and look at every page yourself.' }),
  };
}

// ---- Recording what was read.

const entrySchema = z.object({
  path: z.string().trim().min(1).max(300),
  read: z.enum(READ_STATES, { errorMap: () => ({ message: 'One of whole, part, skipped.' }) }),
  why: z.string().trim().min(1).max(300).optional(),
  questions: z.number({ invalid_type_error: 'A whole number, 0 or more.' }).int('A whole number, 0 or more.').min(0, 'A whole number, 0 or more.').max(1000),
  gives: z.string().trim().min(1, 'Say in a line what the file gives the card.').max(300, 'At most 300 characters.'),
}).strict();

/** Entries added, or replaced by path. All or nothing: every problem is named by its path. */
export function recordReading(id: string, input: unknown, now = new Date()) {
  if (!Array.isArray(input) || input.length === 0) throw new LearnError('The file must hold a JSON array of entries: [{path, read, why?, questions, gives}].');
  const files = new Set(sourceFiles(id).map((f) => f.path));
  const problems: string[] = [];
  const entries: ReadingEntry[] = [];
  const seen = new Set<string>();
  input.forEach((raw, i) => {
    const named = raw && typeof raw === 'object' && typeof (raw as { path?: unknown }).path === 'string' ? `"${(raw as { path: string }).path}"` : `${i + 1}`;
    const at = `Entry ${named}`;
    const parsed = entrySchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) problems.push(`${at}, ${issue.path.join('.') || 'input'}: ${issue.message === 'Required' ? 'Missing; this field is required.' : issue.message}`);
      return;
    }
    const e = parsed.data;
    const before = problems.length;
    if (!files.has(e.path)) problems.push(`${at}: there is no file "${e.path}" under sources/ in the card's folder. Give the path as \`inventory\` lists it.`);
    if (seen.has(e.path)) problems.push(`${at}: the path is given twice in this file.`);
    seen.add(e.path);
    if (e.read !== 'whole' && !e.why) problems.push(`${at}, why: say why the file was read only in part or skipped.`);
    if (problems.length === before) entries.push({ path: e.path, read: e.read, ...(e.why ? { why: e.why } : {}), questions: e.questions, gives: e.gives, at: now.toISOString() });
  });
  if (problems.length > 0) throw new LearnError(`The reading entries were refused. Nothing was saved. Fix these:\n- ${problems.join('\n- ')}`);
  const ledger = readLedger(id);
  const given = new Map(entries.map((e) => [e.path, e]));
  const replaced = ledger.filter((e) => given.has(e.path)).map((e) => e.path);
  const next = [...ledger.map((e) => given.get(e.path) ?? e), ...entries.filter((e) => !replaced.includes(e.path))];
  writeJsonFileAtomic(readingFile(id), { version: 1, entries: next });
  return { id, added: entries.length - replaced.length, replaced, entries: next.length, unread: unreadFiles(id) };
}

/** How many questions his material holds, by the ledger (files still under sources/ only). */
export function questionsInMaterial(id: string): number {
  const there = new Set(sourceFiles(id).map((f) => f.path));
  return readLedger(id).filter((e) => there.has(e.path)).reduce((sum, e) => sum + e.questions, 0);
}
