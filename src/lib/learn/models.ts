// Model questions: the questions of his material (or of public pages found for the card) that the real test is said
// to be drawn from: a practice exam, past papers, sample questions. The first real card for an exam announced as
// "variations of the practice exam questions" had one item per practice question and one variation in 83 items, so
// the most exam-like practice was missing; its items also took 3 to 5 times the exam's pace and grew parts the exam
// question never had.
//
// So a build records the model questions (`learn models`, the models step after triage), with the points the material
// gives each and the test's pace, and then writes variations of each (the variations step after topic-items):
//
// - a model question is heavy when it is worth VARIATIONS.heavyPoints or more. Only on a card with no pace (no test
//   total known) does the tier decide instead: heavy when the item that carries it has its main topic in the card's
//   first tier (the map's top band; only on a card with two or more tiers). A heavy one (a hand calculation, a long
//   worked problem) wants 3 variations, the rest 1.
// - with the pace known, every model question has points: as the material states them, or from what it states for its
//   part ("13 multiple choice, 2 points each"), or an estimate called one. The first card's models run recorded the
//   right 29 questions and no points, so the pace was never checked and the tier made three 2-point multiple choice
//   questions heavy while the big hand calculations were not. `learn models --q` without points for each is refused;
//   `learn models --points ...` without --q adds them to the models recorded (variations and claims stay), and while
//   any is missing the build goes back to the models step (needsPoints).
// - with the pace known, an item that carries or varies a model question with known points takes about its share of
//   the test's time: points × minutes / total, within half either way (whole minutes, at least 1).
//
// The models step asks where the test comes from, not whether the items are enough: the first models run on that card
// answered `--none` because "the existing items already cover the practice exam", and the practice exam the final is
// announced as variations of got no variations. So the step hands the run its candidates file by file, the files that
// look like a test (a practice exam, past papers, a quiz) flagged, with the ledger lines that say how the test is made;
// and `--none` is refused while a flagged file holds confirmed questions, unless `--override` says, file by file, why
// the test is not drawn from it.
//
// Pure rules over the card and its ledger; the commands that record them are in build.ts.
import fs from 'node:fs';
import path from 'node:path';
import { pagesDir } from './pages.ts';
import { kindOf, ledgerQuestions, readLedger, readLedgerFile } from './reading.ts';
import { cardFolder } from './store.ts';
import type { LearnCard, LearnItem, LearnModels, LearnPace } from './types.ts';

export const VARIATIONS = {
  heavy: 3,                 // variations a heavy model question wants
  light: 1,                 // the rest
  heavyPoints: 8,           // worth this many points or more: heavy
  lightPerRun: 6,           // light model questions one variations run takes together (a heavy one goes alone)
} as const;
/** Model questions a card records at most. */
export const MODELS_MAX = 80;
/** An item's minutes may be this far either side of its share of the test's time. */
export const PACE_SLACK = 0.5;
const WHY_MAX = 300;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const Q_ID = /^q[1-9]\d*$/;

/** The ledger's questions triage confirmed and nobody waived since: what a model question may be. */
export function confirmedQuestions(id: string) {
  const waived = new Set(readLedgerFile(id).waived.map((w) => w.id));
  return ledgerQuestions(id).filter((q) => q.confirmed && !waived.has(q.id));
}

/**
 * The card is being built, its map is saved, its material poses questions, and the models are not recorded yet: the
 * models step. A ready card is never sent back for them (`learn reopen` does that, when he asks).
 */
export const needsModels = (card: LearnCard) =>
  card.status !== 'ready' && card.models === undefined && card.topics.length > 0 && confirmedQuestions(card.id).length > 0;

/** The recorded model questions with no points, on a card whose test total is known (its pace); none otherwise. */
export const pointless = (card: LearnCard): string[] =>
  card.pace && card.models ? card.models.questions.filter((q) => q.points === undefined).map((q) => q.id) : [];
/**
 * The card is being built, the test's total is known and a model question has no points: back to the models step, to
 * add them (`learn models --points` without --q). A ready card is never sent back for them.
 */
export const needsPoints = (card: LearnCard) => card.status !== 'ready' && pointless(card).length > 0;

export interface VariationWant {
  id: string;
  points?: number;
  heavy: boolean;
  want: number;
  have: string[];           // slugs of the items that vary it
  carrier: LearnItem | null; // the item that carries it
}

/** What each model question wants in variations (those waived from variations, and those no longer confirmed, left out). */
export function variationWants(card: LearnCard): VariationWant[] {
  if (!card.models || card.models.questions.length === 0) return [];
  const unvaried = new Set((card.models.unvaried ?? []).map((u) => u.id));
  const confirmed = new Set(confirmedQuestions(card.id).map((q) => q.id));
  const topTier = card.tiers.length >= 2 ? card.tiers[0]!.id : null;
  const tierOf = new Map(card.topics.map((t) => [t.id, t.tier]));
  return card.models.questions.filter((q) => !unvaried.has(q.id) && confirmed.has(q.id)).map((q) => {
    const carrier = card.items.find((i) => i.carries === q.id) ?? null;
    // Points decide; with a pace and none given yet (the models step asks for them) the question is light for now.
    const heavy = q.points !== undefined
      ? q.points >= VARIATIONS.heavyPoints
      : !card.pace && !!(carrier && topTier && tierOf.get(carrier.topics[0]!) === topTier);
    return {
      id: q.id, ...(q.points !== undefined ? { points: q.points } : {}), heavy,
      want: heavy ? VARIATIONS.heavy : VARIATIONS.light,
      have: card.items.filter((i) => i.varies === q.id).map((i) => i.slug),
      carrier,
    };
  });
}
/** Model questions still short of their variations, in the order the models were recorded. */
export const variationsLeft = (card: LearnCard) => variationWants(card).filter((w) => w.have.length < w.want);

/** One variations run's model questions: a heavy one alone, or up to six light ones. */
export function variationBatchOf<W extends { heavy: boolean }>(left: W[]): W[] {
  if (left.length === 0) return [];
  if (left[0]!.heavy) return [left[0]!];
  return left.filter((w) => !w.heavy).slice(0, VARIATIONS.lightPerRun);
}

/** An item's share of the test's time for a question worth `points`, and the whole minutes allowed around it. */
export function paceRange(pace: LearnPace, points: number) {
  const expected = (points * pace.minutes) / pace.points;
  return {
    expected: Math.round(expected * 10) / 10,
    lo: Math.max(1, Math.floor(expected * (1 - PACE_SLACK))),
    hi: Math.max(1, Math.ceil(expected * (1 + PACE_SLACK))),
  };
}

/** An item of a model question with known points whose minutes are off the test's pace: what it says and the range it must be in. */
export interface PaceMiss { slug: string; q: string; how: 'varies' | 'carries'; points: number; minutes: number | null; expected: number; lo: number; hi: number }

/** Items that carry or vary a model question with known points whose minutes are off the test's pace, in the card's order. */
export function paceMisses(card: LearnCard): PaceMiss[] {
  if (!card.pace || !card.models) return [];
  const pace = card.pace;
  const points = new Map(card.models.questions.flatMap((q) => (q.points !== undefined ? [[q.id, q.points] as const] : [])));
  const out: PaceMiss[] = [];
  for (const item of card.items) {
    const q = item.varies ?? item.carries;
    const p = q ? points.get(q) : undefined;
    if (!q || p === undefined) continue;
    const { expected, lo, hi } = paceRange(pace, p);
    if (item.minutes !== null && item.minutes >= lo && item.minutes <= hi) continue;
    out.push({ slug: item.slug, q, how: item.varies ? 'varies' : 'carries', points: p, minutes: item.minutes, expected, lo, hi });
  }
  return out;
}

/** A pace miss as a sentence that says what to do. */
export function paceSentence(m: PaceMiss, pace: LearnPace): string {
  const range = m.lo === m.hi ? `${m.lo}` : `${m.lo} to ${m.hi}`;
  return `Item "${m.slug}" (${m.how} ${m.q}, ${plural(m.points, 'point')}) says ${m.minutes === null ? 'no minutes' : plural(m.minutes, 'minute')}; at the test's pace (${pace.minutes} minutes for ${pace.points} points) it is worth about ${m.expected}: give "minutes" ${range}.`;
}

/** Items that carry or vary a model question with known points whose minutes are off the test's pace. */
export function paceProblems(card: LearnCard): string[] {
  return card.pace ? paceMisses(card).map((m) => paceSentence(m, card.pace!)) : [];
}

/** An item that varies a question that is not (or no longer) a model question, as a sentence; null when it does not. */
export function variesProblem(card: LearnCard, item: LearnItem): string | null {
  if (!card.models || !item.varies) return null;
  const models = card.models.questions.map((q) => q.id);
  if (models.includes(item.varies)) return null;
  return `Item "${item.slug}" varies ${item.varies}, which is not a model question: vary one of ${models.join(', ') || 'none'}, or drop "varies" and make it origin "new".`;
}

/** What the models still stop `ready` for, each a sentence that says what to do. */
export function modelProblems(card: LearnCard): string[] {
  const problems: string[] = [];
  if (needsModels(card)) {
    problems.push(`The model questions are not recorded: name the questions the test is drawn from with \`learn models --id ${card.id} --q q1,q2 --why "..."\` (or \`--none --why "..."\` when there are none).`);
    return problems;
  }
  if (!card.models) return problems;
  if (needsPoints(card)) problems.push(pointsAsk(card));
  const confirmed = new Set(confirmedQuestions(card.id).map((q) => q.id));
  for (const q of card.models.questions) {
    if (!confirmed.has(q.id)) problems.push(`Model question ${q.id} is no longer a confirmed question of the ledger (waived since): record the models again without it (\`learn models\`).`);
  }
  for (const item of card.items) {
    const wrong = variesProblem(card, item);
    if (wrong) problems.push(wrong);
  }
  for (const w of variationsLeft(card)) {
    const what = w.points !== undefined ? `worth ${plural(w.points, 'point')}` : card.pace ? 'no points given yet' : w.heavy ? 'in the top tier' : 'a light question';
    problems.push(`Model question ${w.id} (${what}) has ${w.have.length} of the ${w.want} variation${w.want === 1 ? '' : 's'} it wants: write ${w.want - w.have.length} more (origin "variation", "varies": "${w.id}"), or \`learn waive-variations --id ${card.id} --q ${w.id} --why "..."\` when it cannot be varied.`);
  }
  problems.push(...paceProblems(card));
  return problems;
}

/** How a run finds a model question's points: said wherever points are asked for (the step, the refusals). */
export const POINTS_HOW = 'Give each the points the material states for it. When the material gives only part totals or points per format (a cover table: "Part A, 13 multiple choice, 2 pts each"; "Part B, 11 fill-ins, B8 3 pts, others 2"), give each question of that part those points and say so in --why; a part worth 10 that is one practice question gives it 10. When the material gives nothing for a question, give an honest estimate and call it an estimate in --why.';

/** What the models step asks while the test's total is known and model questions have no points. */
function pointsAsk(card: LearnCard): string {
  const ids = pointless(card);
  const pace = card.pace!;
  return `${plural(ids.length, 'model question')} ${ids.length === 1 ? 'has' : 'have'} no points, and the test's total is known (${pace.points} points in ${pace.minutes} minutes): ${ids.slice(0, 30).join(', ')}${ids.length > 30 ? ', …' : ''}. Add them without recording the models again: \`learn models --id ${card.id} --points ${ids.slice(0, 2).map((q) => `${q}=2`).join(',')},... --why "<where the points come from>"\` (no --q; the models and their variations stay). ${POINTS_HOW}`;
}

/**
 * The topics' points as the map states them ("16 of 100 points" in a topic's `companies`, one per topic, out of the
 * test's total), and whether together they come to more than the total. Null when the total is not known.
 */
export function mappedPoints(card: LearnCard): { total: number; mapped: number; over: boolean; topics: { id: string; points: number }[] } | null {
  const total = card.pace?.points;
  if (!total) return null;
  const topics = card.topics.flatMap((t) => {
    const m = new RegExp(`(\\d+(?:\\.\\d+)?)\\s+of\\s+${total}\\s+points?`, 'i').exec(t.companies);
    return m ? [{ id: t.id, points: Number(m[1]) }] : [];
  });
  const mapped = Math.round(topics.reduce((s, t) => s + t.points, 0) * 10) / 10;
  return { total, mapped, over: mapped > total, topics };
}

// ---- Where the test may come from: the candidates the models step lists.

/** Words that mark a file as test-like wherever they appear in its path or what the ledger says it gives. */
const TEST_LIKE = [
  /\b(?:practice|sample|past|mock|old|previous|review|specimen)\s+(?:exams?|tests?|quiz(?:zes)?|papers?|finals?|midterms?|questions?|problems?|sets?|sheets?)\b/,
  /\b(?:exams?|midterms?|quiz(?:zes)?|finals)\b/,
  /\b(?:exam|test|question)\s+papers?\b/,
  /\btests?\s+(?:questions?|problems?)\b/,
];
/** Coursework a test may be drawn from; marks a file only when the card's goal or request, or a line on how the test is made, names the same kind. */
const COURSEWORK: [string, RegExp][] = [
  ['problem set', /\b(?:problem\s+sets?|psets?)\b/],
  ['homework', /\bhomeworks?\b/],
  ['assignment', /\bassignments?\b/],
  ['worksheet', /\bworksheets?\b/],
  ['exercise', /\bexercises?\b/],
  ['tutorial', /\btutorials?\b/],
  ['recitation', /\brecitations?\b/],
];
/** A ledger line that says how the test is made: "variations of", "drawn from", "same format as". */
const HOW_MADE = /\b(?:variations?|varied|vary|drawn|draws?|based on|similar|taken from|modell?ed (?:on|after)|reus(?:e|es|ed|ing)|recycl\w*|same (?:format|style|kind|type|questions?)|mirrors?|straight from|comes? from)\b/;

/** Lowercase words: a path's separators and camelCase become spaces. */
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-./\\]+/g, ' ').replace(/\s+/g, ' ').toLowerCase();

/** The words that make this path and gives line test-like ("practice exam"), or null. */
function testLikeBy(text: string, coursework: string[]): string | null {
  const w = words(text);
  for (const re of TEST_LIKE) {
    const m = re.exec(w);
    if (m) return m[0];
  }
  for (const [kind, re] of COURSEWORK) {
    if (!coursework.includes(kind)) continue;
    const m = re.exec(w);
    if (m) return m[0];
  }
  return null;
}

export interface ModelFile {
  path: string;
  gives: string;
  testLike: string | null;              // the words that make it look like a test ("practice exam"), or null
  questions: { id: string; where: string; what: string; item: string | null }[];
}
export interface ModelCandidates {
  files: ModelFile[];                   // every file with confirmed questions, the test-like ones first
  evidence: { path: string; gives: string }[];   // ledger lines on how the test is made, and test-like files that pose nothing
}
const EVIDENCE_MAX = 30;

/** Every file read (not skipped), with its confirmed questions and whether it looks like a test; and the ledger lines on how the test is made. */
function candidateEntries(card: LearnCard) {
  const entries = readLedger(card.id).filter((e) => e.read !== 'skipped');
  const made = entries.filter((e) => HOW_MADE.test(e.gives.toLowerCase()));
  // Coursework counts as test-like only when what he asked or how the test is made names that kind of coursework.
  const told = words([card.goal, card.request.prompt, ...made.map((e) => e.gives)].join(' '));
  const coursework = COURSEWORK.filter(([, re]) => re.test(told)).map(([kind]) => kind);
  const carrier = new Map(card.items.flatMap((i) => (i.carries ? [[i.carries, i.slug] as const] : [])));
  const byPath = new Map<string, ModelFile['questions']>();
  for (const q of confirmedQuestions(card.id)) {
    const list = byPath.get(q.path) ?? [];
    list.push({ id: q.id, where: q.where, what: q.what, item: carrier.get(q.id) ?? null });
    byPath.set(q.path, list);
  }
  const all: ModelFile[] = entries.map((e) => ({ path: e.path, gives: e.gives, testLike: testLikeBy(`${e.path} ${e.gives}`, coursework), questions: byPath.get(e.path) ?? [] }));
  return { entries, made, all };
}

/** The confirmed questions grouped by file, the test-like files flagged and first, and the ledger's evidence on how the test is made. */
export function modelCandidates(card: LearnCard): ModelCandidates {
  const { made, all } = candidateEntries(card);
  const files = all.filter((f) => f.questions.length > 0);
  const seen = new Set<string>();
  const evidence = [...made, ...all.filter((f) => f.testLike && f.questions.length === 0)]
    .filter((e) => !seen.has(e.path) && !!seen.add(e.path))
    .slice(0, EVIDENCE_MAX)
    .map((e) => ({ path: e.path, gives: e.gives }));
  return { files: [...files.filter((f) => f.testLike), ...files.filter((f) => !f.testLike)], evidence };
}

// ---- Where the points come from: what the models step hands a run that adds points.

/** A line that states points: "2 pts each", "(10 points)", "Points: 14", a table's "| Points |" column. */
const POINTS_LINE = /\d\s*\**\s*-?\s*(?:pts?|points?|marks?)\b|\b(?:pts?|points?|marks?)\b\s*\**\s*[:=(]?\s*\**\s*\d|\|\s*\**\s*(?:pts?|points?|marks?)\s*\**\s*\|/i;
/** How much of the material a points step is handed: a few files, a few dozen lines each. */
export const POINTS_EVIDENCE = { files: 8, linesPerFile: 40, lines: 150, lineChars: 240, fileBytes: 1024 * 1024 } as const;
export interface PointsEvidence { path: string; gives?: string; lines: string[] }

/** Lines of a text that state points, a markdown table whole when one of its rows does; a PDF's lines prefixed with their page. */
function pointLines(text: string): string[] {
  const lines = text.split('\n');
  const pageOf: (number | null)[] = [];
  let page: number | null = null;
  for (const l of lines) {
    const m = /^--- page (\d+) ---$/.exec(l.trim());
    if (m) page = Number(m[1]);
    pageOf.push(page);
  }
  const take = new Set<number>();
  const isRow = (i: number) => lines[i]!.trim().startsWith('|');
  lines.forEach((l, i) => {
    if (!POINTS_LINE.test(l)) return;
    take.add(i);
    if (!isRow(i)) return;
    for (let j = i - 1; j >= 0 && isRow(j); j--) take.add(j);
    for (let j = i + 1; j < lines.length && isRow(j); j++) take.add(j);
  });
  return [...take].sort((a, b) => a - b).map((i) => {
    const clean = lines[i]!.replace(/\s+/g, ' ').trim();
    const line = pageOf[i] !== null ? `p${pageOf[i]}: ${clean}` : clean;
    return line.length > POINTS_EVIDENCE.lineChars ? `${line.slice(0, POINTS_EVIDENCE.lineChars - 1)}…` : line;
  }).filter((l) => !/^\|[\s:|-]*\|$/.test(l) && l.length > 0);
}

/** A file's text, when it can be had cheaply: a text file read, a PDF's text as its read step drew it; else null. */
function textOf(cardId: string, rel: string): string | null {
  const kind = kindOf(rel);
  const file = kind === 'pdf' ? path.join(pagesDir(cardId, rel), 'text.txt') : kind === 'image' ? null : path.join(cardFolder(cardId), rel);
  if (!file) return null;
  try {
    if (fs.statSync(file).size > POINTS_EVIDENCE.fileBytes) return null;
    return fs.readFileSync(file, 'utf8');
  } catch { return null; }
}

/**
 * What the material says about points, for a run that adds them: the lines that state points (a cover table whole)
 * of the files that hold the model questions, then of files whose ledger line or page lines speak of points, then of
 * the other test-like files; with the ledger's `gives` line when it speaks of points. A few files, a few dozen lines.
 */
export function pointsEvidence(card: LearnCard): PointsEvidence[] {
  const { entries, all } = candidateEntries(card);
  const models = new Set((card.models?.questions ?? []).map((q) => q.id));
  const entryOf = new Map(entries.map((e) => [e.path, e]));
  const speaks = (p: string) => {
    const e = entryOf.get(p)!;
    return POINTS_LINE.test(e.gives) || (e.outline ?? []).some((o) => POINTS_LINE.test(o.says));
  };
  const rank = (f: ModelFile) => (f.questions.some((q) => models.has(q.id)) ? 0 : speaks(f.path) ? 1 : f.testLike ? 2 : 3);
  const ordered = all.map((f, i) => ({ f, i, r: rank(f) })).filter((x) => x.r < 3).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.f);
  const out: PointsEvidence[] = [];
  let total = 0;
  for (const f of ordered) {
    if (out.length >= POINTS_EVIDENCE.files || total >= POINTS_EVIDENCE.lines) break;
    const e = entryOf.get(f.path)!;
    const found = [
      ...(e.outline ?? []).filter((o) => POINTS_LINE.test(o.says)).map((o) => `p${o.page} (ledger): ${o.says}`),
      ...pointLines(textOf(card.id, f.path) ?? ''),
    ];
    const seen = new Set<string>();
    let lines = found.filter((l) => !seen.has(l) && !!seen.add(l));
    const room = Math.min(POINTS_EVIDENCE.linesPerFile, POINTS_EVIDENCE.lines - total);
    if (lines.length > room) lines = [...lines.slice(0, room), `(${lines.length - room} more lines in ${f.path})`];
    const gives = POINTS_LINE.test(e.gives) ? e.gives : undefined;
    if (lines.length === 0 && !gives) continue;
    out.push({ path: f.path, ...(gives ? { gives } : {}), lines });
    total += lines.length;
  }
  return out;
}

/** A file is named in an override by its path, its file name, or its file name without the extension. */
function namedIn(text: string, file: string): boolean {
  const t = text.toLowerCase();
  const base = file.split('/').at(-1)!.toLowerCase();
  const stem = base.replace(/\.[^.]+$/, '');
  return [file.toLowerCase(), base, stem].some((n) => n.length > 0 && t.includes(n));
}

// ---- What `learn models` takes.

export interface ModelsInput { q?: string; points?: string; pace?: string; none: boolean; why?: string; override?: string }
const OVERRIDE_MAX = 1000;

/** --pace: "60/100", the test's minutes for its total points; a problem when it is not that. */
function parsePace(raw: string | undefined, problems: string[]): LearnPace | undefined {
  if (raw === undefined) return undefined;
  const m = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/.exec(raw);
  const minutes = m ? Number(m[1]) : NaN, points = m ? Number(m[2]) : NaN;
  if (!m || !(minutes >= 1 && minutes <= 600) || !(points >= 1 && points <= 1000)) {
    problems.push('--pace: the test\'s minutes and its total points as the material gives them, like "60/100" (1 to 600 minutes, 1 to 1000 points).');
    return undefined;
  }
  return { minutes, points };
}

/** --points: "q125=10,q126=16", each named once, each above 0 and at most the test's total; `known` says which ids may have points. */
function parsePoints(raw: string | undefined, total: number | undefined, known: (q: string) => string | null, problems: string[]): Map<string, number> {
  const points = new Map<string, number>();
  if (raw === undefined) return points;
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(q[1-9]\d*)\s*=\s*(\d+(?:\.\d+)?)$/.exec(part);
    if (!m) { problems.push(`--points: "${part}" is not like "q125=10".`); continue; }
    const [, q, n] = m;
    const value = Number(n);
    const unknown = known(q!);
    if (unknown) problems.push(unknown);
    else if (points.has(q!)) problems.push(`--points: ${q} is given twice.`);
    else if (!(value > 0 && value <= (total ?? 1000))) problems.push(`--points: ${q}=${n} is not a point value from 0 to the test's total${total !== undefined ? ` (${total})` : ''}.`);
    else points.set(q!, value);
  }
  return points;
}

/** The ids --points names (well formed or not): a malformed value is its own problem, not a missing one. */
const namedPoints = (raw: string | undefined) =>
  new Set((raw ?? '').split(',').flatMap((p) => { const m = /^\s*(q[1-9]\d*)\s*=/.exec(p); return m ? [m[1]!] : []; }));

/** With the test's total known, the model questions still without points: a problem naming them, with how to find them. */
function missingPoints(missing: string[], total: number, problems: string[]) {
  if (missing.length === 0) return;
  problems.push(`--points: the test's total is known (${total} points), so every model question needs its points; ${missing.slice(0, 30).join(', ')}${missing.length > 30 ? ', …' : ''} ${missing.length === 1 ? 'has' : 'have'} none. ${POINTS_HOW}`);
}

/**
 * The models and pace `learn models` records, checked against the card's ledger: every problem named, or the result.
 * --q lists confirmed question ids (comma-separated); --points gives them points ("q125=10,q126=16"), every one of
 * them once the test's total is known; --pace is the test's minutes for its total points ("60/100"); --none records
 * that there are none. --why always. --points or --pace without --q (and without --none) amends the models recorded:
 * points added or corrected, the questions, their waivers and their variations kept.
 */
export function parseModels(card: LearnCard, input: ModelsInput, now: Date): { models: LearnModels; pace?: LearnPace } | { problems: string[] } {
  if (!input.none && input.q === undefined && (input.points !== undefined || input.pace !== undefined)) return parseAmend(card, input);
  const problems: string[] = [];
  const why = String(input.why ?? '').replace(/\s+/g, ' ').trim();
  if (why.length < 3 || why.length > WHY_MAX) problems.push(`--why: say in 3 to ${WHY_MAX} characters why these are the questions the test is drawn from (or why there are none).`);
  const pace = parsePace(input.pace, problems);
  const ids = input.q === undefined ? [] : input.q.split(',').map((s) => s.trim()).filter(Boolean);
  if (input.none && input.q !== undefined) problems.push('Give either --q (the model questions) or --none (there are none), not both.');
  if (!input.none && ids.length === 0) problems.push('--q: list the model questions\' ids, comma-separated ("q99,q100,q125"), or give --none --why "..." when the test is drawn from no known questions.');
  if (input.none && input.points !== undefined) problems.push('--points: with --none there are no model questions to give points.');
  const override = input.override === undefined ? undefined : input.override.replace(/\s+/g, ' ').trim();
  if (override !== undefined && !input.none) problems.push('--override goes only with --none: it says why the test-like files are not what the test is drawn from.');
  if (input.none) {
    // A test-like file with confirmed questions is where a test is usually drawn from: --none needs a reason for each.
    const flagged = modelCandidates(card).files.filter((f) => f.testLike);
    if (flagged.length > 0 && override === undefined) {
      const list = flagged.map((f) => `${f.path} ("${f.testLike}"; ${plural(f.questions.length, 'confirmed question')}: ${f.questions.map((q) => q.id).join(',')})`).join('; ');
      problems.push(`--none: ${flagged.length === 1 ? 'this file looks' : 'these files look'} like what the test is drawn from: ${list}. This step asks which questions the test is drawn from, not whether the items cover them: items that carry these questions do not replace their variations. Name the model questions with --q (every question of a practice exam or past paper the test is drawn from; ${flagged[0]!.path} alone would be --q ${flagged[0]!.questions.map((q) => q.id).join(',')}), or, only when the test is not drawn from ${flagged.length === 1 ? 'it' : 'them'}, give --none --override "<for each of these files by name, why the test is not drawn from it>".`);
    } else if (override !== undefined) {
      if (override.length < 10 || override.length > OVERRIDE_MAX) problems.push(`--override: say in 10 to ${OVERRIDE_MAX} characters, for each test-like file by name, why the test is not drawn from it.`);
      const missing = flagged.filter((f) => !namedIn(override, f.path));
      if (missing.length > 0) problems.push(`--override: name each test-like file and say why the test is not drawn from it; it does not name ${missing.map((f) => f.path).join(', ')}.`);
    }
  }
  if (ids.length > MODELS_MAX) problems.push(`--q: at most ${MODELS_MAX} model questions.`);
  const ledger = new Map(ledgerQuestions(card.id).map((q) => [q.id, q]));
  const confirmed = new Set(confirmedQuestions(card.id).map((q) => q.id));
  const seen = new Set<string>();
  for (const q of ids) {
    if (!Q_ID.test(q)) { problems.push(`--q: "${q}" is not a question id; use ids from the reading ledger, like "q7".`); continue; }
    if (seen.has(q)) { problems.push(`--q: ${q} is listed twice.`); continue; }
    seen.add(q);
    if (!ledger.has(q)) problems.push(`--q: there is no question ${q} in the reading ledger.`);
    else if (!confirmed.has(q)) problems.push(`--q: ${q} is not a confirmed question (triage did not judge it posed, or it was waived since). A model question is one the material itself poses.`);
  }
  const total = pace?.points ?? card.pace?.points;
  const points = parsePoints(input.points, total, (q) => (seen.has(q) ? null : `--points: ${q} is not in --q.`), problems);
  // With the test's total known, each model question has its points (its items' pace and its variations rest on them).
  if (!input.none && total !== undefined) {
    const named = namedPoints(input.points);
    missingPoints([...seen].filter((q) => !named.has(q)), total, problems);
  }
  if (problems.length > 0) return { problems };
  const kept = new Set(ids);
  const unvaried = (card.models?.unvaried ?? []).filter((u) => kept.has(u.id));
  return {
    models: {
      questions: input.none ? [] : ids.map((id) => ({ id, ...(points.has(id) ? { points: points.get(id)! } : {}) })),
      why,
      ...(input.none && override !== undefined ? { override } : {}),
      ...(unvaried.length > 0 ? { unvaried } : {}),
      at: now.toISOString(),
    },
    ...(pace ? { pace } : {}),
  };
}

/** `learn models --points ... [--pace ...] --why "..."` without --q: points (and the pace) added to the models recorded. */
function parseAmend(card: LearnCard, input: ModelsInput): { models: LearnModels; pace?: LearnPace } | { problems: string[] } {
  const problems: string[] = [];
  const why = String(input.why ?? '').replace(/\s+/g, ' ').trim();
  if (why.length < 3 || why.length > WHY_MAX) problems.push(`--why: say in 3 to ${WHY_MAX} characters where these points come from in the material: stated for the question, from its part's points, or estimated.`);
  if (input.override !== undefined) problems.push('--override goes only with --none: it says why the test-like files are not what the test is drawn from.');
  const pace = parsePace(input.pace, problems);
  const models = card.models;
  if (!models) {
    problems.push(`The model questions are not recorded yet: name them with --q, each with its points (\`learn models --id ${card.id} --q q1,q2 --points q1=2,q2=10 [--pace 60/100] --why "..."\`). --points without --q only adds points to models already recorded.`);
    return { problems };
  }
  if (models.questions.length === 0 && input.points !== undefined) {
    problems.push(`--points: the card records no model questions (--none), so there is nothing to give points to. Name them with --q to record them again.`);
    return { problems };
  }
  const recorded = new Map(models.questions.map((q) => [q.id, q.points]));
  const total = pace?.points ?? card.pace?.points;
  const ids = models.questions.map((q) => q.id);
  const list = `${ids.slice(0, 30).join(', ')}${ids.length > 30 ? ', …' : ''}`;
  const given = parsePoints(input.points, total, (q) => (recorded.has(q) ? null : `--points: ${q} is not a model question of this card; points go to the ones recorded (${list}). To change which questions are the models, record them again with --q.`), problems);
  if (total !== undefined) {
    // Points kept from before must fit a new total too.
    for (const [q, p] of recorded) {
      if (p !== undefined && !given.has(q) && p > total) problems.push(`--points: ${q} is recorded as worth ${p} points, more than the test's total of ${total}: give it again (--points ${q}=...).`);
    }
    const named = namedPoints(input.points);
    missingPoints(ids.filter((q) => recorded.get(q) === undefined && !named.has(q)), total, problems);
  }
  if (problems.length > 0) return { problems };
  return {
    models: {
      ...models,
      questions: models.questions.map((q) => (given.has(q.id) ? { id: q.id, points: given.get(q.id)! } : q)),
      pointsWhy: why,
    },
    ...(pace ? { pace } : {}),
  };
}
