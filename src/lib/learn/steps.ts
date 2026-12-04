// A build is many short runs, each doing one step that the card's saved state names: gather his material, read a
// batch of it into the ledger, write the map, judge in batches which listed questions the material itself poses
// (triage), turn those into items, write items for one thin topic, fix what still stops `ready`, finish. Told to do
// everything in one long run, OpenClaw skimmed and filled in the form; given one deliverable the CLI can check, the
// honest path is the easy one.
//
// The step comes from what is saved, never from a run's memory, so a run that dies loses nothing but itself.
import fs from 'node:fs';
import path from 'node:path';
import { questionsLeft, readyProblems, thinTopics } from './gates.ts';
import { drawPdf, pdfFactsOf, type Sheet } from './pages.ts';
import { readLedger, sourceFiles, unreadFiles, type FileKind, type SourceFile } from './reading.ts';
import { spoilersOf, type Spoiler } from './spoilers.ts';
import { cardFolder } from './store.ts';
import { triageBatch, triageQuestions, type TriageQuestion } from './triage.ts';
import type { Difficulty } from '../practice/types.ts';
import type { ItemOrigin, LearnCard } from './types.ts';

/** How long one run should take, in minutes; its hard limit is BUILD_TIMEOUT_SECONDS (requests.ts). */
export const RUN_MINUTES = 25;
/** One read step: up to this many text files (or this many bytes together), images, or PDF pages. */
export const READ_BATCH = { textFiles: 10, textBytes: 200 * 1024, images: 12, pdfPages: 60 } as const;
/** Items one run writes. */
export const ITEMS_PER_RUN = 8;

export interface ReadFile { path: string; kind: FileKind; bytes: number; lines?: number; pages?: number; text?: string; sheets?: Sheet[] }
export type Step =
  | { kind: 'gather'; say: string }
  | { kind: 'read'; files: ReadFile[]; left: number; say: string }
  | { kind: 'map'; outline: string; questions: number; say: string }
  | { kind: 'triage'; questions: TriageQuestion[]; left: number; say: string }
  | { kind: 'source-items'; questions: { id: string; path: string; where: string; what: string }[]; left: number; topics: { id: string; name: string; importance: number }[]; say: string }
  | { kind: 'topic-items'; topic: { id: string; name: string; importance: number; about: string; where: string; have: number; need: number }; write: number; has: { slug: string; title: string; difficulty: Difficulty; origin: ItemOrigin; kind: string }[]; say: string }
  | { kind: 'fix'; problems: string[]; spoilers: Spoiler[]; say: string }
  | { kind: 'finish'; say: string }
  | { kind: 'ready' };

const textish = (k: FileKind) => k === 'text' || k === 'notebook' || k === 'other';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The next unread files, as much as one run should take: text-like files first (up to 10, or about 200 KB
 * together), then images (up to 12), then PDFs, about 60 pages a run (a longer PDF alone).
 */
export function readBatch(id: string): { files: SourceFile[]; left: number; pages: Map<string, number | null> } {
  const unread = new Set(unreadFiles(id));
  const all = sourceFiles(id).filter((f) => unread.has(f.path));
  const pages = new Map<string, number | null>();
  let files: SourceFile[] = [];
  const texts = all.filter((f) => textish(f.kind));
  const images = all.filter((f) => f.kind === 'image');
  if (texts.length > 0) {
    let bytes = 0;
    for (const f of texts) {
      if (files.length >= READ_BATCH.textFiles || (files.length > 0 && bytes + f.bytes > READ_BATCH.textBytes)) break;
      files.push(f);
      bytes += f.bytes;
    }
  } else if (images.length > 0) {
    files = images.slice(0, READ_BATCH.images);
  } else {
    const pdfs = all.filter((f) => f.kind === 'pdf');
    const facts = pdfFactsOf(id, pdfs);
    let sum = 0;
    for (const f of pdfs) {
      // A PDF whose pages cannot be counted is taken alone.
      const n = facts.get(f.path)?.pages ?? null;
      const weight = n ?? READ_BATCH.pdfPages;
      if (files.length > 0 && sum + weight > READ_BATCH.pdfPages) break;
      files.push(f);
      pages.set(f.path, n);
      sum += weight;
    }
  }
  return { files, left: all.length - files.length, pages };
}

/** The files the current read step lists: what `read` accepts besides files already recorded. */
export const readStepPaths = (id: string): Set<string> => new Set(readBatch(id).files.map((f) => f.path));

const lineCount = (abs: string) => { try { return fs.readFileSync(abs, 'utf8').split('\n').length; } catch { return undefined; } };

/** What a run reads: the PDFs drawn onto sheets with their text marked by page, the images as they are. */
function readFiles(id: string, batch: ReturnType<typeof readBatch>, draw: boolean): ReadFile[] {
  return batch.files.map((f) => {
    const base: ReadFile = { path: f.path, kind: f.kind, bytes: f.bytes };
    if (f.kind === 'text' || f.kind === 'notebook') {
      const lines = lineCount(f.abs);
      if (lines !== undefined) base.lines = lines;
    }
    if (f.kind === 'image') base.sheets = [{ file: f.abs, pages: [1, 1] }];
    if (f.kind === 'pdf') {
      const n = batch.pages.get(f.path);
      if (n) base.pages = n;
      const drawn = draw ? drawPdf(id, f.path) : null;
      if (drawn) Object.assign(base, { text: drawn.text, sheets: drawn.sheets });
    }
    return base;
  });
}

/** work/outline.md: what the ledger says of every file, the questions with their ids; the map is written from it. */
export const outlinePath = (id: string) => path.join(cardFolder(id), 'work', 'outline.md');
export function writeOutline(id: string): string {
  const lines: string[] = [`# What his material holds (from the reading ledger)`, ''];
  for (const e of readLedger(id)) {
    lines.push(`## ${e.path}`, '');
    if (e.read === 'skipped') {
      lines.push(`Skipped: a copy of ${e.copyOf ?? '(nothing named)'}. ${e.gives}`, '');
      continue;
    }
    lines.push(`Gives: ${e.gives}`, '');
    if (e.outline?.length) lines.push('Pages:', ...e.outline.map((o) => `- p${o.page}: ${o.says}`), '');
    if (e.questions.length) lines.push('Questions:', ...e.questions.map((q) => `- ${q.id} (${q.where}): ${q.what}`), '');
  }
  const file = outlinePath(id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n'));
  return file;
}

/**
 * The step the card is at. `draw`: prepare what the step needs (draw the PDFs of a read step, write the outline of
 * the map step); `begin` draws, `read` and `tend` only need to know the step.
 */
export function stepOf(card: LearnCard, draw = false): Step {
  if (card.status === 'ready') return { kind: 'ready' };
  const id = card.id;
  const folder = cardFolder(id);
  if (sourceFiles(id).length === 0) {
    return { kind: 'gather', say: `His material is not in ${folder}/sources/ yet. Copy in every file he pointed to (or save the public pages as text files; with nothing to find, write sources/no-material.md saying so), then \`handoff\`.` };
  }
  const batch = readBatch(id);
  if (batch.files.length > 0) {
    const n = batch.files.length;
    return {
      kind: 'read', files: readFiles(id, batch, draw), left: batch.left,
      say: `Read ${n === 1 ? 'this file' : `these ${n} files`} (a PDF: look at every sheet, one outline line per page; list every question it holds) and record ${n === 1 ? 'it' : 'them'} with \`read\`, then \`handoff\`.${batch.left > 0 ? ` ${plural(batch.left, 'file')} ${batch.left === 1 ? 'waits' : 'wait'} for later runs.` : ''}`,
    };
  }
  const { all, uncarried } = questionsLeft(card);
  if (card.topics.length === 0) {
    const outline = draw ? writeOutline(id) : outlinePath(id);
    return { kind: 'map', outline, questions: all.length, say: `Every file is read. Write the map from ${outline} (${plural(all.length, 'question')} listed) and save it with \`save\`, then \`handoff\`.` };
  }
  const triage = triageBatch(card);
  if (triage.questions.length > 0) {
    const n = triage.questions.length;
    return {
      kind: 'triage', questions: triageQuestions(id, triage.questions, draw), left: triage.left,
      say: `Judge ${n === 1 ? 'this question' : `these ${n} questions`} with the page in front of you: "posed" only when the material itself asks it (a practice or exam question, an exercise, an assignment task, a worked example with its own numbers), else "content", "not-askable" or "duplicate" (of a kept id), with why; save the verdicts with \`triage\`, then \`handoff\`.${triage.left > 0 ? ` ${plural(triage.left, 'question')} ${triage.left === 1 ? 'waits' : 'wait'} for later runs.` : ''}`,
    };
  }
  // Only questions triage confirmed the material poses become source items.
  const confirmed = uncarried.filter((q) => q.confirmed);
  if (confirmed.length > 0) {
    const questions = confirmed.slice(0, ITEMS_PER_RUN).map((q) => ({ id: q.id, path: q.path, where: q.where, what: q.what }));
    return {
      kind: 'source-items', questions, left: confirmed.length - questions.length,
      topics: card.topics.map((t) => ({ id: t.id, name: t.name, importance: t.importance })),
      say: `Write one item for each of these ${plural(questions.length, 'question')} of his material, each carrying its id (origin "source", or "variation" when the question there is incomplete), save them with \`items\`, then \`handoff\`.`,
    };
  }
  const thin = thinTopics(card);
  if (thin.length > 0) {
    const order = new Map(card.topics.map((t, i) => [t.id, i]));
    const at = [...thin].sort((a, b) => card.topics[order.get(b.id)!]!.importance - card.topics[order.get(a.id)!]!.importance || order.get(a.id)! - order.get(b.id)!)[0]!;
    const t = card.topics[order.get(at.id)!]!;
    const write = Math.min(at.need - at.have, ITEMS_PER_RUN);
    return {
      kind: 'topic-items',
      topic: { id: t.id, name: t.name, importance: t.importance, about: t.about, where: t.companies, have: at.have, need: at.need },
      write,
      has: card.items.filter((i) => i.topics[0] === t.id).map((i) => ({ slug: i.slug, title: i.title, difficulty: i.difficulty, origin: i.origin, kind: i.kind })),
      say: `Write ${plural(write, 'item')} whose main topic is "${t.name}" (it has ${at.have} of the ${at.need} its importance calls for), each unlike the ones it has; save them with \`items\`, then \`handoff\`.`,
    };
  }
  const problems = readyProblems(card);
  if (problems.length > 0) {
    return { kind: 'fix', problems, spoilers: card.items.flatMap(spoilersOf), say: 'Fix what still stops `ready` (listed in "problems"), save the fixes, then `handoff`.' };
  }
  return { kind: 'finish', say: 'Everything `ready` needs is there: run `ready`. No handoff after it.' };
}
