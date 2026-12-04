// A build is many short runs, each doing one step that the card's saved state names: take in his request (intake:
// what the card is for, where its material comes from, what to ask him), gather his material, look things up on the
// web (research), read a
// batch of it into the ledger, write the map, judge in batches which listed questions the material itself poses
// (triage), record which of them the test is drawn from (models), turn those into items, write items for one thin
// topic, write variations of the model questions, fix what still stops `ready` item by item, solve every item again
// blind (solve.ts), fix the disagreements the solves found, finish. Told to do
// everything in one long run, OpenClaw skimmed and filled in the form; given one deliverable the CLI can check, the
// honest path is the easy one.
//
// The step comes from what is saved, never from a run's memory, so a run that dies loses nothing but itself.
//
// Eight steps are parallel (research, read, triage, source-items, topic-items, variations, solve, fix): their work comes
// in units (one thing to look up, a batch of files, a batch of questions, one topic, one heavy model question or a few
// light ones, a batch of items to solve or to fix, or what the card as a whole lacks) that
// several runs do at once, each holding a claim on its own (claims.ts). The rest
// are serial: one run at a time. `allow` picks a unit among those nobody holds; with none left the run is told to wait.
// While a question to him that the build cannot go on without is open, the step is `wait-answer`: no run is launched.
import fs from 'node:fs';
import path from 'node:path';
import { CARD_UNIT, fixFirst, fixWork, questionsLeft, thinTopics, type ItemFix } from './gates.ts';
import { drawPdf, pdfFactsOf, type Sheet } from './pages.ts';
import { isWebPath, readLedger, sourceFiles, unreadFiles, webSourceOf, type FileKind, type SourceFile } from './reading.ts';
import { askView, gatherDue, intakeDue, RESEARCH, researchLeft, webPages } from './intake.ts';
import { spoilersOf, type Spoiler } from './spoilers.ts';
import { formOf, type FormProblem, formSentence } from './form.ts';
import { currentSolve, disagreeRounds, lastRound, SOLVE_BATCH, solveBatchOf, solveTask, toSolve, type SolveTask } from './solve.ts';
import { blockingAsks, cardFolder, cardOrRefuse } from './store.ts';
import { confirmedQuestions, mappedPoints, modelCandidates, needsModels, needsPoints, paceMisses, paceRange, pointless, pointsEvidence, POINTS_HOW, variationBatchOf, variationsLeft, type ModelFile, type PointsEvidence, type VariationWant } from './models.ts';
import { triageBatch, triageBatchOf, triageQuestions, type TriageQuestion } from './triage.ts';
import type { Difficulty } from '../practice/types.ts';
import type { PostBlock } from '../experiments/types.ts';
import type { ItemOrigin, LearnAskView, LearnCard, LearnPace, WebSource } from './types.ts';

/** How long one run should take, in minutes; its hard limit is BUILD_TIMEOUT_SECONDS (requests.ts). */
export const RUN_MINUTES = 25;
/** One read step: up to this many text files (or this many bytes together), images, or PDF pages. */
export const READ_BATCH = { textFiles: 10, textBytes: 200 * 1024, images: 12, pdfPages: 60 } as const;
/** Items one run writes. */
export const ITEMS_PER_RUN = 8;
/** Items one fix run takes, every problem of each. */
export const FIX_BATCH = 6;

/** A model question handed to a variations run: where it is, what it is worth, the item that carries it, its variations so far. */
export interface VariationTask {
  id: string; path: string; where: string; what: string;
  points?: number;
  heavy: boolean;
  write: number;                       // variations to write for it in this run
  minutes?: { lo: number; hi: number }; // what each variation's "minutes" must be, with the pace and its points known
  carrier: { slug: string; title: string; kind: string; topics: string[]; difficulty: Difficulty; minutes: number | null; question: PostBlock[]; answer: PostBlock[] } | null;
  has: { slug: string; title: string; question: PostBlock[] }[];
  page?: number; text?: string; sheet?: string;   // its page in the material (prepared by begin), as triage has it
}
/** An item the fix step rewrites for its form (form.ts): the problem, its question as it stands, and the model question it carries or varies as the material has it (its page, prepared by begin). */
export interface FormTask {
  slug: string; kind: string; problem: string; question: PostBlock[];
  answer?: PostBlock[];   // its answer as it stands, when the answer labels or works parts the question does not pose
  model?: { id: string; points: number; path: string; where: string; what: string; page?: number; text?: string; sheet?: string };
}
/**
 * An item a blind solve disagrees with: the item whole, and what the solver answered and why. `rounds`: the
 * disagreements it has had over its rewrites; `last`: it has had DISAGREE_ROUNDS (solve.ts), so it is not rewritten
 * again: it stands (`--item-right`) or is dropped.
 */
export interface DisagreeTask { slug: string; title: string; kind: string; question: PostBlock[]; answer: PostBlock[]; solver: { answer: string; why: string }; rounds: number; last: boolean }
/** An item whose minutes are off the test's pace: the model question it carries or varies, its points, and the range "minutes" must be in. */
export interface PaceTask { slug: string; title: string; model: string; how: 'carries' | 'varies'; points: number; minutes: number | null; expected: number; range: { lo: number; hi: number } }
/**
 * A file of a read step. A PDF with a text layer is read from `text`; `sheets` are drawn only for its pages with
 * little text (`look`), every page when it has none. `web`: a public page research saved, and where it came from.
 */
export interface ReadFile { path: string; kind: FileKind; bytes: number; lines?: number; pages?: number; text?: string; sheets?: Sheet[]; look?: number[]; web?: WebSource }
export type Step =
  | { kind: 'intake'; request: string; say: string }
  | { kind: 'gather'; material?: string; say: string }
  | { kind: 'research'; unit: { id: string; ask: string }; plan: string; saved: { path: string; url: string; title: string }[]; cap: { unit: number; total: number; savedTotal: number }; left: number; say: string }
  | { kind: 'wait-answer'; asks: LearnAskView[]; say: string }
  | { kind: 'read'; files: ReadFile[]; left: number; say: string }
  | { kind: 'map'; outline: string; questions: number; say: string }
  | { kind: 'triage'; questions: TriageQuestion[]; left: number; say: string }
  | { kind: 'source-items'; questions: { id: string; path: string; where: string; what: string }[]; left: number; topics: { id: string; name: string; importance: number }[]; say: string }
  | { kind: 'topic-items'; topic: { id: string; name: string; importance: number; about: string; where: string; have: number; need: number }; write: number; has: { slug: string; title: string; difficulty: Difficulty; origin: ItemOrigin; kind: string }[]; say: string }
  // With `missing`, the models are recorded and these have no points while the test's total is known: the run adds
  // them (`learn models --points` without --q), from `points`, the lines of the material that state points (filled by
  // prepareStep); `files` then holds only the questions that lack them.
  | { kind: 'models'; target: { goal: string; request: string }; files: ModelFile[]; evidence: { path: string; gives: string }[]; pace: LearnPace | null; missing?: string[]; points?: PointsEvidence[]; say: string }
  | { kind: 'variations'; questions: VariationTask[]; left: number; pace: LearnPace | null; say: string }
  | { kind: 'solve'; items: SolveTask[]; left: number; say: string }
  // A fix run's unit: up to FIX_BATCH items ("items", every problem of each in "problems" and the lists), or what the
  // card as a whole lacks (unit "card", "items" empty). `left`: units for other runs.
  | { kind: 'fix'; unit: 'items' | 'card'; items: string[]; problems: string[]; spoilers: Spoiler[]; format: FormTask[]; pace: PaceTask[]; disagreements: DisagreeTask[]; left: number; say: string }
  | { kind: 'finish'; points?: { total: number; mapped: number }; say: string }
  | { kind: 'wait'; step: ParallelKind; say: string }
  | { kind: 'ready' };
export type StepKind = Exclude<Step['kind'], 'wait'>;
/** The steps several runs do at once, each on its own unit. */
export const PARALLEL_KINDS = ['research', 'read', 'triage', 'source-items', 'topic-items', 'variations', 'solve', 'fix'] as const;
export type ParallelKind = typeof PARALLEL_KINDS[number];
export const isParallel = (kind: string): kind is ParallelKind => (PARALLEL_KINDS as readonly string[]).includes(kind);
/** Which units a run may take: a research id (research), a file path (read), a question id (triage, source-items, variations), a topic id (topic-items), an item's slug (solve, fix) or CARD_UNIT (fix). */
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
function readFiles(id: string, batch: ReturnType<typeof readBatch>): ReadFile[] {
  return batch.files.map((f) => {
    const base: ReadFile = { path: f.path, kind: f.kind, bytes: f.bytes };
    if (isWebPath(f.path)) {
      const web = webSourceOf(id, f.path);
      if (web) base.web = web;
    }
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
    if (e.web) lines.push(`Web page: ${e.web.title} <${e.web.url}>`, '');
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
  // A question he must answer first holds the build wherever it is.
  if (blockingAsks(card).length > 0) return 'wait-answer';
  if (intakeDue(card)) return 'intake';
  const id = card.id;
  if (card.intake) {
    // Gather only when the intake names his material; research what it listed. With neither, straight on: a card
    // from a prompt alone, with nothing found, is mapped from the request, the intake and his answers.
    if (gatherDue(card)) return 'gather';
    if (researchLeft(card).length > 0) return 'research';
  } else if (sourceFiles(id).length === 0) {
    return 'gather';
  }
  if (unreadFiles(id).length > 0) return 'read';
  if (card.topics.length === 0) return 'map';
  const { untriaged, uncarried } = questionsLeft(card);
  if (untriaged.length > 0) return 'triage';
  // A card built before this step met it wherever it was (even at fix or finish): the models come first.
  if (needsModels(card)) return 'models';
  // The test's total is known and a model question has no points: back to models to add them, ahead of the
  // variations (how many each wants rests on its points); runs at work keep their claims (claims.ts).
  if (needsPoints(card)) return 'models';
  if (uncarried.some((q) => q.confirmed)) return 'source-items';
  if (thinTopics(card).length > 0) return 'topic-items';
  if (variationsLeft(card).length > 0) return 'variations';
  // Fix first (form, pace, spoilers, what the card lacks: everything but disagreements), then every item solved again
  // from its question alone (those the fix rewrote among them), then the disagreements the solves found, then finish.
  // Fix work holds the step while any is left, so an item one fix run rewrites (unsolved again) does not turn the step
  // to solve under the others; while the edited ones are solved, the runs still fixing disagreements keep their
  // claims (claims.ts). A disagreement goes round at most DISAGREE_ROUNDS times (solve.ts), so this ends.
  const work = fixWork(card);
  if (fixFirst(work)) return 'fix';
  if (toSolve(card).length > 0) return 'solve';
  return work.items.length > 0 ? 'fix' : 'finish';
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
    case 'wait-answer': {
      const asks = blockingAsks(card).map(askView);
      return { kind: 'wait-answer', asks, say: `The build waits for his answer to ${asks.length === 1 ? 'a question' : `${asks.length} questions`} (in "asks"). Do nothing else: end with \`handoff\` now. His answer launches the next run.` };
    }
    case 'intake': {
      return {
        kind: 'intake', request: card.request.prompt,
        say: `Take in his request ("request"). Decide what the card is for, by when, where its material comes from (a host and path he names, files he attached, the web, or nothing) and what to look up on the web, and record it with \`learn intake --id ${id} --file intake.json\`. Ask him what you cannot decide well without him: \`learn ask --id ${id} --text "..." --why "..." --blocking\` only when the build cannot sensibly go on without the answer, else with \`--assume "<what you assume until he answers>"\`. Then \`handoff\`.`,
      };
    }
    case 'gather': {
      const folder = cardFolder(id);
      const material = card.intake?.material;
      if (material) {
        return { kind: 'gather', material, say: `His material ("material": ${material}) is not in ${folder}/sources/ yet. Copy in every file of it, keeping its folders (with nothing there after all, write sources/no-material.md saying what you looked for and where), then \`handoff\`.` };
      }
      return { kind: 'gather', say: `His material is not in ${folder}/sources/ yet. Copy in every file he pointed to (or save the public pages as text files; with nothing to find, write sources/no-material.md saying so), then \`handoff\`.` };
    }
    case 'research': {
      const left = researchLeft(card).filter((r) => ok(r.id));
      const r = left[0];
      if (!r) return waiting('research');
      const all = webPages(id);
      const mine = all.filter((p) => p.unit === r.id);
      const room = Math.max(0, Math.min(RESEARCH.perUnit - mine.length, RESEARCH.total - all.length));
      return {
        kind: 'research', unit: { id: r.id, ask: r.ask }, plan: card.intake?.plan ?? '',
        saved: mine.map((p) => ({ path: p.path, url: p.url, title: p.title })),
        cap: { unit: RESEARCH.perUnit, total: RESEARCH.total, savedTotal: all.length }, left: left.length - 1,
        say: `Look up "${r.ask}" on the web: search, open the best public pages (an official syllabus or exam guide, a published sample paper, a standard text or course notes), and save ${room === 0 ? 'no more pages (the cap is reached)' : `up to ${room} of them`} with \`learn web --id ${id} --unit ${r.id} --url <url> --title "<title>" --file <the page saved as .md text, or its PDF>\`. Search with words about the subject only, never with his material or anything private. Then \`learn researched --id ${id} --unit ${r.id} --note "<what you found and what is missing>"\` and \`handoff\`.${left.length > 1 ? ` ${plural(left.length - 1, 'other thing')} to look up ${left.length === 2 ? 'waits' : 'wait'} for other runs.` : ''}`,
      };
    }
    case 'read': {
      const batch = readBatch(id, allow);
      if (batch.files.length === 0) return waiting('read');
      const n = batch.files.length;
      return {
        kind: 'read', files: readFiles(id, batch), left: batch.left,
        say: `Read ${n === 1 ? 'this file' : `these ${n} files`} (a PDF: read all of its text, one outline line per page, and look at every sheet given: the pages with little text; list every question it holds) and record ${n === 1 ? 'it' : 'them'} with \`read\`, then \`handoff\`.${batch.left > 0 ? ` ${plural(batch.left, 'file')} ${batch.left === 1 ? 'waits' : 'wait'} for later runs.` : ''}`,
      };
    }
    case 'map': {
      const { all } = questionsLeft(card);
      const outline = outlinePath(id);
      if (sourceFiles(id).length === 0) {
        return { kind: 'map', outline, questions: 0, say: `There is no material: write the map from his request, the intake ("card".intake), his answers ("asks") and what you know of the subject, calling every weight an estimate, and save it with \`save\`, then \`handoff\`.` };
      }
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
    case 'models': {
      if (card.models) {
        // Recorded, but some have no points while the test's total is known.
        const missing = pointless(card);
        const lacking = new Set(missing);
        const files = modelCandidates(card).files
          .map((f) => ({ ...f, questions: f.questions.filter((q) => lacking.has(q.id)) }))
          .filter((f) => f.questions.length > 0);
        const pace = card.pace!;
        const example = missing.slice(0, 2).map((q) => `${q}=2`).join(',');
        return {
          kind: 'models', target: { goal: card.goal, request: card.request.prompt }, files, evidence: [], pace, missing,
          say: `The model questions are recorded, but ${missing.length} of them ${missing.length === 1 ? 'has' : 'have'} no points while the test's total is known (${pace.points} points in ${pace.minutes} minutes): ${missing.join(', ')}. Without points their items' pace is never checked and how many variations each wants is guessed. Find each one's points in "points" (the lines of the material that state points, a cover table among them), the questions' "where" in "files", and notes.md, and add them: \`learn models --id ${id} --points ${example},... --why "<where the points come from: stated, from a part's per-question points, or estimated>"\` (no --q: the models, their variations and the runs at work stay; every model question without points must get them in this one call). ${POINTS_HOW} Then \`handoff\`.`,
        };
      }
      const { files, evidence } = modelCandidates(card);
      const n = files.reduce((s, f) => s + f.questions.length, 0);
      const flagged = files.filter((f) => f.testLike);
      const flaggedSay = flagged.length > 0
        ? ` ${plural(flagged.length, 'file')} ${flagged.length === 1 ? 'looks' : 'look'} like a test ("testLike": ${flagged.map((f) => f.path).join(', ')}): a practice exam or past paper the test is drawn from is the model set, all of its questions. \`--none\` is refused while ${flagged.length === 1 ? 'it holds' : 'they hold'} confirmed questions, unless \`--override "..."\` names each and says why the test is not drawn from it.`
        : '';
      return {
        kind: 'models', target: { goal: card.goal, request: card.request.prompt }, files, evidence, pace: card.pace ?? null,
        say: `Where does the test come from? Of these ${plural(n, 'confirmed question')} (by file), name the ones the test is drawn from (a practice exam it varies, past papers, sample questions), judged from "target", "evidence" and notes.md, with the points the material gives each and the test's minutes for its total points when it states them: \`learn models --id ${id} --q q1,q2 [--points q2=10] [--pace 60/100] --why "..."\`, or \`--none --why "..."\` when the test is drawn from no known questions. Once the test's total is known (--pace, or a pace already recorded${card.pace ? `: ${card.pace.minutes}/${card.pace.points}` : ''}), every model question needs its points: ${POINTS_HOW} This step is not about whether the items are enough: items that carry a model question do not replace its variations, which are always extra.${flaggedSay} Then \`handoff\`.`,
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
    case 'variations': {
      const left = variationsLeft(card).filter((w) => ok(w.id));
      const batch = variationBatchOf(left);
      if (batch.length === 0) return waiting('variations');
      const questions = variationTasks(card, batch);
      const n = questions.reduce((s, q) => s + q.write, 0);
      return {
        kind: 'variations', questions, left: left.length - batch.length, pace: card.pace ?? null,
        say: `Write ${plural(n, 'variation')} of ${questions.length === 1 ? 'this model question' : `these ${questions.length} model questions`} ("write" for each): the same kind of question in the same format and size (multiple choice keeps its options, a fill-in stays a fill-in, a hand calculation keeps its parts), with new numbers or one stated twist, each unlike the variations it "has"; origin "variation", "varies" its id, "minutes" in range when given; answers worked fully and checked twice. Save them with \`items\`, then \`handoff\`.`,
      };
    }
    case 'solve': {
      const left = toSolve(card).filter((i) => ok(i.slug));
      const batch = solveBatchOf(left);
      if (batch.length === 0) return waiting('solve');
      const n = batch.length;
      return {
        kind: 'solve', items: batch.map(solveTask), left: left.length - n,
        say: `Solve ${n === 1 ? 'this item' : `these ${n} items`} blind, from the question alone, each by code in your run folder (two ways when it has numbers). Do not look at their answers (no \`show --slug\`). For each, record your final answer first: \`learn solved --id ${id} --slug <slug> --answer "<your final answer>"\` shows you the item's whole worked answer; read all of it. Then \`learn solved --id ${id} --slug <slug> --agree\` only when its final answer is yours and every number and claim in its working is right, or \`--disagree "<your final answer, and where the item's answer goes wrong>"\`. An item with no result to check (an essay): \`--not-checkable "<why>"\`. Then \`handoff\`.`,
      };
    }
    case 'fix': {
      const work = fixWork(card);
      const open = fixOrder(card, work.items).filter((f) => ok(f.slug));
      if (work.card.length > 0 && ok(CARD_UNIT)) {
        const left = Math.ceil(open.length / FIX_BATCH);
        return {
          kind: 'fix', unit: 'card', items: [], problems: work.card, spoilers: [], format: [], pace: [], disagreements: [], left,
          say: `Fix what the card as a whole still lacks (listed in "problems"; no one item's problems: other runs fix those), save the fixes, then \`handoff\`.${left > 0 ? ` ${left} batch${left === 1 ? '' : 'es'} of items ${left === 1 ? 'waits' : 'wait'} for other runs.` : ''}`,
        };
      }
      const batch = open.slice(0, FIX_BATCH);
      if (batch.length === 0) return waiting('fix');
      const slugs = new Set(batch.map((f) => f.slug));
      const problems = batch.flatMap((f) => f.problems.map((p) => p.text));
      const has = (kind: string) => batch.some((f) => f.problems.some((p) => p.kind === kind));
      const left = Math.ceil((open.length - batch.length) / FIX_BATCH);
      const n = batch.length;
      return {
        kind: 'fix', unit: 'items', items: batch.map((f) => f.slug), problems,
        spoilers: card.items.filter((i) => slugs.has(i.slug)).flatMap(spoilersOf), format: formTasks(card, slugs), pace: paceTasks(card, slugs), disagreements: disagreeTasks(card, slugs), left,
        say: `Fix ${n === 1 ? 'this item' : `these ${n} items`} ("items"; every problem of each is in "problems") and only ${n === 1 ? 'it' : 'them'}: other runs fix the others. Save the fixes under the same slugs, then \`handoff\`.${has('form') && batch.some((f) => f.problems.some((p) => / poses lettered parts /.test(p.text))) ? ' Items in "format" with lettered parts: rewrite each question as the test poses its model question ("model": its page in the material), one task, and move the rest to the answer and the post.' : ''}${has('form') && batch.some((f) => f.problems.some((p) => / has an answer that labels or works parts /.test(p.text))) ? ' Items in "format" with an "answer": the answer labels or works parts the question does not pose; rewrite the answer to answer exactly what the question asks (the chosen option, the blanks\' values or its parts), then the worked reasoning as prose, and check again every number and claim you keep.' : ''}${has('pace') ? ' Items in "pace": give "minutes" in "range" (the test\'s pace for the points of the model question).' : ''}${has('disagree') ? ` Items in "disagreements": work each out again from its givens; correct the item, or say why it stands (\`learn solved --item-right\`)${batch.some((f) => lastRound(card.items.find((i) => i.slug === f.slug)!)) ? '; one marked "last" has disagreed too often to be rewritten: it stands (`--item-right`) or is dropped (`learn drop`)' : ''}.` : ''}${left > 0 ? ` ${left} other batch${left === 1 ? '' : 'es'} ${left === 1 ? 'waits' : 'wait'} for other runs.` : ''}`,
      };
    }
    case 'finish': {
      const points = mappedPoints(card);
      if (points?.over) {
        return {
          kind: 'finish', points: { total: points.total, mapped: points.mapped },
          say: `Everything \`ready\` needs is there, but the topics' points in the map come to ${points.mapped} of the test's ${points.total}: correct the estimates in the topics' "companies" (and basis) with \`save\` so they add up to no more than ${points.total}, then run \`ready\`. No handoff after it.`,
        };
      }
      return { kind: 'finish', say: 'Everything `ready` needs is there: run `ready`. No handoff after it.' };
    }
  }
}

/**
 * The order fix units are taken in: items of one model question together (the same page to read), then by main topic,
 * each group where its first item is in the card; a run's batch is the first FIX_BATCH of those it may take.
 */
function fixOrder(card: LearnCard, items: ItemFix[]): ItemFix[] {
  const bySlug = new Map(card.items.map((i, at) => [i.slug, { item: i, at }]));
  const groupOf = (f: ItemFix) => { const i = bySlug.get(f.slug)!.item; return i.varies ?? i.carries ?? `topic:${i.topics[0] ?? ''}`; };
  const first = new Map<string, number>();
  for (const f of items) { const g = groupOf(f); if (!first.has(g)) first.set(g, bySlug.get(f.slug)!.at); }
  return [...items].sort((a, b) => first.get(groupOf(a))! - first.get(groupOf(b))! || bySlug.get(a.slug)!.at - bySlug.get(b.slug)!.at);
}

/** The items whose minutes are off the test's pace, of those in `slugs`. */
function paceTasks(card: LearnCard, slugs: Set<string>): PaceTask[] {
  const titles = new Map(card.items.map((i) => [i.slug, i.title]));
  return paceMisses(card).filter((m) => slugs.has(m.slug)).map((m) => ({
    slug: m.slug, title: titles.get(m.slug) ?? '', model: m.q, how: m.how, points: m.points, minutes: m.minutes, expected: m.expected, range: { lo: m.lo, hi: m.hi },
  }));
}

/** The items (of those in `slugs`) the fix step rewrites for their form, each with the model question it carries or varies (its page drawn by prepareStep). */
function formTasks(card: LearnCard, slugs: Set<string>): FormTask[] {
  const ledger = new Map(confirmedQuestions(card.id).map((q) => [q.id, q]));
  return card.items.filter((i) => slugs.has(i.slug)).flatMap((item) => {
    const found = formOf(card, item);
    if (found.length === 0) return [];
    const parts = found.find((p): p is FormProblem & { model: NonNullable<FormProblem['model']> } => !!p.model);
    const q = parts ? ledger.get(parts.model.id) : undefined;
    return [{
      slug: item.slug, kind: item.kind, problem: found.map((p) => formSentence(p, item.kind)).join(' '), question: item.question,
      ...(found.some((p) => p.kind === 'answer-parts') ? { answer: item.answer } : {}),
      ...(parts ? { model: { id: parts.model.id, points: parts.model.points, path: q?.path ?? '', where: q?.where ?? '', what: q?.what ?? '' } } : {}),
    }];
  });
}

/** The items (of those in `slugs`) a blind solve disagrees with, whole, with the solver's answer and why. */
function disagreeTasks(card: LearnCard, slugs: Set<string>): DisagreeTask[] {
  return card.items.filter((i) => slugs.has(i.slug)).flatMap((item) => {
    const s = currentSolve(item);
    if (s?.verdict !== 'disagree') return [];
    return [{ slug: item.slug, title: item.title, kind: item.kind, question: item.question, answer: item.answer, solver: { answer: s.answer ?? '', why: s.why ?? '' }, rounds: disagreeRounds(item), last: lastRound(item) }];
  });
}

/** A variations run's model questions, with the item that carries each and the variations it has. */
function variationTasks(card: LearnCard, batch: VariationWant[]): VariationTask[] {
  const ledger = new Map(confirmedQuestions(card.id).map((q) => [q.id, q]));
  return batch.map((w) => {
    const q = ledger.get(w.id);
    const c = w.carrier;
    return {
      id: w.id, path: q?.path ?? '', where: q?.where ?? '', what: q?.what ?? '',
      ...(w.points !== undefined ? { points: w.points } : {}),
      heavy: w.heavy,
      write: Math.min(w.want - w.have.length, ITEMS_PER_RUN),
      ...(w.points !== undefined && card.pace ? (({ lo, hi }) => ({ minutes: { lo, hi } }))(paceRange(card.pace, w.points)) : {}),
      carrier: c ? { slug: c.slug, title: c.title, kind: c.kind, topics: c.topics, difficulty: c.difficulty, minutes: c.minutes, question: c.question, answer: c.answer } : null,
      has: card.items.filter((i) => i.varies === w.id).map((i) => ({ slug: i.slug, title: i.title, question: i.question })),
    };
  });
}

/** What a picked step needs in front of the run: the PDFs of a read step drawn, a triage or variations step's pages, the map's outline. Slow: never under a lock. */
export function prepareStep(id: string, step: Step): Step {
  if (step.kind === 'read') {
    return {
      ...step,
      files: step.files.map((f) => {
        if (f.kind !== 'pdf') return f;
        const drawn = drawPdf(id, f.path);
        if (!drawn) return f;
        // A page with a good text layer is read from the text; the sheets in front of the run are those holding a
        // page with little text (a figure, a scan, a photo of a board). Triage shows each question's page drawn.
        const thin = thinPagesOf(id, f.path);
        if (thin === null) return { ...f, text: drawn.text, sheets: drawn.sheets };
        const sheets = drawn.sheets.filter((s) => thin.some((p) => p >= s.pages[0] && p <= s.pages[1]));
        return { ...f, text: drawn.text, sheets, look: thin };
      }),
    };
  }
  if (step.kind === 'triage') return { ...step, questions: triageQuestions(id, step.questions, true) };
  if (step.kind === 'variations') {
    // Each model question's page, as triage saw it.
    const pages = triageQuestions(id, step.questions.map((q) => ({ id: q.id, path: q.path, where: q.where, what: q.what })), true);
    return {
      ...step,
      questions: step.questions.map((q, i) => {
        const p = pages[i]!;
        return { ...q, ...(p.page !== undefined ? { page: p.page } : {}), ...(p.text ? { text: p.text } : {}), ...(p.sheet ? { sheet: p.sheet } : {}) };
      }),
    };
  }
  if (step.kind === 'fix' && step.format.some((f) => f.model?.path)) {
    // Each model question's page, as triage saw it: what the rewritten question must look like.
    const withModel = step.format.filter((f) => f.model?.path);
    const pages = triageQuestions(id, withModel.map((f) => ({ id: f.model!.id, path: f.model!.path, where: f.model!.where, what: f.model!.what })), true);
    const pageOf = new Map(withModel.map((f, i) => [f.slug, pages[i]!]));
    return {
      ...step,
      format: step.format.map((f) => {
        const p = pageOf.get(f.slug);
        return p && f.model ? { ...f, model: { ...f.model, ...(p.page !== undefined ? { page: p.page } : {}), ...(p.text ? { text: p.text } : {}), ...(p.sheet ? { sheet: p.sheet } : {}) } } : f;
      }),
    };
  }
  if (step.kind === 'models' && step.missing) return { ...step, points: pointsEvidence(cardOrRefuse(id)) };
  if (step.kind === 'map') writeOutline(id);
  return step;
}

/** A PDF's pages with little text, from its facts (pdf-facts.json); null when they are not known. */
function thinPagesOf(id: string, rel: string): number[] | null {
  const file = sourceFiles(id).find((f) => f.path === rel);
  const facts = file ? pdfFactsOf(id, [file]).get(rel) : null;
  return facts ? facts.thinPages : null;
}

/** The unit a step hands a run: its keys, and for a topic how many main items the topic has when the run's items are in. */
export function unitOf(step: Step): { unit: string[]; want?: number } | null {
  switch (step.kind) {
    case 'research': return { unit: [step.unit.id] };
    case 'read': return { unit: step.files.map((f) => f.path) };
    case 'triage': case 'source-items': case 'variations': return { unit: step.questions.map((q) => q.id) };
    case 'solve': return { unit: step.items.map((i) => i.slug) };
    case 'fix': return { unit: step.unit === 'card' ? [CARD_UNIT] : step.items };
    case 'topic-items': return { unit: [step.topic.id], want: step.topic.have + step.write };
    default: return null;
  }
}

/** How many units of the current parallel step `allow` leaves to hand out (0 in a serial step). */
export function unitsLeft(card: LearnCard, allow?: Allow): number {
  const ok = (key: string) => !allow || allow(key);
  const id = card.id;
  switch (stepKind(card)) {
    case 'research': return researchLeft(card).filter((r) => ok(r.id)).length;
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
    case 'solve': return Math.ceil(toSolve(card).filter((i) => ok(i.slug)).length / SOLVE_BATCH);
    case 'fix': {
      const work = fixWork(card);
      return (work.card.length > 0 && ok(CARD_UNIT) ? 1 : 0) + Math.ceil(work.items.filter((f) => ok(f.slug)).length / FIX_BATCH);
    }
    case 'variations': {
      let rest = variationsLeft(card).filter((w) => ok(w.id));
      let n = 0;
      while (rest.length > 0) {
        const taken = new Set(variationBatchOf(rest).map((w) => w.id));
        if (taken.size === 0) break;
        n++;
        rest = rest.filter((w) => !taken.has(w.id));
      }
      return n;
    }
    default: return 0;
  }
}

/**
 * Which keys of a parallel step are still to do: a research unit not done (research), a file unread, a question untriaged (triage) or confirmed and on no
 * item (source-items), a topic still thin and short of `want` main items (topic-items), a model question short of its
 * variations (variations), an item still to solve blind (solve), an item with a problem that blocks ready or CARD_UNIT
 * while the card as a whole lacks something (fix). A claim's keys that are done
 * are its run's deliverable recorded, and are let go (claims.ts).
 */
export function openKeys(card: LearnCard, kind: ParallelKind): (key: string, want?: number) => boolean {
  if (kind === 'research') {
    const open = new Set(researchLeft(card).map((r) => r.id));
    return (key) => open.has(key);
  }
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
  if (kind === 'variations') {
    const open = new Set(variationsLeft(card).map((w) => w.id));
    return (key) => open.has(key);
  }
  if (kind === 'solve') {
    const open = new Set(toSolve(card).map((i) => i.slug));
    return (key) => open.has(key);
  }
  if (kind === 'fix') {
    const work = fixWork(card);
    const open = new Set([...work.items.map((f) => f.slug), ...(work.card.length > 0 ? [CARD_UNIT] : [])]);
    return (key) => open.has(key);
  }
  const thin = new Map(thinTopics(card).map((t) => [t.id, t.have]));
  return (key, want) => thin.has(key) && (want === undefined || thin.get(key)! < want);
}
