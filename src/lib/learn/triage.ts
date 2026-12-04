// Triage: which questions of the ledger the material itself poses. The map run of the first real build was handed
// 300 listed questions at once and kept 224, most of them slide content rewritten as questions; each kept one became
// a "source" item claiming the material asked it. Judging them takes the page in front of the run, so triage goes
// in small batches like reading: up to 30 questions a run, a file's questions together, each with the page it names
// (its text and its drawn PNG) or the lines around it.
//
// A verdict: "posed" marks the question confirmed (source-items hands out only those); "content", "not-askable" and
// "duplicate" waive it, the reason prefixed by the verdict ("content: ..."), so `check` can count them.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { questionsLeft } from './gates.ts';
import { drawPdf, pagesDir } from './pages.ts';
import { kindOf, ledgerQuestions, readLedgerFile, writeVerdicts } from './reading.ts';
import { cardFolder, cardOrRefuse, LearnError, withCardLock } from './store.ts';
import type { LearnCard } from './types.ts';

/** Questions one triage run judges. */
export const TRIAGE_BATCH = 30;
export const VERDICTS = ['posed', 'content', 'not-askable', 'duplicate'] as const;
export type Verdict = typeof VERDICTS[number];
/** A waiver's verdict, from the prefix triage gave its reason; "other" for one waived by hand (`waive`). */
export const verdictOf = (why: string): string => /^(content|not-askable|duplicate):/.exec(why)?.[1] ?? 'other';

export interface TriageQuestion { id: string; path: string; where: string; what: string; page?: number; text?: string; sheet?: string }

/**
 * The next untriaged questions, in ledger order: a file's questions together, whole files while they fit in 30 (a
 * file with more than 30 gives its first 30).
 */
export function triageBatch(card: LearnCard, allow?: (q: string) => boolean) {
  const { untriaged } = questionsLeft(card);
  return triageBatchOf(allow ? untriaged.filter((q) => allow(q.id)) : untriaged);
}
/** The batch triageBatch takes from these questions (in ledger order). */
export function triageBatchOf<Q extends { id: string; path: string }>(untriaged: Q[]) {
  const out: Q[] = [];
  for (let i = 0; i < untriaged.length;) {
    let j = i;
    while (j < untriaged.length && untriaged[j]!.path === untriaged[i]!.path) j++;
    const group = untriaged.slice(i, j);
    if (out.length === 0) out.push(...group.slice(0, TRIAGE_BATCH));
    else if (out.length + group.length <= TRIAGE_BATCH) out.push(...group);
    else break;
    if (out.length >= TRIAGE_BATCH) break;
    i = j;
  }
  return { questions: out, left: untriaged.length - out.length };
}

/** The first page a `where` names: "Page 12", "Pages 31-34", "p. 7", "pp. 3-4", "page 7, P02", "p2, Q1". Never "P02". */
export function firstPage(where: string): number | null {
  const m = /\b(?:pages?|pp?\.)\s*(\d+)/i.exec(where) ?? /\bp\s?(\d+)\b/.exec(where);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 ? n : null;
}

const PAGE_TEXT_CHARS = 1500;
const AROUND = { before: 8, after: 32 } as const;
const LINE_CHARS = 300;
const TEXT_FILE_MAX = 5 * 1024 * 1024;

/** A drawn PDF's text, page by page, from the file drawPdf writes ("--- page N ---" before each page). */
function pagesOfText(file: string): Map<number, string> {
  const pages = new Map<number, string>();
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return pages; }
  const parts = text.split(/^--- page (\d+) ---$/m);
  for (let i = 1; i + 1 < parts.length; i += 2) pages.set(Number(parts[i]), parts[i + 1]!.trim());
  return pages;
}

/** One page of a PDF of the card: its text and its PNG, drawn as the read step draws it when they are not there. */
function pdfPage(id: string, rel: string, page: number, cache: Map<string, Map<number, string> | null>): { text: string; sheet?: string } | null {
  if (!cache.has(rel)) {
    const drawn = drawPdf(id, rel);
    cache.set(rel, drawn ? pagesOfText(drawn.text) : null);
  }
  const pages = cache.get(rel);
  if (!pages || !pages.has(page)) return null;
  const png = path.join(pagesDir(id, rel), `${page}.png`);
  if (!fs.existsSync(png)) {
    // Drawn before, its page PNGs gone: draw it again, once.
    fs.rmSync(path.join(pagesDir(id, rel), 'drawn.json'), { force: true });
    drawPdf(id, rel);
  }
  const text = pages.get(page)!;
  return { text: text.length > PAGE_TEXT_CHARS ? `${text.slice(0, PAGE_TEXT_CHARS)}…` : text, ...(fs.existsSync(png) ? { sheet: png } : {}) };
}

/** A text file's lines; a notebook's cell sources, each cell after a "# --- cell N ---" line (counted from 0). */
function linesOf(abs: string, notebook: boolean): string[] | null {
  try {
    if (fs.statSync(abs).size > TEXT_FILE_MAX) return null;
    const raw = fs.readFileSync(abs, 'utf8');
    if (!notebook) return raw.split('\n');
    const cells = (JSON.parse(raw) as { cells?: { source?: string | string[] }[] }).cells ?? [];
    return cells.flatMap((c, i) => [`# --- cell ${i} ---`, ...(Array.isArray(c.source) ? c.source.join('') : String(c.source ?? '')).split('\n')]);
  } catch {
    return null;
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LABEL = /^(?:questions?|exercises?|problems?|tasks?|parts?|sections?|slides?|cells?|lines?|pages?)\s+/i;

/** The line a `where` points at: "Lines 48-63", "Cell 34", "Page 4" (a text with page marks), or a label in it. -1 when none. */
function locate(lines: string[], where: string, notebook: boolean): number {
  const line = /\blines?\s*(\d+)/i.exec(where);
  if (line && Number(line[1]) >= 1 && Number(line[1]) <= lines.length) return Number(line[1]) - 1;
  const cell = notebook ? /\bcells?\s*(\d+)/i.exec(where) : null;
  if (cell) {
    const at = lines.indexOf(`# --- cell ${Number(cell[1])} ---`);
    if (at >= 0) return at;
  }
  const page = firstPage(where);
  if (page !== null) {
    const mark = new RegExp(`^\\s*-+\\s*page\\s+${page}\\s*-+\\s*$`, 'i');
    const at = lines.findIndex((l) => mark.test(l));
    if (at >= 0) return at;
  }
  // Its labels, the last (most particular) first: "Part A, Question P1" looks for "Question P1", then "P1", then "Part A".
  for (const part of where.split(',').map((p) => p.trim()).reverse()) {
    for (const words of [part, part.replace(LABEL, '')]) {
      if (words.length < 2) continue;
      const re = new RegExp(`${/^\w/.test(words) ? '\\b' : ''}${escape(words)}${/\w$/.test(words) ? '\\b' : ''}`, 'i');
      const at = lines.findIndex((l) => re.test(l));
      if (at >= 0) return at;
    }
  }
  return -1;
}

/** About 40 lines around where the question is, or undefined when it cannot be found. */
function textAround(lines: string[] | null, where: string, notebook: boolean): string | undefined {
  if (!lines) return undefined;
  const at = locate(lines, where, notebook);
  if (at < 0) return undefined;
  return lines.slice(Math.max(0, at - AROUND.before), at + AROUND.after)
    .map((l) => (l.length > LINE_CHARS ? `${l.slice(0, LINE_CHARS)}…` : l)).join('\n').trim() || undefined;
}

/**
 * The batch with what each question needs in front of the run: a PDF question naming a page gets `page`, that page's
 * `text` and its PNG (`sheet`); a text or notebook question the lines around it; an image question the image.
 */
export function triageQuestions(id: string, batch: ReturnType<typeof triageBatch>['questions'], draw: boolean): TriageQuestion[] {
  const folder = cardFolder(id);
  const pdfs = new Map<string, Map<number, string> | null>();
  const texts = new Map<string, string[] | null>();
  return batch.map((q) => {
    const out: TriageQuestion = { id: q.id, path: q.path, where: q.where, what: q.what };
    if (!draw) return out;
    const kind = kindOf(q.path);
    if (kind === 'pdf') {
      const page = firstPage(q.where);
      const drawn = page === null ? null : pdfPage(id, q.path, page, pdfs);
      // A picture page has no text: its PNG says it all.
      if (page !== null && drawn) Object.assign(out, { page }, drawn.text ? { text: drawn.text } : {}, drawn.sheet ? { sheet: drawn.sheet } : {});
    } else if (kind === 'image') {
      out.sheet = path.join(folder, q.path);
    } else if (kind === 'text' || kind === 'notebook') {
      if (!texts.has(q.path)) texts.set(q.path, linesOf(path.join(folder, q.path), kind === 'notebook'));
      const text = textAround(texts.get(q.path)!, q.where, kind === 'notebook');
      if (text) out.text = text;
    }
    return out;
  });
}

// ---- Recording verdicts.

const WHY = 'Say why in 3 to 200 characters.';
const verdictSchema = z.object({
  id: z.string().trim().regex(/^q\d+$/, 'A question id from the reading ledger, like "q7".'),
  verdict: z.enum(VERDICTS, { errorMap: () => ({ message: 'One of posed, content, not-askable or duplicate.' }) }),
  why: z.string().trim().min(3, WHY).max(200, WHY).optional(),
  of: z.string().trim().regex(/^q\d+$/, 'A question id from the reading ledger, like "q7".').optional(),
}).strict();

/**
 * Triage's verdicts, all or nothing, every problem named by its id. Accepted for the questions of the current triage
 * step (`inStep`: those runs hold and the next batch; by default the next batch) and for questions already judged
 * (confirmed, waived or carried), to correct them. Under the card's lock.
 */
export function recordTriage(id: string, input: unknown, now = new Date(), inStep?: ReadonlySet<string>) {
  return withCardLock(id, () => recordTriageLocked(id, input, now, inStep));
}
function recordTriageLocked(id: string, input: unknown, now: Date, inStep?: ReadonlySet<string>) {
  const card = cardOrRefuse(id);
  if (card.status !== 'building' && card.status !== 'ready') {
    throw new LearnError(`"${card.id}" is ${card.status}: run \`learn begin --id ${card.id}\` first, then triage.`, 409);
  }
  if (!Array.isArray(input) || input.length === 0) throw new LearnError('The file must hold a JSON array of verdicts: [{id, verdict: "posed"|"content"|"not-askable"|"duplicate", why, of?}].');
  const questions = new Map(ledgerQuestions(id).map((q) => [q.id, q]));
  const waivedBefore = new Set(readLedgerFile(id).waived.map((w) => w.id));
  const carrier = new Map(card.items.flatMap((i) => (i.carries ? [[i.carries, i.slug] as const] : [])));
  const step = inStep ?? new Set(triageBatch(card).questions.map((q) => q.id));
  const judged = (q: string) => !!questions.get(q)?.confirmed || waivedBefore.has(q) || carrier.has(q);

  const problems: string[] = [];
  const parsed: z.infer<typeof verdictSchema>[] = [];
  input.forEach((raw, i) => {
    const named = raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string' ? `"${(raw as { id: string }).id}"` : `${i + 1}`;
    const result = verdictSchema.safeParse(raw);
    if (!result.success) {
      for (const issue of result.error.issues) problems.push(`Verdict ${named}, ${issue.path.join('.') || 'input'}: ${issue.message === 'Required' ? 'Missing; this field is required.' : issue.message}`);
      return;
    }
    parsed.push(result.data);
  });
  // What is waived once these verdicts are in: a duplicate's `of` may not be.
  const waivedAfter = new Set(waivedBefore);
  for (const v of parsed) { if (v.verdict === 'posed') waivedAfter.delete(v.id); else waivedAfter.add(v.id); }
  const seen = new Set<string>();
  for (const v of parsed) {
    const at = `Verdict "${v.id}"`;
    if (seen.has(v.id)) { problems.push(`${at}: the id is given twice in this file.`); continue; }
    seen.add(v.id);
    if (!questions.has(v.id)) { problems.push(`${at}: there is no question ${v.id} in the reading ledger.`); continue; }
    if (!step.has(v.id) && !judged(v.id)) {
      problems.push(`${at}: ${v.id} is not in the current triage step, so it is not judged now. Judge only the questions \`begin\` gave this run (or correct one judged before); the rest come in later steps.`);
      continue;
    }
    if (v.verdict !== 'posed' && !v.why) problems.push(`${at}, why: a "${v.verdict}" verdict says why, in 3 to 200 characters.`);
    if (v.verdict !== 'posed' && carrier.has(v.id)) problems.push(`${at}: item "${carrier.get(v.id)}" carries ${v.id}, so it is not waived. Drop the item (or its "carries") first.`);
    if (v.verdict === 'duplicate') {
      if (!v.of) problems.push(`${at}, of: name the question it duplicates ("of": "q12"), one that is kept.`);
      else if (v.of === v.id) problems.push(`${at}, of: a question is not a duplicate of itself.`);
      else if (!questions.has(v.of)) problems.push(`${at}, of: there is no question ${v.of} in the reading ledger.`);
      else if (waivedAfter.has(v.of)) problems.push(`${at}, of: ${v.of} is waived (before, or by this file); a duplicate names the question that is kept.`);
    } else if (v.of) {
      problems.push(`${at}, of: only a "duplicate" verdict names the question it duplicates.`);
    }
  }
  if (problems.length > 0) throw new LearnError(`The verdicts were refused. Nothing was saved. Fix these:\n- ${problems.join('\n- ')}`);

  const confirm = parsed.filter((v) => v.verdict === 'posed').map((v) => v.id);
  const waive = parsed.filter((v) => v.verdict !== 'posed').map((v) => ({
    id: v.id,
    why: `${v.verdict}: ${v.why!}${v.verdict === 'duplicate' && !new RegExp(`\\b${v.of}\\b`).test(v.why!) ? ` (of ${v.of})` : ''}`,
  }));
  writeVerdicts(id, confirm, waive, now);
  // How many are left to judge, after these.
  return { id, confirmed: confirm.length, waived: waive.length, untriaged: questionsLeft(cardOrRefuse(id)).untriaged.length };
}
