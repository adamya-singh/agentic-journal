// What OpenClaw has read of his material: a ledger with one entry per file under the card's sources/. A rebuild
// marked 52 files "read whole" in one call without drawing a page, so an entry now has to show the reading: a PDF
// read whole carries a line for (nearly) every page, an image a line, and every question the file holds is listed
// and given an id ("q7") that an item then carries. A file may be skipped only as a copy of one read whole.
// `read` takes only the files of the current read step (steps.ts), or files already recorded (to correct them).
//
// Kept beside card.json in the data dir (reading.json), not in OpenClaw's workspace, so it is written only here, and
// only under the card's lock (store.ts): parallel runs record their reading and verdicts at the same time.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { pdfFactsOf, pdfToolsAvailable, THIN_PAGE_CHARS } from './pages.ts';
import { cardFolder, learnDataDir, LearnError, withCardLock } from './store.ts';
import type { WebSource } from './types.ts';

export { pdfToolsAvailable, THIN_PAGE_CHARS };

export type FileKind = 'pdf' | 'text' | 'image' | 'notebook' | 'other';
export const READ_STATES = ['whole', 'skipped'] as const;
/** `confirmed`: triage found the material itself poses it (steps.ts), so a source item may carry it. */
export interface LedgerQuestion { id: string; where: string; what: string; confirmed?: boolean }
export interface ReadingEntry {
  path: string;                        // relative to the card's folder: 'sources/workshop.pdf'
  read: typeof READ_STATES[number];
  gives: string;                       // what the file gives the card
  outline?: { page: number; says: string }[];
  questions: LedgerQuestion[];         // the questions in it the target could ask, not listed under another file
  copyOf?: string;                     // a skipped file: the file it is a copy of
  web?: { url: string; title: string }; // a public page a research run saved (its sidecar), so the map can cite it
  at: string;                          // ISO time it was recorded
}
export interface Waiver { id: string; why: string; at: string }
interface Ledger { version: 2; entries: ReadingEntry[]; nextQ: number; waived: Waiver[] }

/** A PDF read whole has outline lines for at least this share of its pages. */
export const OUTLINE_SHARE = 0.9;

const TEXT = new Set(['txt', 'md', 'markdown', 'tex', 'csv', 'tsv', 'json', 'py', 'm', 'r', 'jl', 'c', 'cpp', 'h', 'java', 'js', 'ts', 'html', 'htm', 'xml', 'yaml', 'yml', 'rst', 'log']);
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg', 'heic']);
export function kindOf(file: string): FileKind {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'ipynb') return 'notebook';
  if (IMAGE.has(ext)) return 'image';
  return TEXT.has(ext) ? 'text' : 'other';
}

const readingFile = (id: string) => path.join(learnDataDir(), id, 'reading.json');

/** The ledger as stored. An entry of the first shape (questions as a count) reads with no questions. */
export function readLedgerFile(id: string): Ledger {
  let raw: Partial<Ledger> & { entries?: unknown[] };
  try {
    raw = JSON.parse(fs.readFileSync(readingFile(id), 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 2, entries: [], nextQ: 1, waived: [] };
    throw new LearnError(`The reading ledger of "${id}" could not be read. Check learn/${id}/reading.json.`, 500);
  }
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).map((e) => {
    const entry = e as ReadingEntry;
    return { ...entry, questions: Array.isArray(entry.questions) ? entry.questions : [] };
  });
  const highest = Math.max(0, ...entries.flatMap((e) => e.questions.map((q) => Number(q.id.slice(1)) || 0)));
  return { version: 2, entries, nextQ: Math.max(raw.nextQ ?? 1, highest + 1), waived: Array.isArray(raw.waived) ? raw.waived : [] };
}
export const readLedger = (id: string) => readLedgerFile(id).entries;
/** Ledger last written, in ms; 0 when there is none. Writing it counts as being heard from (watchdog.ts). */
export function ledgerWrittenAt(id: string): number {
  try { return fs.statSync(readingFile(id)).mtimeMs; } catch { return 0; }
}

// ---- Public pages a research run saved: sources/web/<unit>/<file>, each with a sidecar <file>.source.json saying
// where it came from. The sidecar is not material: it is left out of the files, and read beside its page.

export const WEB_DIR = 'sources/web';
export const SIDECAR = '.source.json';
export const isWebPath = (rel: string) => rel.startsWith(`${WEB_DIR}/`);
/** The sidecar of a saved page: where it came from, and when; null for a file that is not one or has none. */
export function webSourceOf(id: string, rel: string): WebSource | null {
  if (!isWebPath(rel)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(cardFolder(id), `${rel}${SIDECAR}`), 'utf8')) as Partial<WebSource>;
    if (typeof raw.url !== 'string' || typeof raw.title !== 'string') return null;
    return { url: raw.url, title: raw.title, fetched: typeof raw.fetched === 'string' ? raw.fetched : '', unit: typeof raw.unit === 'string' ? raw.unit : '' };
  } catch {
    return null;
  }
}

export interface SourceFile { path: string; abs: string; bytes: number; mtime: number; kind: FileKind }
/** Every file under the card's sources/, as paths relative to the card's folder; hidden and empty files, and web pages' sidecars, are left out. */
export function sourceFiles(id: string): SourceFile[] {
  const folder = cardFolder(id);
  const out: SourceFile[] = [];
  const walk = (rel: string) => {
    let names: fs.Dirent[];
    try { names = fs.readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      if (d.name.startsWith('.')) continue;
      if (d.isFile() && d.name.endsWith(SIDECAR)) continue;
      const child = `${rel}/${d.name}`;
      if (d.isDirectory()) walk(child);
      else if (d.isFile()) {
        const stat = fs.statSync(path.join(folder, child));
        if (stat.size > 0) out.push({ path: child, abs: path.join(folder, child), bytes: stat.size, mtime: Math.round(stat.mtimeMs), kind: kindOf(child) });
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
const lineCount = (abs: string) => { try { return fs.readFileSync(abs, 'utf8').split('\n').length; } catch { return undefined; } };

/** Every file under sources/ with what can be told of it, and its ledger entry. */
export function inventory(id: string) {
  const ledger = new Map(readLedger(id).map((e) => [e.path, e]));
  const all = sourceFiles(id);
  const facts = pdfFactsOf(id, all.filter((f) => f.kind === 'pdf'));
  const files = all.map((f) => {
    const pdf = facts.get(f.path);
    return {
      path: f.path, bytes: f.bytes, kind: f.kind,
      ...(pdf ? { pages: pdf.pages, thinPages: pdf.thinPages } : {}),
      ...(f.kind === 'text' ? { lines: lineCount(f.abs) } : {}),
      ...(isWebPath(f.path) ? { web: webSourceOf(id, f.path) } : {}),
      entry: ledger.get(f.path) ?? null,
    };
  });
  return {
    files,
    unread: files.filter((f) => !f.entry).map((f) => f.path),
    ...(pdfToolsAvailable() ? {} : { note: 'pdfinfo, pdftotext and pdftoppm are not installed here, so PDFs carry no pages, thinPages or sheets: open each PDF and look at every page yourself.' }),
  };
}

/** Every question of the ledger, in ledger order (file by file), with the file it is in. */
export function ledgerQuestions(id: string): (LedgerQuestion & { path: string })[] {
  return readLedger(id).flatMap((e) => e.questions.map((q) => ({ id: q.id, path: e.path, where: q.where, what: q.what, ...(q.confirmed ? { confirmed: true } : {}) })));
}

// ---- Recording what was read.

const entrySchema = z.object({
  path: z.string().trim().min(1).max(300),
  read: z.enum(READ_STATES, { errorMap: () => ({ message: 'One of whole or skipped ("part" is gone: read the whole file, or skip a copy of another with copyOf).' }) }),
  gives: z.string().trim().min(1, 'Say in a line what the file gives the card.').max(300, 'At most 300 characters.'),
  outline: z.array(z.object({
    page: z.number().int('A page number.').min(1, 'Pages count from 1.'),
    says: z.string().trim().min(3, 'Say what the page holds, in 3 to 160 characters.').max(160, 'Say what the page holds, in 3 to 160 characters.'),
  }).strict()).max(3000).optional(),
  questions: z.array(z.object({
    where: z.string().trim().min(1, 'Say where it is: "page 7, P02".').max(80, 'At most 80 characters.'),
    what: z.string().trim().min(1, 'Say what it asks.').max(200, 'At most 200 characters.'),
  }).strict()).max(300).optional(),
  copyOf: z.string().trim().min(1).max(300).optional(),
}).strict();

/**
 * Entries added, or replaced by path. All or nothing: every problem is named by its path. `allowed` is what the
 * current read step lists; a file already recorded may always be recorded again. A question keeps its id when its
 * file is recorded again with the same `where`.
 */
export function recordReading(id: string, input: unknown, allowed: ReadonlySet<string>, now = new Date()) {
  if (!Array.isArray(input) || input.length === 0) throw new LearnError('The file must hold a JSON array of entries: [{path, read, gives, outline?, questions?, copyOf?}].');
  return withCardLock(id, () => recordReadingLocked(id, input, allowed, now));
}
function recordReadingLocked(id: string, input: unknown[], allowed: ReadonlySet<string>, now: Date) {
  const ledger = readLedgerFile(id);
  const recorded = new Map(ledger.entries.map((e) => [e.path, e]));
  const files = new Map(sourceFiles(id).map((f) => [f.path, f]));
  const pages = pdfFactsOf(id, [...files.values()].filter((f) => f.kind === 'pdf'));
  const problems: string[] = [];
  const parsed: z.infer<typeof entrySchema>[] = [];
  const seen = new Set<string>();
  input.forEach((raw, i) => {
    const named = raw && typeof raw === 'object' && typeof (raw as { path?: unknown }).path === 'string' ? `"${(raw as { path: string }).path}"` : `${i + 1}`;
    const result = entrySchema.safeParse(raw);
    if (!result.success) {
      for (const issue of result.error.issues) problems.push(`Entry ${named}, ${issue.path.join('.') || 'input'}: ${issue.message === 'Required' ? 'Missing; this field is required.' : issue.message}`);
      return;
    }
    parsed.push(result.data);
  });
  const wholeNow = new Set(parsed.filter((e) => e.read === 'whole').map((e) => e.path));
  for (const e of parsed) {
    const at = `Entry "${e.path}"`;
    const file = files.get(e.path);
    if (seen.has(e.path)) { problems.push(`${at}: the path is given twice in this file.`); continue; }
    seen.add(e.path);
    if (!file) { problems.push(`${at}: there is no file "${e.path}" under sources/ in the card's folder. Give the path as the read step lists it.`); continue; }
    if (!allowed.has(e.path) && !recorded.has(e.path)) {
      problems.push(`${at}: this file is not in the current read step, so it is not recorded now. Record only the files \`begin\` gave this run; the rest come in later steps.`);
      continue;
    }
    if (e.read === 'skipped') {
      if (e.questions?.length) problems.push(`${at}: a skipped file lists no questions; record them under the file read whole.`);
      if (!e.copyOf) {
        if (file.kind !== 'other') problems.push(`${at}: a ${file.kind} file is read whole. Skip one only as a copy of another file under sources/ (give "copyOf").`);
      } else if (e.copyOf === e.path) {
        problems.push(`${at}, copyOf: a file is not a copy of itself.`);
      } else if (!files.has(e.copyOf)) {
        problems.push(`${at}, copyOf: there is no file "${e.copyOf}" under sources/.`);
      } else if (!wholeNow.has(e.copyOf) && recorded.get(e.copyOf)?.read !== 'whole') {
        problems.push(`${at}, copyOf: "${e.copyOf}" has no "whole" entry. Read it whole (now or before), then skip this one as its copy.`);
      }
      continue;
    }
    if (e.copyOf) problems.push(`${at}, copyOf: only a skipped file names what it is a copy of.`);
    const outline = e.outline ?? [];
    if (file.kind === 'pdf') {
      const count = pages.get(e.path)?.pages ?? null;
      if (count !== null) {
        const beyond = outline.find((o) => o.page > count);
        if (beyond) problems.push(`${at}, outline: page ${beyond.page} is past the end; the PDF has ${count} pages.`);
        const covered = new Set(outline.filter((o) => o.page <= count).map((o) => o.page)).size;
        const needed = Math.ceil(OUTLINE_SHARE * count);
        if (covered < needed) problems.push(`${at}, outline: lines for ${covered} of its ${count} pages; give one line for at least ${needed} (90%): what each page holds, from its sheets.`);
      } else if (outline.length === 0) {
        problems.push(`${at}, outline: give one line per page (what each page holds).`);
      }
    }
    if (file.kind === 'image' && outline.length === 0) problems.push(`${at}, outline: give one line ({page: 1, says}) for what the image holds.`);
  }
  if (problems.length > 0) throw new LearnError(`The reading entries were refused. Nothing was saved. Fix these:\n- ${problems.join('\n- ')}`);

  let nextQ = ledger.nextQ;
  const entries: ReadingEntry[] = parsed.map((e) => {
    // A saved web page is read like his files; its entry keeps where it came from.
    const web = webSourceOf(id, e.path);
    // A question keeps its id when its file is recorded again with the same `where`.
    const old = [...(recorded.get(e.path)?.questions ?? [])];
    const questions = (e.questions ?? []).map((q) => {
      const same = old.findIndex((o) => o.where.trim() === q.where);
      const kept = same >= 0 ? old.splice(same, 1)[0]! : null;
      // A question that keeps its id keeps its triage too.
      return { id: kept ? kept.id : `q${nextQ++}`, where: q.where, what: q.what, ...(kept?.confirmed ? { confirmed: true } : {}) };
    });
    return {
      path: e.path, read: e.read, gives: e.gives,
      ...(e.outline?.length ? { outline: [...e.outline].sort((a, b) => a.page - b.page) } : {}),
      questions,
      ...(e.copyOf ? { copyOf: e.copyOf } : {}),
      ...(web ? { web: { url: web.url, title: web.title } } : {}),
      at: now.toISOString(),
    };
  });
  const given = new Map(entries.map((e) => [e.path, e]));
  const replaced = ledger.entries.filter((e) => given.has(e.path)).map((e) => e.path);
  const next = [...ledger.entries.map((e) => given.get(e.path) ?? e), ...entries.filter((e) => !replaced.includes(e.path))];
  const ids = new Set(next.flatMap((e) => e.questions.map((q) => q.id)));
  writeJsonFileAtomic(readingFile(id), { version: 2, entries: next, nextQ, waived: ledger.waived.filter((w) => ids.has(w.id)) });
  return {
    id, added: entries.length - replaced.length, replaced, entries: next.length, unread: unreadFiles(id),
    questions: entries.flatMap((e) => e.questions.map((q) => ({ id: q.id, path: e.path, where: q.where, what: q.what }))),
  };
}

/** A listed question set aside, with why; replaces an earlier waiver of it, and takes back its confirmed mark. */
export function writeWaiver(id: string, q: string, why: string, now = new Date()) {
  return writeVerdicts(id, [], [{ id: q, why }], now);
}
/**
 * Triage's verdicts: `confirm` marks questions the material poses (and takes back any waiver of them); `waive` sets
 * questions aside with why (and takes back their confirmed mark). One write.
 */
export function writeVerdicts(id: string, confirm: string[], waive: { id: string; why: string }[], now = new Date()) {
  return withCardLock(id, () => writeVerdictsLocked(id, confirm, waive, now));
}
function writeVerdictsLocked(id: string, confirm: string[], waive: { id: string; why: string }[], now: Date) {
  const ledger = readLedgerFile(id);
  const yes = new Set(confirm);
  const no = new Set(waive.map((w) => w.id));
  ledger.entries = ledger.entries.map((e) => ({
    ...e,
    questions: e.questions.map((q) => {
      if (yes.has(q.id)) return { ...q, confirmed: true };
      if (no.has(q.id)) return { id: q.id, where: q.where, what: q.what };
      return q;
    }),
  }));
  const at = now.toISOString();
  ledger.waived = [...ledger.waived.filter((w) => !yes.has(w.id) && !no.has(w.id)), ...waive.map((w) => ({ id: w.id, why: w.why, at }))];
  writeJsonFileAtomic(readingFile(id), ledger);
  return ledger.waived;
}
/** Takes waivers back (an item now carries the question). */
export function dropWaivers(id: string, qs: string[]) {
  withCardLock(id, () => {
    const ledger = readLedgerFile(id);
    const keep = ledger.waived.filter((w) => !qs.includes(w.id));
    if (keep.length === ledger.waived.length) return;
    writeJsonFileAtomic(readingFile(id), { ...ledger, waived: keep });
  });
}
