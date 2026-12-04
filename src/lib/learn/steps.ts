// A build is many short runs, each doing one step that the card's saved state names: gather his material, read a
// batch of it into the ledger, write the map, judge in batches which listed questions the material itself poses
// (triage), turn those into items, write items for one thin topic, fix what still stops `ready`, finish. Told to do
// everything in one long run, OpenClaw skimmed and filled in the form; given one deliverable the CLI can check, the
// honest path is the easy one.
//
// The step comes from what is saved, never from a run's memory, so a run that dies loses nothing but itself.
//
// Four steps are parallel (read, triage, source-items, topic-items): their work comes in units (a batch of files, a
// batch of questions, one topic) that several runs do at once, each holding a claim on its own (claims.ts). The rest
// are serial: one run at a time. `allow` picks a unit among those nobody holds; with none left the run is told to wait.
import fs from 'node:fs';
import path from 'node:path';
import { questionsLeft, readyProblems, thinTopics } from './gates.ts';
import { drawPdf, pdfFactsOf, type Sheet } from './pages.ts';
import { readLedger, sourceFiles, unreadFiles, type FileKind, type SourceFile } from './reading.ts';
import { spoilersOf, type Spoiler } from './spoilers.ts';
import { cardFolder } from './store.ts';
import { triageBatch, triageBatchOf, triageQuestions, type TriageQuestion } from './triage.ts';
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
  | { kind: 'wait'; step: ParallelKind; say: string }
  | { kind: 'ready' };
export type StepKind = Exclude<Step['kind'], 'wait'>;
/** The steps several runs do at once, each on its own unit. */
export const PARALLEL_KINDS = ['read', 'triage', 'source-items', 'topic-items'] as const;
export type ParallelKind = typeof PARALLEL_KINDS[number];
export const isParallel = (kind: string): kind is ParallelKind => (PARALLEL_KINDS as readonly string[]).includes(kind);
/** Which units a run may take: a file path (read), a question id (triage, source-items) or a topic id (topic-items). */
export type Allow = (key: string) => boolean;

const textish = (k: FileKind) => k === 'text' || k === 'notebook' || k === 'other';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The next unread files, as much as one run should take: text-like files first (up to 10, or about 200 KB
 * together), then images (up to 12), then PDFs, about 60 pages a run (a longer PDF alone).
 */
export function readBatch(id: string, allow?: Allow): { files: SourceFile[]; left: number; pages: Map<string, number | null> } {
  const unread = new Set(unreadFiles(id));
  return batchOf(id, sourceFiles(id).filter((f) => unread.has(f.path) && (!allow || allow(f.path))));
}
/** The batch readBatch takes from these unread files. */
function batchOf(id: string, all: SourceFile[]): { files: SourceFile[]; left: number; pages: Map<string, number | null> } {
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

/** Counts the pages of the unread PDFs (kept in pdf-facts.json): slow the first time, so it is done before a lock is taken. */
export function warmPdfFacts(id: string) {
  const unread = new Set(unreadFiles(id));
  const pdfs = sourceFiles(id).filter((f) => f.kind === 'pdf' && unread.has(f.path));
  if (pdfs.length > 0) pdfFactsOf(id, pdfs);
}

/** The files the current read step lists (of those `allow` lets in): what `read` accepts besides files already recorded. */
export const readStepPaths = (id: string, allow?: Allow): Set<string> => new Set(readBatch(id, allow).files.map((f) => f.path));

const lineCount = (abs: string) => { try { return fs.readFileSync(abs, 'utf8').split('\n').length; } catch { return undefined; } };

/** What a run reads, before it is prepared (prepareStep draws the PDFs onto sheets, their text marked by page). */
function readFiles(batch: ReturnType<typeof readBatch>): ReadFile[] {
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

/** The kind of step the card is at, from what is saved. Cheap: nothing is drawn and no unit is picked. */
export function stepKind(card: LearnCard): StepKind {
  if (card.status === 'ready') return 'ready';
  const id = card.id;
  if (sourceFiles(id).length === 0) return 'gather';
  if (unreadFiles(id).length > 0) return 'read';
  if (card.topics.length === 0) return 'map';
  const { untriaged, uncarried } = questionsLeft(card);
  if (untriaged.length > 0) return 'triage';
  if (uncarried.some((q) => q.confirmed)) return 'source-items';
  if (thinTopics(card).length > 0) return 'topic-items';
  return readyProblems(card).length > 0 ? 'fix' : 'finish';
}

const waiting = (step: ParallelKind): Step => ({
  kind: 'wait', step,
  say: `Other runs are working on every part of this ${step} step. Do nothing else: end with \`handoff\` now.`,
});

/**
 * The step the card is at. `draw`: prepare what the step needs (draw the PDFs of a read step, write the outline of
 * the map step); `begin` draws, `read` and `tend` only need to know the step. `allow`: in a parallel step, the units
 * the step may hand out (those nobody holds); none allowed and the step is `wait`.
 */
export function stepOf(card: LearnCard, draw = false, allow?: Allow): Step {
  const step = pickStep(card, allow);
  return draw ? prepareStep(card.id, step) : step;
}

function pickStep(card: LearnCard, allow?: Allow): Step {
  const kind = stepKind(card);
  const id = card.id;
  const ok = (key: string) => !allow || allow(key);
  switch (kind) {
    case 'ready': return { kind: 'ready' };
    case 'gather': {
      const folder = cardFolder(id);
      return { kind: 'gather', say: `His material is not in ${folder}/sources/ yet. Copy in every file he pointed to (or save the public pages as text files; with nothing to find, write sources/no-material.md saying so), then \`handoff\`.` };
    }
    case 'read': {
      const batch = readBatch(id, allow);
      if (batch.files.length === 0) return waiting('read');
      const n = batch.files.length;
      return {
        kind: 'read', files: readFiles(batch), left: batch.left,
        say: `Read ${n === 1 ? 'this file' : `these ${n} files`} (a PDF: look at every sheet, one outline line per page; list every question it holds) and record ${n === 1 ? 'it' : 'them'} with \`read\`, then \`handoff\`.${batch.left > 0 ? ` ${plural(batch.left, 'file')} ${batch.left === 1 ? 'waits' : 'wait'} for later runs.` : ''}`,
      };
    }
    case 'map': {
      const { all } = questionsLeft(card);
      const outline = outlinePath(id);
      return { kind: 'map', outline, questions: all.length, say: `Every file is read. Write the map from ${outline} (${plural(all.length, 'question')} listed) and save it with \`save\`, then \`handoff\`.` };
    }
    case 'triage': {
      const triage = triageBatch(card, allow);
      if (triage.questions.length === 0) return waiting('triage');
      const n = triage.questions.length;
      return {
        kind: 'triage', questions: triageQuestions(id, triage.questions, false), left: triage.left,
        say: `Judge ${n === 1 ? 'this question' : `these ${n} questions`} with the page in front of you: "posed" only when the material itself asks it (a practice or exam question, an exercise, an assignment task, a worked example with its own numbers), else "content", "not-askable" or "duplicate" (of a kept id), with why; save the verdicts with \`triage\`, then \`handoff\`.${triage.left > 0 ? ` ${plural(triage.left, 'question')} ${triage.left === 1 ? 'waits' : 'wait'} for later runs.` : ''}`,
      };
    }
    case 'source-items': {
      // Only questions triage confirmed the material poses become source items.
      const confirmed = questionsLeft(card).uncarried.filter((q) => q.confirmed && ok(q.id));
      if (confirmed.length === 0) return waiting('source-items');
      const questions = confirmed.slice(0, ITEMS_PER_RUN).map((q) => ({ id: q.id, path: q.path, where: q.where, what: q.what }));
      return {
        kind: 'source-items', questions, left: confirmed.length - questions.length,
        topics: card.topics.map((t) => ({ id: t.id, name: t.name, importance: t.importance })),
        say: `Write one item for each of these ${plural(questions.length, 'question')} of his material, each carrying its id (origin "source", or "variation" when the question there is incomplete), save them with \`items\`, then \`handoff\`.`,
      };
    }
    case 'topic-items': {
      const thin = thinTopics(card).filter((t) => ok(t.id));
      if (thin.length === 0) return waiting('topic-items');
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
    case 'fix': {
      const problems = readyProblems(card);
      return { kind: 'fix', problems, spoilers: card.items.flatMap(spoilersOf), say: 'Fix what still stops `ready` (listed in "problems"), save the fixes, then `handoff`.' };
    }
    case 'finish': return { kind: 'finish', say: 'Everything `ready` needs is there: run `ready`. No handoff after it.' };
  }
}

/** What a picked step needs in front of the run: the PDFs of a read step drawn, a triage step's pages, the map's outline. Slow: never under a lock. */
export function prepareStep(id: string, step: Step): Step {
  if (step.kind === 'read') {
    return {
      ...step,
      files: step.files.map((f) => {
        if (f.kind !== 'pdf') return f;
        const drawn = drawPdf(id, f.path);
        return drawn ? { ...f, text: drawn.text, sheets: drawn.sheets } : f;
      }),
    };
  }
  if (step.kind === 'triage') return { ...step, questions: triageQuestions(id, step.questions, true) };
  if (step.kind === 'map') writeOutline(id);
  return step;
}

/** The unit a step hands a run: its keys, and for a topic how many main items the topic has when the run's items are in. */
export function unitOf(step: Step): { unit: string[]; want?: number } | null {
  switch (step.kind) {
    case 'read': return { unit: step.files.map((f) => f.path) };
    case 'triage': case 'source-items': return { unit: step.questions.map((q) => q.id) };
    case 'topic-items': return { unit: [step.topic.id], want: step.topic.have + step.write };
    default: return null;
  }
}

/** How many units of the current parallel step `allow` leaves to hand out (0 in a serial step). */
export function unitsLeft(card: LearnCard, allow?: Allow): number {
  const ok = (key: string) => !allow || allow(key);
  const id = card.id;
  switch (stepKind(card)) {
    case 'read': {
      const unread = new Set(unreadFiles(id));
      let rest = sourceFiles(id).filter((f) => unread.has(f.path) && ok(f.path));
      let n = 0;
      while (rest.length > 0) {
        const taken = new Set(batchOf(id, rest).files.map((f) => f.path));
        if (taken.size === 0) break;
        n++;
        rest = rest.filter((f) => !taken.has(f.path));
      }
      return n;
    }
    case 'triage': {
      let rest = questionsLeft(card).untriaged.filter((q) => ok(q.id));
      let n = 0;
      while (rest.length > 0) {
        const taken = new Set(triageBatchOf(rest).questions.map((q) => q.id));
        if (taken.size === 0) break;
        n++;
        rest = rest.filter((q) => !taken.has(q.id));
      }
      return n;
    }
    case 'source-items': return Math.ceil(questionsLeft(card).uncarried.filter((q) => q.confirmed && ok(q.id)).length / ITEMS_PER_RUN);
    case 'topic-items': return thinTopics(card).filter((t) => ok(t.id)).length;
    default: return 0;
  }
}

/**
 * Which keys of a parallel step are still to do: a file unread, a question untriaged (triage) or confirmed and on no
 * item (source-items), a topic still thin and short of `want` main items (topic-items). A claim's keys that are done
 * are its run's deliverable recorded, and are let go (claims.ts).
 */
export function openKeys(card: LearnCard, kind: ParallelKind): (key: string, want?: number) => boolean {
  if (kind === 'read') {
    const unread = new Set(unreadFiles(card.id));
    return (key) => unread.has(key);
  }
  if (kind === 'triage') {
    const open = new Set(questionsLeft(card).untriaged.map((q) => q.id));
    return (key) => open.has(key);
  }
  if (kind === 'source-items') {
    const open = new Set(questionsLeft(card).uncarried.filter((q) => q.confirmed).map((q) => q.id));
    return (key) => open.has(key);
  }
  const thin = new Map(thinTopics(card).map((t) => [t.id, t.have]));
  return (key, want) => thin.has(key) && (want === undefined || thin.get(key)! < want);
}
