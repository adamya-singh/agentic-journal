import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NextRequest } from 'next/server';
import { cardGET, cardPOST, listGET, listPOST } from '../src/app/api/learn/handler.ts';
import { begin, check, dropItem, failBuild, markReady, needOf, note, recordModels, recordRead, recordSolved, reopenCard, saveDefinition, saveItems, showCard, showItem, triage, waive, waiveVariations } from '../src/lib/learn/build.ts';
import { answerAsk, askQuestion, recordIntake, recordResearched, saveWebPage } from '../src/lib/learn/asks.ts';
import { RESEARCH, urlProblem } from '../src/lib/learn/intake.ts';
import { drawPdf, pagesDir, pdfToolsAvailable } from '../src/lib/learn/pages.ts';
import { FIX_BATCH, outlinePath, stepKind, stepOf, unitOf, unitsLeft, type Step } from '../src/lib/learn/steps.ts';
import { firstPage, recordTriage, TRIAGE_BATCH } from '../src/lib/learn/triage.ts';
import { ensureWatchdog, removeWatchdog, tend, WATCHDOG_NAME } from '../src/lib/learn/watchdog.ts';
import { inventory, THIN_PAGE_CHARS } from '../src/lib/learn/reading.ts';
import { numberTokens, spoilersOf } from '../src/lib/learn/spoilers.ts';
import { learnBrief, learnRef } from '../src/lib/learn/brief.ts';
import { learnCommand } from '../src/lib/learn/cli.ts';
import { mathProblem } from '../src/lib/learn/math.ts';
import { buildMessage, continueCard, handoffCard, HANDOFF_DELAY_MS, HANDOFFS_MAX, launchArgs, requestCard, setLaunchRunner } from '../src/lib/learn/requests.ts';
import { LEASE_MS, notHeld, PARALLEL, readClaims, releaseRun, SCHEDULED_MS, settle, wanted, writeClaims } from '../src/lib/learn/claims.ts';
import { mappedPoints, paceRange, VARIATIONS } from '../src/lib/learn/models.ts';
import { answerText, DISAGREE_ROUNDS, itemSig, solveState, SOLVE_BATCH, SOLVE_LIMITS, toSolve } from '../src/lib/learn/solve.ts';
import { answerPartsOf, formOf, headingOf, partsOf, slotsIn, summaryLabels } from '../src/lib/learn/form.ts';
import { parseItems } from '../src/lib/learn/schema.ts';
import type { LearnCard } from '../src/lib/learn/types.ts';
import { cardIdFor, cardOrRefuse, createCard, isStale, readCard, withCardLock, writeCard } from '../src/lib/learn/store.ts';
import { LOCK_STALE_MS } from '../src/lib/learn/lock.ts';
import { cardTrack } from '../src/lib/learn/track.ts';
import { learnView, readinessOf, summaryOf } from '../src/lib/learn/view.ts';
import { practice } from '../src/lib/practice/practice.ts';
import { targetOf } from '../src/lib/practice/roi.ts';

// Every test gets its own data dir and its own OpenClaw workspace; builds are never launched.
let dir: string, ws: string;
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of ['BACKEND_DATA_DIR', 'OPENCLAW_WORKSPACE_DIR', 'LEARN_BUILD_DISABLED', 'LEARN_MONTAGE_DISABLED']) saved[k] = process.env[k];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-test-data-'));
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-test-ws-'));
  process.env.BACKEND_DATA_DIR = dir;
  process.env.OPENCLAW_WORKSPACE_DIR = ws;
  process.env.LEARN_BUILD_DISABLED = '1';
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(ws, { recursive: true, force: true });
});

const at = (day: number, hour = 9, minute = 0) => new Date(2026, 11, day, hour, minute, 0);   // Dec <day> 2026, his local time
const NOW = at(4);

// ---- A small card: 4 topics, 12 items (3 on each, as their importance of 3 or less calls for).

const text = (t: string) => ({ kind: 'text', text: t });
const POST = (title: string) => ({
  title, tldr: 'Why this one today.',
  sections: [{ name: 'Way in', gist: 'Start from the definition of $\\sigma$.', story: [text('Write $\\sigma(x) = 1/(1+e^{-x})$ first.')], detail: [] }],
});
const ITEM = (slug: string, topics: string[], difficulty = 'easy', over: Record<string, unknown> = {}) => ({
  slug, title: slug.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '), difficulty, topics,
  kind: 'Hand calculation', origin: 'new', minutes: null,
  question: [text('Compute $\\frac{d}{dx}\\sigma(x)$ at $x = 0$.')],
  post: POST(slug),
  answer: [text('$$\\sigma\'(x) = \\sigma(x)(1-\\sigma(x)) = \\tfrac14$$'), { kind: 'table', head: ['x', 'value'], rows: [['0', '$1/4$']] }],
  sources: [], ...over,
});
const DEFINITION = (over: Record<string, unknown> = {}) => ({
  name: 'Deep learning final', goal: 'The 60-minute final, 100 points.', deadline: '2026-12-15',
  basis: 'The cover page gives the points of each part.',
  tiers: [{ id: 'core', name: 'Core' }, { id: 'models', name: 'Models' }],
  topics: [
    { id: 'linear-algebra', name: 'Linear algebra', tier: 'core', importance: 2, needs: [], about: 'Shapes and products.', companies: 'Part A, 10 points' },
    { id: 'backprop', name: 'Backpropagation', tier: 'core', importance: 3, needs: ['linear-algebra'], about: 'Gradients by hand.', companies: 'Part B, 30 points' },
    { id: 'cnn', name: 'Convolutions', tier: 'models', importance: 2, needs: ['backprop'], about: '', companies: '' },
    { id: 'attention', name: 'Attention', tier: 'models', importance: 3, needs: ['backprop'], about: '', companies: '' },
  ],
  sources: [{ path: 'sources/final-2025.pdf', label: 'Final exam 2025' }],
  ...over,
});
const ITEMS = [
  ITEM('matrix-shapes', ['linear-algebra']), ITEM('outer-product', ['linear-algebra']), ITEM('rank-one', ['linear-algebra'], 'medium'),
  ITEM('sigmoid-grad', ['backprop'], 'easy', { minutes: 4, origin: 'source', carries: 'q1', sources: [{ label: 'Final 2025, B1', path: 'sources/final-2025.pdf', page: 2 }] }),
  ITEM('mlp-backprop', ['backprop', 'linear-algebra'], 'medium'), ITEM('softmax-grad', ['backprop'], 'hard'),
  ITEM('conv-output-size', ['cnn'], 'easy', { kind: 'Multiple choice' }), ITEM('conv-params', ['cnn']), ITEM('pooling-grad', ['cnn', 'backprop'], 'medium'),
  ITEM('attention-shapes', ['attention'], 'easy', { kind: 'Multiple choice' }), ITEM('scaled-dot', ['attention']), ITEM('mask-softmax', ['attention', 'backprop'], 'medium'),
];

/** A tiny real PDF of blank pages, written by hand with a correct cross-reference table. */
function tinyPdf(pages = 1): Buffer {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    ...Array.from({ length: pages }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] >>')];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A real PDF whose pages carry these words (Helvetica, one line each, cut at 90 characters a line); '' is a blank page. */
function wordsPdf(pages: string[]): Buffer {
  const n = pages.length;
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] /Count ${n} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((words, i) => {
    const lines = words.match(/.{1,90}/g) ?? [];
    const stream = lines.length ? `BT /F1 8 Tf 10 380 Td 10 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, '')}) '`).join(' ')} ET` : '';
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 400] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** What OpenClaw records after looking at the fixture's one page: one question in it, q1 (item "sigmoid-grad" carries it). */
const READ_ALL = [{
  path: 'sources/final-2025.pdf', read: 'whole', gives: 'Last year\'s final with its marking.',
  outline: [{ page: 1, says: 'Part B: B1, the derivative of the sigmoid at 0.' }],
  questions: [{ where: 'page 1, B1', what: 'The derivative of the sigmoid at 0.' }],
}];
/** One outline line for each of the first `n` pages. */
const outline = (n: number) => Array.from({ length: n }, (_, i) => ({ page: i + 1, says: `Page ${i + 1}: a slide.` }));

/** A card built the way OpenClaw builds it: request, begin, the file copied over and read, save, items, ready. */
function builtCard(over: Record<string, unknown> = {}, now = NOW) {
  const card = createCard('I want to prepare for my deep learning final exam on Dec 15', new Date(now.getTime() - 3_600_000));
  const b = begin(card.id, now);
  fs.writeFileSync(path.join(b.paths.sources, 'final-2025.pdf'), tinyPdf());
  recordRead(card.id, READ_ALL, now);
  saveDefinition(card.id, DEFINITION(over), now);
  saveItems(card.id, ITEMS, now);
  solveAll(card.id, now);
  markReady(card.id, now);
  return cardOrRefuse(card.id);
}
/** Every item not solved yet, recorded as solved blind and agreeing: what the solve step's runs leave. */
function solveAll(id: string, now = NOW) {
  const card = cardOrRefuse(id);
  card.items = card.items.map((i) => (solveState(i) === 'unsolved' || solveState(i) === 'pending' ? { ...i, solved: { sig: itemSig(i), answer: 'The same.', verdict: 'agree' as const, at: now.toISOString() } } : i));
  writeCard(card, now);
}
const refusedWith = (re: RegExp) => (e: unknown) => e instanceof Error && re.test(e.message);

// ---- Validation

test('refusals say where the problem is and what to do', () => {
  const card = createCard('Learn deep learning', NOW);
  begin(card.id, NOW);
  fs.writeFileSync(path.join(ws, 'learn', card.id, 'sources', 'final-2025.pdf'), tinyPdf());
  assert.throws(() => saveDefinition(card.id, DEFINITION(), NOW), refusedWith(/1 file is not read yet \(sources\/final-2025\.pdf\)\. Nothing was saved; run `begin` for the read step/));
  recordRead(card.id, READ_ALL, NOW);

  const badId = DEFINITION();
  (badId.topics as { id: string }[])[0]!.id = 'Linear Algebra';
  assert.throws(() => saveDefinition(card.id, badId, NOW), refusedWith(/topics\[0\]\.id: Use lowercase words and digits joined by hyphens/));

  const cycle = DEFINITION();
  (cycle.topics as { needs: string[] }[])[0]!.needs = ['attention'];
  assert.throws(() => saveDefinition(card.id, cycle, NOW), refusedWith(/the needs go round in a circle \((linear-algebra|backprop|attention) -> .* -> \1\)/));

  const noFile = DEFINITION({ sources: [{ path: 'sources/missing.pdf', label: 'x' }] });
  assert.throws(() => saveDefinition(card.id, noFile, NOW), refusedWith(/no file "sources\/missing\.pdf" in the card's folder\. Copy it there first/));
  assert.throws(() => saveDefinition(card.id, DEFINITION({ deadline: '2026-02-30' }), NOW), refusedWith(/deadline: A real day, YYYY-MM-DD/));
  assert.throws(() => saveDefinition(card.id, DEFINITION({ topics: DEFINITION().topics.slice(0, 2) }), NOW), refusedWith(/Give 3 to 30 topics/));

  assert.throws(() => saveItems(card.id, ITEMS, NOW), refusedWith(/Save the definition first/));
  saveDefinition(card.id, DEFINITION(), NOW);

  // All or nothing, every problem named by its item.
  const wrong = [
    ITEM('rnn-unroll', ['rnn']),
    ITEM('broken-math', ['backprop'], 'easy', { answer: [text('So $\\frac{1}{ is the answer.')] }),
    ITEM('money', ['backprop'], 'easy', { question: [text('It costs $5 to run.')] }),
    ITEM('no-answer', ['backprop'], 'easy', { answer: [] }),
    ITEM('figure-answer', ['backprop'], 'easy', { answer: [{ kind: 'command', text: 'ls' }] }),
    ITEM('fine-one', ['cnn']),
  ];
  let message = '';
  try { saveItems(card.id, wrong, NOW); } catch (e) { message = (e as Error).message; }
  assert.match(message, /^The items were refused\. Nothing was saved\. Fix these:/);
  assert.match(message, /Item "rnn-unroll", topics: there is no topic "rnn" on this card\. Use one of: linear-algebra, backprop, cnn, attention\./);
  assert.match(message, /Item "broken-math", answer, block 1 \(text\): the math \$\\frac\{1\}\{ is the answer\.\$|Item "broken-math", answer, block 1 \(text\): .*opens math/);
  assert.match(message, /Item "money", question, block 1 \(text\): .*A \$ that means money is written \\\$\./);
  assert.match(message, /Item "no-answer", answer: Give the worked answer: at least one block\./);
  assert.match(message, /Item "figure-answer", answer\[0\]: A "command" block: use only text, listing and table blocks here\./);
  assert.doesNotMatch(message, /fine-one/);
  assert.equal(cardOrRefuse(card.id).items.length, 0);

  // KaTeX's own words come back for LaTeX that is closed but broken.
  assert.match(mathProblem('Then $\\frac{1}{2$ follows.'), /does not parse \(KaTeX: .*\)\. Fix the LaTeX\./);
  assert.match(mathProblem('Use $\\foo{x}$.'), /Undefined control sequence: \\foo/);
  assert.equal(mathProblem('Costs \\$5, and $x^2$ and $$\\sum_i x_i$$ and `$HOME`.'), '');
});

// ---- The build

test('begin, save, items, check, ready', () => {
  const card = createCard('I want to prepare for my deep learning final exam on Dec 15', NOW);
  assert.equal(card.status, 'requested');
  assert.throws(() => saveDefinition(card.id, DEFINITION(), NOW), refusedWith(/is requested: run `learn begin --id deep-learning-final-exam` first/));

  const b = begin(card.id, NOW);
  assert.equal(b.status, 'building');
  assert.equal(b.workspaceId, `learn-${card.id}`);
  assert.equal(b.request.prompt, 'I want to prepare for my deep learning final exam on Dec 15');
  assert.equal(b.paths.folder, path.join(ws, 'learn', card.id) + path.sep);
  assert.ok(fs.statSync(path.join(ws, 'learn', card.id, 'sources')).isDirectory());
  assert.ok(fs.statSync(path.join(ws, 'learn', card.id, 'work')).isDirectory());
  assert.equal(b.paths.cardFile, path.join(dir, 'learn', card.id, 'card.json'));
  assert.equal(b.limits.readyItems, 10);
  assert.equal(begin(card.id, NOW).status, 'building');                     // fine to call again

  fs.writeFileSync(path.join(b.paths.sources, 'final-2025.pdf'), tinyPdf());
  assert.equal(recordRead(card.id, READ_ALL, NOW).questions[0]!.id, 'q1');
  assert.deepEqual(saveDefinition(card.id, DEFINITION(), NOW).saved, { topics: 4, tiers: 2, sources: 1, items: 0 });
  assert.equal(cardOrRefuse(card.id).name, 'Deep learning final');

  assert.throws(() => markReady(card.id, NOW), refusedWith(/The card has 0 items; it needs at least 10\.[\s\S]*Topic "linear-algebra" is the main topic of 0 items; its importance calls for 3 \(max\(3, importance\)\)\. Write 3 more\.[\s\S]*1 question of his material is on no item: q1\./));
  const first = saveItems(card.id, ITEMS.slice(0, 7), NOW);
  assert.deepEqual([first.added, first.replaced, first.items], [7, [], 7]);
  let report = check(card.id);
  assert.equal(report.canBeReady, false);
  assert.deepEqual(report.noItems, ['attention']);
  assert.deepEqual(report.thin, [{ id: 'cnn', have: 1, need: 3 }, { id: 'attention', have: 0, need: 3 }]);
  assert.deepEqual(report.topics.map((t) => [t.id, t.need]), [['backprop', 3], ['attention', 3], ['linear-algebra', 3], ['cnn', 3]]);   // by importance
  assert.deepEqual([report.unread, report.uncarried, report.step], [[], [], 'topic-items']);
  assert.deepEqual(report.byKind, { 'Hand calculation': 6, 'Multiple choice': 1 });

  const rest = saveItems(card.id, [...ITEMS.slice(6), { ...ITEMS[0]!, title: 'Matrix shapes, again' }], NOW);
  assert.deepEqual([rest.added, rest.replaced, rest.items], [5, ['matrix-shapes', 'conv-output-size'], 12]);
  // Every item is solved again blind before the card is ready.
  report = check(card.id);
  assert.deepEqual([report.canBeReady, report.step, report.solve.toSolve], [false, 'solve', 12]);
  assert.match(report.blocking.join('\n'), /^12 items are not solved blind yet: matrix-shapes, outer-product, /);
  solveAll(card.id);
  report = check(card.id);
  assert.deepEqual([report.canBeReady, report.blocking, report.noItems, report.missingSources, report.thin, report.unread], [true, [], [], [], [], []]);
  assert.deepEqual([report.questionsInMaterial, report.sourceItems, report.spoilers, report.uncarried, report.waived, report.step], [1, 1, [], [], [], 'finish']);
  // Items stay grouped by main topic in the map's order.
  assert.deepEqual(cardOrRefuse(card.id).items.map((i) => i.topics[0]), ['linear-algebra', 'linear-algebra', 'linear-algebra', 'backprop', 'backprop', 'backprop', 'cnn', 'cnn', 'cnn', 'attention', 'attention', 'attention']);

  // A definition that drops a topic saved items train is refused, naming them.
  const without = DEFINITION({ topics: DEFINITION().topics.filter((t) => t.id !== 'cnn') });
  assert.throws(() => saveDefinition(card.id, without, NOW), refusedWith(/Item "conv-output-size" trains "cnn": keep the topic, or drop the item first/));

  assert.equal(note(card.id, 'Writing the attention items now.', NOW).progress.at(-1)!.note, 'Writing the attention items now.');
  assert.equal(markReady(card.id, NOW).status, 'ready');
  assert.equal(begin(card.id, NOW).status, 'ready');                        // growing a ready card does not reopen it
  assert.equal(saveItems(card.id, [ITEM('extra-attention', ['attention'], 'hard')], NOW).items, 13);   // cards grow
  assert.equal(dropItem(card.id, 'extra-attention', NOW).items, 12);
  assert.throws(() => failBuild(card.id, 'x', NOW), refusedWith(/a ready card does not fail/));

  // The CLI's envelope reads the same commands.
  assert.equal((learnCommand('list', [], NOW) as unknown[]).length, 1);
  assert.throws(() => learnCommand('note', ['--id', card.id], NOW), refusedWith(/^Usage: learn note --id <id> --text/));
  assert.throws(() => learnCommand('nope', [], NOW), refusedWith(/^Usage: learn list \| learn begin/));
});

test('save on a ready card: weights, needs and words may change; it must stay ready and keep topics his record names', () => {
  const card = builtCard();
  // A weight, a need and a name corrected: saved, items kept.
  const fixed = DEFINITION();
  (fixed.topics as { id: string; importance: number; needs: string[]; name: string }[])[2]!.importance = 4;
  (fixed.topics as { needs: string[] }[])[3]!.needs = ['backprop', 'linear-algebra'];
  (fixed.topics as { name: string }[])[0]!.name = 'Linear algebra (shapes)';
  assert.equal(saveDefinition(card.id, fixed, NOW).saved.items, 12);
  assert.equal(cardOrRefuse(card.id).topics[2]!.importance, 4);
  assert.equal(cardOrRefuse(card.id).status, 'ready');

  // A new topic with no items would leave the card not ready.
  const grown = DEFINITION({ topics: [...DEFINITION().topics, { id: 'rnn', name: 'Recurrent nets', tier: 'models', importance: 5, needs: [], about: '', companies: '' }] });
  assert.throws(() => saveDefinition(card.id, grown, NOW), refusedWith(/the card is ready and would not be after it[\s\S]*Topic "rnn" has 0 items; every topic needs at least 2\./));

  // A topic he has practised keeps its id; one his record never names may go (with its items dropped first).
  const p = practice(cardTrack(cardOrRefuse(card.id), NOW));
  p.setScore('attention', 5, 'He argued it well.', 'you', NOW);
  for (const slug of ['attention-shapes', 'scaled-dot', 'mask-softmax']) dropItem(card.id, slug, NOW);
  const noAttention = DEFINITION({ topics: DEFINITION().topics.filter((t) => t.id !== 'attention') });
  assert.throws(() => saveDefinition(card.id, noAttention, NOW), refusedWith(/his record speaks of topics it removes[\s\S]*Topic "attention" stays: his score on it has changed, and his score on it is 5, not the starting 3\. Keep its id/));
  saveItems(card.id, [ITEM('conv-stride', ['cnn'])], NOW);                     // back to 10 items without attention
  const noLinearAlgebra = DEFINITION({ topics: DEFINITION().topics.filter((t) => t.id !== 'linear-algebra').map((t) => ({ ...t, needs: t.needs.filter((n) => n !== 'linear-algebra') })) });
  for (const slug of ['matrix-shapes', 'outer-product', 'rank-one']) dropItem(card.id, slug, NOW);
  assert.throws(() => saveDefinition(card.id, noLinearAlgebra, NOW), refusedWith(/Item "mlp-backprop" trains "linear-algebra"/));
});

test('show: the definition and an index of items with his tries, or one item whole', () => {
  const card = builtCard();
  const p = practice(cardTrack(card, NOW));
  const pick = learnView(card, NOW).pick!;
  p.report({ outcome: 'failed', minutes: null, note: '' }, NOW);
  const all = showCard(card.id, NOW);
  assert.equal(all.definition.name, 'Deep learning final');
  assert.equal(all.definition.topics.length, 4);
  assert.equal(all.status, 'ready');
  assert.equal(all.items.length, 12);
  assert.deepEqual(Object.keys(all.items[0]!), ['slug', 'title', 'topics', 'difficulty', 'kind', 'origin', 'minutes', 'attempts']);
  assert.equal(all.items.find((i) => i.slug === pick.slug)!.attempts, 1);
  assert.equal(all.items.filter((i) => i.attempts === 0).length, 11);
  const one = learnCommand('show', ['--id', card.id, '--slug', 'sigmoid-grad'], NOW) as ReturnType<typeof showItem>;
  assert.ok(one.item.question.length > 0 && one.item.answer.length > 0 && one.item.post.sections.length > 0);
  assert.deepEqual(one.item.sources, [{ label: 'Final 2025, B1', path: 'sources/final-2025.pdf', page: 2 }]);
  assert.throws(() => showItem(card.id, 'nope', NOW), refusedWith(/There is no item "nope" on "deep-learning-final-exam"\. Its items are: matrix-shapes, /));
  assert.throws(() => learnCommand('show', ['--id', card.id, '--slug'], NOW), refusedWith(/^Usage: learn show --id <id> \[--slug <slug>\]/));
});

test('fail, then continue only when builds can be launched', async () => {
  const card = createCard('Organic chemistry midterm', NOW);
  begin(card.id, NOW);
  assert.equal(failBuild(card.id, 'The folder had no readable files.', NOW).status, 'failed');
  assert.equal(summaryOf(cardOrRefuse(card.id), NOW).error, 'The folder had no readable files.');
  await assert.rejects(continueCard(card.id, NOW), refusedWith(/builds are turned off/));
  assert.equal(begin(card.id, at(5)).status, 'building');                   // a failed build can be begun again
});

// ---- The card as a practice track

test('the track ranks and picks; report moves scores and next gives another the same day', () => {
  const card = builtCard();
  const track = cardTrack(card, NOW);
  assert.equal(track.id, `learn-${card.id}`);
  assert.deepEqual(track.againAfter, { failed: 1, hint: 2 });                // the exam is 11 days off
  assert.deepEqual(cardTrack({ ...card, deadline: null }, NOW).againAfter, { failed: 3, hint: 5 });
  assert.equal(track.pool.find((p) => p.slug === 'sigmoid-grad')!.minutes, 4);
  assert.deepEqual(track.pool.filter((p) => p.topics[0] === 'cnn').map((p) => p.order), [0, 1, 2]);

  const view = learnView(card, NOW);
  assert.ok(view.pick);
  assert.equal(view.pick.url, '');
  assert.equal(view.pick.topic, view.topics[0]!.topic);
  assert.equal(view.pick.kind, card.items.find((i) => i.slug === view.pick!.slug)!.kind);
  assert.deepEqual(view.pick.post, card.items.find((i) => i.slug === view.pick!.slug)!.post);   // the item's post, read live
  assert.ok(view.item && view.item.question.length > 0 && view.item.answer.length > 0);
  assert.deepEqual([view.track.paidName, view.track.problemUrl, view.track.more, view.track.account], ['', '', true, false]);
  assert.deepEqual([view.today, view.left, view.attempt, view.card.readiness !== null], [0, 12, null, true]);

  const p = practice(cardTrack(card, NOW));
  assert.throws(() => p.next(NOW), refusedWith(/Say how ".*" went first, or ask for a different one instead\./));
  const before = p.readStore().skills[view.pick.topic]!.score;
  p.report({ outcome: 'alone', minutes: 3, note: '' }, NOW);
  assert.ok(p.readStore().skills[view.pick.topic]!.score > before);
  assert.throws(() => p.repick(NOW), refusedWith(/take the next one instead/));
  const second = p.next(NOW);
  assert.notEqual(second.slug, view.pick.slug);
  const after = learnView(cardOrRefuse(card.id), NOW);
  assert.equal(after.pick!.slug, second.slug);
  assert.equal(after.attempt, null);                                         // the new pick is untried
  assert.equal(after.today, 1);
  p.report({ outcome: 'hint', minutes: null, note: '' }, NOW);
  const third = p.next(NOW);
  assert.ok(![view.pick.slug, second.slug].includes(third.slug));
  assert.equal(p.readStore().days.filter((d) => d.date === '2026-12-04').length, 3);   // every pick of the day is kept
  assert.equal(learnView(cardOrRefuse(card.id), NOW).today, 2);
  assert.equal(summaryOf(cardOrRefuse(card.id), NOW).today, 2);
  assert.equal(p.digest(NOW).today.picks, 3);
  // Tomorrow's digest reads yesterday by its latest pick.
  assert.equal(p.digest(at(5)).yesterday!.pick.slug, third.slug);
  assert.equal(p.digest(at(5)).yesterday!.picks, 3);
});

test('several picks a day: the record keeps 90 days of picks, not 90 picks, and a day is judged by its latest', () => {
  const card = builtCard();
  const p = practice(cardTrack(card, NOW));
  p.ensureToday(NOW);
  p.report({ outcome: 'alone', minutes: 3, note: '' }, NOW);
  const second = p.next(NOW);                                               // left untried: the day's latest
  assert.deepEqual(p.untriedRun(p.readStore(), '2026-12-05'), { slug: second.slug, title: second.title, days: 1 });
  p.report({ outcome: 'hint', minutes: null, note: '' }, NOW);
  assert.equal(p.untriedRun(p.readStore(), '2026-12-05'), null);           // its latest was tried
  // OpenClaw's pick replaces only an untried current pick, and never brings back one he tried today.
  assert.throws(() => p.setPick({ slug: 'conv-params', topic: 'cnn', why: 'x', post: null }, NOW), refusedWith(/already tried today's problem/));
  const third = p.next(NOW);
  assert.throws(() => p.setPick({ slug: second.slug, topic: second.topic, why: 'x', post: null }, NOW), refusedWith(/already tried ".*" today; pick another/));
  const other = card.items.find((i) => ![second.slug, third.slug].includes(i.slug) && !p.readStore().attempts.some((a) => a.slug === i.slug))!;
  assert.equal(p.setPick({ slug: other.slug, topic: other.topics[0]!, why: 'OpenClaw thinks this one.', post: null }, NOW).slug, other.slug);
  assert.equal(p.readStore().days.filter((d) => d.date === '2026-12-04').length, 3);   // it took the third's place
  for (let i = 1; i <= 95; i++) p.ensureToday(at(4 + i));
  const days = p.readStore().days;
  assert.equal(new Set(days.map((d) => d.date)).size, 90);
  assert.equal(days.length, 90);                                            // Dec 4's three picks fell off together
});

test('a failed item comes back the next day when the exam is near, not when it is far', () => {
  const near = builtCard();
  const p = practice(cardTrack(near, NOW));
  const pick = learnView(near, NOW).pick!;
  p.report({ outcome: 'failed', minutes: null, note: '' }, NOW);
  const tomorrow = practice(cardTrack(near, at(5)));
  const back = tomorrow.candidatesFor(pick.topic, tomorrow.readStore().skills, tomorrow.readStore().attempts, tomorrow.track.pool, at(5));
  assert.equal(back[0]!.problem.slug, pick.slug);
  assert.equal(back[0]!.again, true);
  assert.match(back[0]!.why, /^Could not solve it on 2026-12-04: due another go\./);

  // The same card with no deadline waits three days.
  const far = { ...near, deadline: null };
  const later = practice(cardTrack(far, at(5)));
  assert.ok(!later.candidatesFor(pick.topic, later.readStore().skills, later.readStore().attempts, later.track.pool, at(5)).some((c) => c.problem.slug === pick.slug));
  const third = practice(cardTrack(far, at(7)));
  assert.equal(third.candidatesFor(pick.topic, third.readStore().skills, third.readStore().attempts, third.track.pool, at(7))[0]!.problem.slug, pick.slug);
});

test('an item\'s own minutes decide what counts as fast', () => {
  const card = builtCard();
  const p = practice(cardTrack(card, NOW));
  const tried = { difficulty: 'easy' as const, outcome: 'alone' as const, reported: true, wrong: null };
  // 5 minutes is fast for an easy item (5), not for one budgeted at 4: twice the budget is slow.
  assert.ok(p.stepFor({ ...tried, minutes: 5 }, 3) > p.stepFor({ ...tried, minutes: 5 }, 3, 4));
  assert.ok(p.stepFor({ ...tried, minutes: 9 }, 3, 4) < p.stepFor({ ...tried, minutes: 4 }, 3, 4));
  const attempt = { at: NOW.toISOString(), date: '2026-12-04', slug: 'sigmoid-grad', title: 'x', difficulty: 'easy' as const, topics: ['backprop'], outcome: 'alone' as const, minutes: 9, note: '', reported: true, wrong: null };
  const skills = p.readStore().skills;
  const slow = p.applyAttempt(skills, attempt, NOW).skills.backprop!.score;
  const easyDefault = p.applyAttempt(skills, { ...attempt, slug: 'conv-params', topics: ['backprop'] }, NOW).skills.backprop!.score;
  assert.ok(slow < easyDefault, `${slow} < ${easyDefault}`);
});

test('readiness: importance-weighted progress to the targets, null until ready', () => {
  const card = builtCard();
  const skills = practice(cardTrack(card, NOW)).readStore().skills;
  const expected = Math.round(100 * card.topics.reduce((s, t) => s + t.importance * Math.min(1, 3 / targetOf(t)), 0) / card.topics.reduce((s, t) => s + t.importance, 0));
  assert.equal(readinessOf(card, skills), expected);
  const p = practice(cardTrack(card, NOW));
  for (const t of card.topics) p.setScore(t.id, 10, 'Aced the practice exam.', 'you', NOW);
  assert.equal(summaryOf(card, NOW).readiness, 100);
  assert.equal(readinessOf({ ...card, status: 'building' }, skills), null);
  const s = summaryOf(card, NOW);
  assert.equal(s.weakest.length, 3);
  assert.deepEqual([s.items, s.topics, s.status, s.daysLeft], [12, 4, 'ready', 11]);
  assert.ok(s.next && s.next.title && s.next.kind);
});

test('stale: requested or building with nothing heard for over 40 minutes', () => {
  const card = createCard('Linear algebra for the quals', at(4, 9));
  assert.equal(isStale(card, at(4, 9, 40)), false);
  assert.equal(isStale(card, at(4, 9, 41)), true);
  begin(card.id, at(4, 9, 30));                                              // begin leaves a note: heard from at 9:30
  assert.equal(isStale(cardOrRefuse(card.id), at(4, 10, 5)), false);
  note(card.id, 'Reading lecture 7.', at(4, 10, 0));
  assert.equal(summaryOf(cardOrRefuse(card.id), at(4, 10, 39)).stale, false);
  assert.equal(summaryOf(cardOrRefuse(card.id), at(4, 10, 41)).stale, true);
  const ready = builtCard();
  assert.equal(isStale(ready, at(9)), false);
});

test('requestCard: a unique id, the request kept, nothing launched when builds are off', async () => {
  const one = await requestCard('I want to prepare for my Deep Learning final!', NOW);
  const two = await requestCard('I want to prepare for my Deep Learning final!', NOW);
  assert.deepEqual([one.card.id, two.card.id], ['deep-learning-final', 'deep-learning-final-2']);
  assert.deepEqual([one.launched, two.launched], [false, false]);
  assert.equal(one.card.status, 'requested');
  assert.equal(one.card.name, 'I want to prepare for my Deep Learning final!');
  assert.equal(cardIdFor('Help me learn to', () => false), 'help-me-learn-to'.split('-').filter(Boolean).slice(0, 4).join('-'));
  assert.equal(cardIdFor('Échecs: ouvertures', () => false), 'echecs-ouvertures');
  assert.equal(createCard('x'.repeat(120), NOW).name.length <= 61, true);
  await assert.rejects(requestCard('hi', NOW), refusedWith(/in 3 to 2000 characters/));
  // The launch: his words never go in it; the run reads them from begin.
  const args = launchArgs('deep-learning-final', NOW);
  assert.deepEqual(args.slice(0, 2), ['cron', 'add']);
  assert.equal(args[args.indexOf('--timeout-seconds') + 1], '1800');
  assert.equal(args[args.indexOf('--session') + 1], 'isolated');
  assert.ok(args.includes('--delete-after-run') && args.includes('--no-deliver'));
  assert.doesNotMatch(args.join(' '), /Deep Learning final!/);
  assert.match(buildMessage('deep-learning-final', '/repo'), /^Use the agentic-journal-learning-card skill and build learning card deep-learning-final: run `npm run -s learn -- begin --id deep-learning-final` in \/repo first;/);
});

// ---- The API

const req = (url: string, body: unknown) => new NextRequest(`http://127.0.0.1:3000${url}`, {
  method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' },
});

test('the API: request, view, practise, archive', async () => {
  const made = await (await listPOST(req('/api/learn', { prompt: 'Probability for the quant interview' }))).json();
  assert.equal(made.success, true);
  assert.equal(made.data.id, 'probability-quant-interview');
  assert.equal(made.data.building, false);
  assert.equal(made.data.cards[0].status, 'requested');
  assert.equal((await listPOST(req('/api/learn', { prompt: 'x' }))).status, 400);
  const foreign = new NextRequest('http://127.0.0.1:3000/api/learn', { method: 'POST', body: '{"prompt":"abcd"}', headers: { origin: 'https://evil.example' } });
  assert.equal((await listPOST(foreign)).status, 403);

  // A card that is not ready answers with no pick and refuses practice.
  const waiting = await (await cardGET(made.data.id)).json();
  assert.equal(waiting.data.pick, null);
  assert.equal(waiting.data.card.status, 'requested');
  assert.equal((await cardPOST(req('/x', { action: 'next' }), made.data.id)).status, 409);

  const card = builtCard();
  const view = await (await cardGET(card.id)).json();
  assert.ok(view.data.pick.slug);
  const reported = await (await cardPOST(req('/x', { action: 'report', outcome: 'alone', minutes: 5 }), card.id)).json();
  assert.equal(reported.data.attempt.outcome, 'alone');
  const next = await (await cardPOST(req('/x', { action: 'next' }), card.id)).json();
  assert.notEqual(next.data.pick.slug, view.data.pick.slug);
  assert.equal(next.data.today, 1);
  const unknown = await (await cardPOST(req('/x', { action: 'plan', paid: true }), card.id)).json();
  assert.equal(unknown.error, 'Unknown change. Use report {outcome, minutes, note}, score {topic, score, why}, repick, next, continue, answer {ask, answer} or archive.');
  assert.equal((await cardPOST(req('/x', { action: 'continue' }), card.id)).status, 409);

  assert.equal((await cardPOST(req('/x', { action: 'archive' }), card.id)).status, 200);
  assert.equal(readCard(card.id)!.archived, true);
  const gone = await cardGET(card.id);
  assert.equal(gone.status, 404);
  assert.match((await gone.json()).error, /There is no learning card/);
  const list = await (await listGET()).json();
  assert.deepEqual(list.data.cards.map((c: { id: string }) => c.id), [made.data.id]);
  assert.equal((await cardGET('../etc')).status, 404);
});

// ---- The workspace "learn-<id>"

test('the learn-<id> workspace: its brief resolves, and a file of the card shows as a tab', async () => {
  const card = builtCard();
  const taskId = `learn-${card.id}`;
  assert.deepEqual(learnRef(taskId), { task: { id: taskId, text: 'Deep learning final' }, listType: 'want-to-do' });
  assert.equal(learnRef('learn-nope'), null);
  assert.equal(learnRef('exp-1'), null);
  const brief = learnBrief(taskId, NOW)!;
  assert.match(brief.notesMarkdown!, new RegExp(`^This is learning card ${card.id}: "Deep learning final", deadline 2026-12-15\\.`));
  assert.match(brief.notesMarkdown!, /npm run -s learn -- view --id/);
  assert.match(brief.notesMarkdown!, /smallest nudge that unblocks him, not the answer, unless he asks for the answer/);
  assert.match(brief.notesMarkdown!, /agentic-journal-learning-card skill/);

  const { workspaceRef, loadTaskBrief } = await import('../src/app/api/tasks/brief/build.ts');
  assert.equal(workspaceRef(taskId)?.task.text, 'Deep learning final');
  assert.equal(loadTaskBrief(taskId, NOW)?.title, 'Deep learning final');

  // OpenClaw adds the card's PDF as a tab through the task-workspace API, and the files route serves it.
  const { POST: workspacePOST } = await import('../src/app/api/tasks/workspace/route.ts');
  const { GET: filesGET } = await import('../src/app/api/tasks/files/route.ts');
  const block = { kind: 'file', id: 'final-2025', path: `learn/${card.id}/sources/final-2025.pdf`, label: 'Final exam 2025' };
  const added = await workspacePOST(new NextRequest('http://127.0.0.1:3000/api/tasks/workspace', {
    method: 'POST', body: JSON.stringify({ taskId, action: 'block', block }), headers: { 'content-type': 'application/json' },
  }));
  const addedJson = await added.json();
  assert.equal(added.status, 200, JSON.stringify(addedJson));
  assert.ok(addedJson.data.work.blocks.some((b: { kind: string; path?: string }) => b.kind === 'file' && b.path === block.path));
  const meta = await (await filesGET(new NextRequest(`http://127.0.0.1:3000/api/tasks/files?id=${taskId}&block=final-2025`))).json();
  assert.equal(meta.success, true, JSON.stringify(meta));
  assert.deepEqual([meta.data.name, meta.data.kind, meta.data.pages], ['final-2025.pdf', 'pdf', 1]);
  const raw = await filesGET(new NextRequest(`http://127.0.0.1:3000/api/tasks/files?id=${taskId}&block=final-2025&raw=1`));
  assert.equal(raw.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await raw.arrayBuffer()).subarray(0, 8).toString(), '%PDF-1.4');
});

test('writeCard keeps what is written; an unreadable id is no card', () => {
  const card = createCard('Rust ownership', NOW);
  writeCard({ ...card, goal: 'Borrow checker' }, NOW);
  assert.equal(readCard(card.id)!.goal, 'Borrow checker');
  assert.equal(readCard('Not An Id'), null);
  assert.throws(() => cardOrRefuse('Not An Id'), refusedWith(/is not a card id/));
});

// ---- Reading ledger, enough items where the points are, spoilers, handing a build on


/** A card begun, its fixture PDF read (q1), and its definition saved. */
function begun(over: Record<string, unknown> = {}) {
  const card = createCard('Deep learning final', NOW);
  const b = begin(card.id, NOW);
  fs.writeFileSync(path.join(b.paths.sources, 'final-2025.pdf'), tinyPdf());
  recordRead(card.id, READ_ALL, NOW);
  saveDefinition(card.id, DEFINITION(over), NOW);
  return { id: card.id, sources: b.paths.sources };
}
const stepNow = (id: string, draw = false) => stepOf(cardOrRefuse(id), draw);
const kindsOf = (step: Step) => step.kind === 'read' ? step.files.map((f) => f.path) : step.kind;

test('inventory lists every file under sources/ with its pages, pictures and lines and its ledger entry', () => {
  const { id, sources } = begun();
  fs.mkdirSync(path.join(sources, 'lectures'));
  fs.writeFileSync(path.join(sources, 'lectures', 'notes.md'), '# Week 1\nBackprop\nChain rule\n');
  fs.writeFileSync(path.join(sources, 'slide.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(sources, '.DS_Store'), 'x');
  fs.writeFileSync(path.join(sources, 'empty.txt'), '');
  const inv = inventory(id);
  assert.deepEqual(inv.files.map((f) => [f.path, f.kind]), [['sources/final-2025.pdf', 'pdf'], ['sources/lectures/notes.md', 'text'], ['sources/slide.png', 'image']]);
  const pdf = inv.files[0]!;
  assert.deepEqual([pdf.pages, pdf.thinPages, pdf.entry!.read, pdf.entry!.questions], [1, [1], 'whole', [{ id: 'q1', where: 'page 1, B1', what: 'The derivative of the sigmoid at 0.' }]]);
  assert.equal(inv.files[1]!.lines, 4);
  assert.deepEqual(inv.unread, ['sources/lectures/notes.md', 'sources/slide.png']);
  assert.equal('note' in inv, false);
  assert.ok(THIN_PAGE_CHARS === 200);
  assert.ok(fs.existsSync(path.join(dir, 'learn', id, 'reading.json')));
  assert.equal(fs.existsSync(path.join(ws, 'learn', id, 'reading.json')), false);

  // Without poppler, PDFs carry no pages and the inventory says so once.
  process.env.LEARN_PDF_TOOLS_DISABLED = '1';
  try {
    const bare = inventory(id);
    assert.equal(bare.files[0]!.pages, undefined);
    assert.match(bare.note!, /pdfinfo, pdftotext and pdftoppm are not installed/);
  } finally { delete process.env.LEARN_PDF_TOOLS_DISABLED; }
});

test('the steps of a whole build: gather, read in batches (text, then images, then about 60 PDF pages), map, triage, source items, topics, fix, finish', async () => {
  process.env.LEARN_MONTAGE_DISABLED = '1';                                  // one PNG a page: quick, and checkable
  const card = createCard('Deep learning final', NOW);
  const b = begin(card.id, NOW);
  assert.equal(b.step.kind, 'gather');
  assert.equal(b.runMinutes, 25);
  assert.match((b.step as { say: string }).say, /sources\/no-material\.md/);
  // The CLI's begin also answers for the watchdog (off here: builds are disabled).
  assert.equal((await (learnCommand('begin', ['--id', card.id], NOW) as Promise<{ watchdog: string }>)).watchdog, 'disabled');

  const src = b.paths.sources;
  fs.writeFileSync(path.join(src, 'notes.md'), '# Week 3\nQ. Why does the KL term pull the posterior to the prior?\n');
  fs.writeFileSync(path.join(src, 'whiteboard.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(src, 'a.pdf'), tinyPdf(25));
  fs.writeFileSync(path.join(src, 'b.pdf'), tinyPdf(25));
  fs.writeFileSync(path.join(src, 'c.pdf'), tinyPdf(20));
  fs.writeFileSync(path.join(src, 'long.pdf'), tinyPdf(61));

  // Text first.
  let step = stepNow(card.id);
  assert.deepEqual([kindsOf(step), (step as { left: number }).left], [['sources/notes.md'], 5]);
  assert.deepEqual((step as Extract<Step, { kind: 'read' }>).files[0], { path: 'sources/notes.md', kind: 'text', bytes: 66, lines: 3 });
  assert.throws(() => recordRead(card.id, [{ path: 'sources/a.pdf', read: 'whole', gives: 'x', outline: outline(25) }], NOW), refusedWith(/Entry "sources\/a\.pdf": this file is not in the current read step/));
  const notes = recordRead(card.id, [{ path: 'sources/notes.md', read: 'whole', gives: 'Week 3 notes.', questions: [{ where: 'line 2', what: 'Why the KL term pulls to the prior.' }] }], NOW);
  assert.deepEqual(notes.questions, [{ id: 'q1', path: 'sources/notes.md', where: 'line 2', what: 'Why the KL term pulls to the prior.' }]);

  // Then images, each its own sheet.
  step = stepNow(card.id);
  assert.deepEqual(kindsOf(step), ['sources/whiteboard.png']);
  assert.deepEqual((step as Extract<Step, { kind: 'read' }>).files[0]!.sheets, [{ file: path.join(src, 'whiteboard.png'), pages: [1, 1] }]);
  recordRead(card.id, [{ path: 'sources/whiteboard.png', read: 'whole', gives: 'A photo of the board.', outline: [{ page: 1, says: 'The ELBO split into two terms.' }] }], NOW);

  // Then PDFs: 25 + 25 pages in one run; the next 20 would pass 60.
  const drawn = begin(card.id, NOW).step as Extract<Step, { kind: 'read' }>;
  assert.deepEqual([drawn.files.map((f) => [f.path, f.pages]), drawn.left], [[['sources/a.pdf', 25], ['sources/b.pdf', 25]], 2]);
  if (pdfToolsAvailable()) {
    const a = drawn.files[0]!;
    assert.equal(a.sheets!.length, 25);                                       // no montage: one PNG a page
    assert.deepEqual(a.sheets![6], { file: path.join(ws, 'learn', card.id, 'work', 'pages', 'a', '7.png'), pages: [7, 7] });
    assert.ok(a.sheets!.every((sh) => fs.existsSync(sh.file)));
    assert.match(fs.readFileSync(a.text!, 'utf8'), /--- page 1 ---[\s\S]*--- page 25 ---/);
    assert.equal(fs.existsSync(path.join(ws, 'learn', card.id, 'work', 'pages', 'c')), false);   // only this step's files are drawn
  }
  recordRead(card.id, [
    { path: 'sources/a.pdf', read: 'whole', gives: 'Lecture 9.', outline: outline(23) },     // 23 of 25 is 90%
    { path: 'sources/b.pdf', read: 'whole', gives: 'Lecture 10.', outline: outline(25) },
  ], NOW);
  step = stepNow(card.id);
  assert.deepEqual([kindsOf(step), (step as { left: number }).left], [['sources/c.pdf'], 1]);
  recordRead(card.id, [{ path: 'sources/c.pdf', read: 'whole', gives: 'Lecture 11.', outline: outline(20) }], NOW);
  // A PDF longer than a run's pages goes alone.
  step = stepNow(card.id);
  assert.deepEqual([kindsOf(step), (step as { left: number }).left], [['sources/long.pdf'], 0]);
  recordRead(card.id, [{ path: 'sources/long.pdf', read: 'whole', gives: 'The practice final.', outline: outline(61), questions: [{ where: 'page 3, P1', what: 'Derive the ELBO.' }, { where: 'page 4, P2', what: 'Reparameterise a Gaussian.' }] }], NOW);

  // Every file read: the map, from the outline the ledger makes.
  const map = begin(card.id, NOW).step as Extract<Step, { kind: 'map' }>;
  assert.deepEqual([map.kind, map.outline, map.questions], ['map', outlinePath(card.id), 3]);
  const written = fs.readFileSync(map.outline, 'utf8');
  assert.match(written, /## sources\/long\.pdf[\s\S]*- p61: Page 61: a slide\.[\s\S]*- q3 \(page 4, P2\): Reparameterise a Gaussian\./);
  saveDefinition(card.id, DEFINITION({ sources: [] }), NOW);

  // Then triage: which of them the material itself poses, a batch at a time with the page in front of the run.
  step = stepNow(card.id);
  assert.deepEqual([step.kind, (step as Extract<Step, { kind: 'triage' }>).questions.map((q) => q.id), (step as { left: number }).left], ['triage', ['q1', 'q2', 'q3'], 0]);
  assert.equal(check(card.id).step, 'triage');
  recordTriage(card.id, [{ id: 'q1', verdict: 'posed' }, { id: 'q2', verdict: 'posed' }, { id: 'q3', verdict: 'posed' }], NOW);

  // Then which of them the test is drawn from: none here (variations have their own test).
  step = stepNow(card.id);
  const models = step as Extract<Step, { kind: 'models' }>;
  assert.deepEqual([step.kind, models.files.map((f) => [f.path, f.testLike, f.questions.map((q) => q.id)])], ['models', [['sources/long.pdf', 'practice final', ['q2', 'q3']], ['sources/notes.md', null, ['q1']]]]);
  recordModels(card.id, { none: true, why: 'Weekly notes and lectures; the test is not drawn from known questions.', override: 'long.pdf is last year\'s practice final for another syllabus; the test is not drawn from it.' }, NOW);

  // The questions of his material become items, each carrying its id.
  step = stepNow(card.id);
  assert.equal(step.kind, 'source-items');
  const src1 = step as Extract<Step, { kind: 'source-items' }>;
  assert.deepEqual([src1.questions.map((q) => q.id), src1.left, src1.topics.map((t) => t.id)], [['q1', 'q2', 'q3'], 0, ['linear-algebra', 'backprop', 'cnn', 'attention']]);
  saveItems(card.id, [
    ITEM('kl-pull', ['backprop'], 'medium', { origin: 'source', carries: 'q1' }),
    ITEM('elbo', ['backprop'], 'hard', { origin: 'source', carries: 'q2' }),
    ITEM('reparam', ['attention'], 'medium', { origin: 'variation', carries: 'q3' }),
  ], NOW);

  // Then the thin topics, the heaviest first (backprop and attention weigh 3; backprop comes first in the map).
  const topic = stepNow(card.id) as Extract<Step, { kind: 'topic-items' }>;
  assert.deepEqual([topic.kind, topic.topic.id, topic.topic.have, topic.topic.need, topic.write, topic.has.map((h) => h.slug)], ['topic-items', 'backprop', 2, 3, 1, ['kl-pull', 'elbo']]);
  saveItems(card.id, [ITEM('softmax-grad', ['backprop'], 'hard')], NOW);
  assert.equal((stepNow(card.id) as Extract<Step, { kind: 'topic-items' }>).topic.id, 'attention');
  saveItems(card.id, [ITEM('attention-shapes', ['attention']), ITEM('scaled-dot', ['attention'])], NOW);
  assert.equal((stepNow(card.id) as Extract<Step, { kind: 'topic-items' }>).topic.id, 'linear-algebra');
  saveItems(card.id, ITEMS.filter((i) => ['linear-algebra', 'cnn'].includes(i.topics[0]!)), NOW);

  // An answer given away: fix.
  const leaky = ITEM('sigmoid-quarter', ['cnn'], 'easy', { post: { ...POST('x'), tldr: 'It comes to $\\tfrac14$.' } });
  saveItems(card.id, [leaky], NOW);
  // What stops ready comes first, item by item: the fix step hands the item and its problems.
  const fix = stepNow(card.id) as Extract<Step, { kind: 'fix' }>;
  assert.deepEqual([fix.kind, fix.unit, fix.items, fix.left], ['fix', 'items', ['sigmoid-quarter'], 0]);
  assert.deepEqual(fix.spoilers, [{ slug: 'sigmoid-quarter', where: 'tldr', found: '1/4' }]);
  assert.match(fix.problems.join('\n'), /Item "sigmoid-quarter" gives its answer away/);
  saveItems(card.id, [{ ...leaky, post: POST('x') }], NOW);
  // Then every item is solved again blind, eight a run.
  const solve = stepNow(card.id) as Extract<Step, { kind: 'solve' }>;
  assert.deepEqual([solve.kind, solve.items.length, solve.left], ['solve', SOLVE_BATCH, cardOrRefuse(card.id).items.length - SOLVE_BATCH]);
  solveAll(card.id);
  // Its words fixed and solved: nothing is left.
  assert.equal(stepNow(card.id).kind, 'finish');
  markReady(card.id, NOW);
  assert.deepEqual(stepNow(card.id), { kind: 'ready' });
});

test('no material: gather writes sources/no-material.md, read like any text file; no questions means map, then topics', () => {
  const card = createCard('Probability puzzles', NOW);
  const b = begin(card.id, NOW);
  assert.equal(b.step.kind, 'gather');
  fs.writeFileSync(path.join(b.paths.sources, 'no-material.md'), 'He named no files and there is no public syllabus; the card is built from the request alone.\n');
  assert.deepEqual(kindsOf(stepNow(card.id)), ['sources/no-material.md']);
  recordRead(card.id, [{ path: 'sources/no-material.md', read: 'whole', gives: 'Nothing to read: built from the request.' }], NOW);
  const map = stepNow(card.id, true) as Extract<Step, { kind: 'map' }>;
  assert.deepEqual([map.kind, map.questions], ['map', 0]);
  saveDefinition(card.id, DEFINITION({ sources: [] }), NOW);
  // With no questions there are no source items to write: straight to the topics.
  assert.equal(stepNow(card.id).kind, 'topic-items');
  // Items with label-only sources, or none, are fine everywhere.
  const items = ITEMS.map((i) => (i.slug === 'sigmoid-grad' ? { ...i, origin: 'new', carries: undefined, sources: [{ label: 'His request' }] } : i));
  saveItems(card.id, items, NOW);
  solveAll(card.id);
  const report = check(card.id);
  assert.deepEqual([report.missingSources, report.sourceItems, report.questionsInMaterial, report.canBeReady, report.step], [[], 0, 0, true, 'finish']);
  assert.equal(markReady(card.id, NOW).status, 'ready');
});

test('read refuses what was not looked at; a skip is only a copy; question ids stay put', () => {
  const card = createCard('Deep learning final', NOW);
  const b = begin(card.id, NOW);
  const src = b.paths.sources;
  fs.writeFileSync(path.join(src, 'notes.md'), 'Week 1\n');
  fs.writeFileSync(path.join(src, 'notes-copy.md'), 'Week 1\n');
  fs.writeFileSync(path.join(src, 'data.bin'), 'xyz');
  // The text batch: all three (notes.md, notes-copy.md, data.bin) together.
  assert.deepEqual(kindsOf(stepNow(card.id)), ['sources/data.bin', 'sources/notes-copy.md', 'sources/notes.md']);
  let message = '';
  try {
    recordRead(card.id, [
      { path: 'sources/notes.md', read: 'part', gives: 'x' },
      { path: 'sources/notes-copy.md', read: 'skipped', gives: 'A copy.' },
      { path: 'sources/data.bin', read: 'skipped', gives: 'A copy.', copyOf: 'sources/data.bin' },
      { path: 'sources/missing.md', read: 'whole', gives: 'x' },
    ], NOW);
  } catch (e) { message = (e as Error).message; }
  assert.match(message, /^The reading entries were refused\. Nothing was saved\./);
  assert.match(message, /Entry "sources\/notes\.md", read: One of whole or skipped \("part" is gone/);
  assert.match(message, /Entry "sources\/notes-copy\.md": a text file is read whole\. Skip one only as a copy of another file under sources\/ \(give "copyOf"\)\./);
  assert.match(message, /Entry "sources\/data\.bin", copyOf: a file is not a copy of itself\./);
  assert.match(message, /Entry "sources\/missing\.md": there is no file "sources\/missing\.md" under sources\//);
  assert.deepEqual(readCard(card.id)!.status, 'building');
  assert.throws(() => recordRead(card.id, [{ path: 'sources/notes-copy.md', read: 'skipped', gives: 'A copy.', copyOf: 'sources/notes.md' }], NOW), refusedWith(/copyOf: "sources\/notes\.md" has no "whole" entry/));
  assert.throws(() => recordRead(card.id, [{ path: 'sources/notes.md', read: 'whole', gives: 'x', copyOf: 'sources/notes-copy.md' }], NOW), refusedWith(/copyOf: only a skipped file names what it is a copy of/));
  assert.throws(() => recordRead(card.id, [READ_ALL[0], READ_ALL[0]], NOW), refusedWith(/the path is given twice/));
  // A copy skipped beside the file it copies, in one call; an "other" file may be skipped as it is.
  const ok = recordRead(card.id, [
    { path: 'sources/notes.md', read: 'whole', gives: 'Week 1.' },
    { path: 'sources/notes-copy.md', read: 'skipped', gives: 'A copy.', copyOf: 'sources/notes.md' },
    { path: 'sources/data.bin', read: 'skipped', gives: 'Binary data, nothing to read.' },
  ], NOW);
  assert.deepEqual([ok.added, ok.unread], [3, []]);
  assert.throws(() => recordRead(card.id, [{ path: 'sources/notes-copy.md', read: 'skipped', gives: 'x', copyOf: 'sources/notes.md', questions: [{ where: 'a', what: 'b' }] }], NOW), refusedWith(/a skipped file lists no questions/));

  // PDFs and images: a line for 90% of the pages, none past the end; an image needs its line.
  fs.writeFileSync(path.join(src, 'board.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
  assert.throws(() => recordRead(card.id, [{ path: 'sources/board.jpg', read: 'whole', gives: 'A board.' }], NOW), refusedWith(/Entry "sources\/board\.jpg", outline: give one line \(\{page: 1, says\}\) for what the image holds\./));
  recordRead(card.id, [{ path: 'sources/board.jpg', read: 'whole', gives: 'A board.', outline: [{ page: 1, says: 'The chain rule drawn.' }] }], NOW);
  fs.writeFileSync(path.join(src, 'lecture.pdf'), tinyPdf(10));
  if (pdfToolsAvailable()) {
    assert.throws(() => recordRead(card.id, [{ path: 'sources/lecture.pdf', read: 'whole', gives: 'Lecture.', outline: outline(8) }], NOW), refusedWith(/outline: lines for 8 of its 10 pages; give one line for at least 9 \(90%\)/));
    assert.throws(() => recordRead(card.id, [{ path: 'sources/lecture.pdf', read: 'whole', gives: 'Lecture.', outline: [...outline(9), { page: 11, says: 'Past the end.' }] }], NOW), refusedWith(/outline: page 11 is past the end; the PDF has 10 pages\./));
    assert.throws(() => recordRead(card.id, [{ path: 'sources/lecture.pdf', read: 'whole', gives: 'Lecture.', outline: [{ page: 1, says: 'ok' }] }], NOW), refusedWith(/says: Say what the page holds, in 3 to 160 characters\./));
  }
  const first = recordRead(card.id, [{ path: 'sources/lecture.pdf', read: 'whole', gives: 'Lecture.', outline: outline(10), questions: [{ where: 'p2, Q1', what: 'Shapes.' }, { where: 'p3, Q2', what: 'Gradient.' }] }], NOW);
  assert.deepEqual(first.questions.map((q) => q.id), ['q1', 'q2']);
  waive(card.id, 'q1', 'He said the shapes question is not on the exam.', NOW);
  // Recorded again: Q2 keeps q2, Q3 is new (q3), Q1 is gone and its waiver with it. Ids are never reused.
  const again = recordRead(card.id, [{ path: 'sources/lecture.pdf', read: 'whole', gives: 'Lecture.', outline: outline(10), questions: [{ where: 'p3, Q2', what: 'Gradient, again.' }, { where: 'p4, Q3', what: 'Softmax.' }] }], NOW);
  assert.deepEqual([again.added, again.replaced, again.questions.map((q) => [q.id, q.where])], [0, ['sources/lecture.pdf'], [['q2', 'p3, Q2'], ['q3', 'p4, Q3']]]);
  assert.deepEqual(check(card.id).waived, []);
  recordRead(card.id, [{ path: 'sources/lecture.pdf', read: 'whole', gives: 'Lecture.', outline: outline(10), questions: [{ where: 'p9, Q9', what: 'New.' }] }], NOW);
  assert.deepEqual(check(card.id).uncarried.map((q) => q.id), ['q4']);
  // Recording is open while building (or growing a ready card) only.
  assert.throws(() => recordRead(createCard('Other card', NOW).id, READ_ALL, NOW), refusedWith(/is requested: run `learn begin/));
});

test('carries: a source item carries one question id, a variation may, one item per id; ready needs every question carried or waived', () => {
  const { id, sources } = begun();
  fs.writeFileSync(path.join(sources, 'workshop.txt'), 'Q1. Compute the gradient.\nQ2. Shapes.\nQ3. Pooling.\n');
  recordRead(id, [{ path: 'sources/workshop.txt', read: 'whole', gives: 'Three workshop questions.', questions: [{ where: 'Q1', what: 'Gradient.' }, { where: 'Q2', what: 'Shapes.' }, { where: 'Q3', what: 'Pooling.' }] }], NOW);
  saveItems(id, ITEMS, NOW);                                                // sigmoid-grad carries q1
  let message = '';
  try {
    saveItems(id, [
      ITEM('no-carries', ['backprop'], 'easy', { origin: 'source' }),
      ITEM('new-carries', ['backprop'], 'easy', { carries: 'q2' }),
      ITEM('unknown-q', ['backprop'], 'easy', { origin: 'source', carries: 'q99' }),
      ITEM('taken-q', ['backprop'], 'easy', { origin: 'variation', carries: 'q1' }),
    ], NOW);
  } catch (e) { message = (e as Error).message; }
  assert.match(message, /Item "no-carries": an item of origin "source" carries the id of the question it takes/);
  assert.match(message, /Item "new-carries", carries: a "new" item carries no question of his material/);
  assert.match(message, /Item "unknown-q", carries: there is no question q99 in the reading ledger\./);
  assert.match(message, /Item "taken-q", carries: q1 is carried by item "sigmoid-grad" already; one item carries a question/);
  assert.throws(() => saveItems(id, [ITEM('bad-id', ['backprop'], 'easy', { origin: 'source', carries: 'Q2' })], NOW), refusedWith(/Item "bad-id", carries: A question id from the reading ledger, like "q7"\./));
  assert.throws(() => saveItems(id, [ITEM('twin-a', ['cnn'], 'easy', { origin: 'source', carries: 'q2' }), ITEM('twin-b', ['cnn'], 'easy', { origin: 'source', carries: 'q2' })], NOW), refusedWith(/Item "twin-b", carries: q2 is carried by item "twin-a" already/));
  // The item that carries a question may be replaced under its slug.
  saveItems(id, [{ ...ITEMS[3]!, title: 'Sigmoid gradient, reworded' }], NOW);

  assert.throws(() => markReady(id, NOW), refusedWith(/3 questions of his material are on no item: q2, q3, q4\. Write an item that carries each/));
  assert.deepEqual(check(id).uncarried, [
    { id: 'q2', path: 'sources/workshop.txt', where: 'Q1', what: 'Gradient.' },
    { id: 'q3', path: 'sources/workshop.txt', where: 'Q2', what: 'Shapes.' },
    { id: 'q4', path: 'sources/workshop.txt', where: 'Q3', what: 'Pooling.' },
  ]);
  // q2 split into three items: one carries it, the other two are variations that carry nothing.
  saveItems(id, [
    ITEM('grad-part-a', ['backprop'], 'easy', { origin: 'source', carries: 'q2' }),
    ITEM('grad-part-b', ['backprop'], 'medium', { origin: 'variation' }),
    ITEM('grad-part-c', ['backprop'], 'hard', { origin: 'variation' }),
  ], NOW);
  // q3: a variation (the question there was incomplete) carrying it is enough on its own.
  saveItems(id, [ITEM('shapes-completed', ['linear-algebra'], 'medium', { origin: 'variation', carries: 'q3' })], NOW);
  assert.deepEqual(check(id).uncarried.map((q) => q.id), ['q4']);
  saveItems(id, [ITEM('pooling', ['cnn'], 'easy', { origin: 'source', carries: 'q4', sources: [] })], NOW);
  solveAll(id);
  const report = check(id);
  assert.deepEqual([report.uncarried, report.canBeReady, report.sourceItems], [[], true, 3]);
  assert.equal(markReady(id, NOW).status, 'ready');
});

test('waive: a listed question set aside with why; check lists it; carrying it later takes the waiver back', () => {
  const { id, sources } = begun();
  fs.writeFileSync(path.join(sources, 'old-quiz.txt'), 'Q1. A duplicate of B1.\n');
  recordRead(id, [{ path: 'sources/old-quiz.txt', read: 'whole', gives: 'A quiz.', questions: [{ where: 'Q1', what: 'Sigmoid gradient again.' }] }], NOW);
  saveItems(id, ITEMS, NOW);
  assert.throws(() => markReady(id, NOW), refusedWith(/1 question of his material is on no item: q2/));
  assert.throws(() => waive(id, 'q9', 'x', NOW), refusedWith(/There is no question q9 in the reading ledger\./));
  assert.throws(() => waive(id, 'q2', 'x'.repeat(201), NOW), refusedWith(/Say why in 1 to 200 characters/));
  assert.throws(() => waive(id, 'q1', 'A duplicate.', NOW), refusedWith(/Item "sigmoid-grad" carries q1, so it is not waived/));
  const out = learnCommand('waive', ['--id', id, '--q', 'q2', '--why', 'The same question as q1 (B1).'], NOW) as ReturnType<typeof waive>;
  assert.deepEqual(out.waived, [{ id: 'q2', path: 'sources/old-quiz.txt', where: 'Q1', what: 'Sigmoid gradient again.', why: 'The same question as q1 (B1).' }]);
  solveAll(id);
  const report = check(id);
  assert.deepEqual([report.uncarried, report.waived.map((w) => w.id), report.canBeReady], [[], ['q2'], true]);
  assert.throws(() => learnCommand('waive', ['--id', id, '--q', 'q2'], NOW), refusedWith(/^Usage: learn waive --id <id> --q <q7> --why/));
  // An item that carries it after all: the waiver goes.
  saveItems(id, [ITEM('quiz-again', ['backprop'], 'easy', { origin: 'source', carries: 'q2' })], NOW);
  assert.deepEqual(check(id).waived, []);
  solveAll(id);
  assert.equal(markReady(id, NOW).status, 'ready');
});

test('need = max(3, importance): a heavy topic needs as many items as its importance', () => {
  assert.deepEqual([needOf(1), needOf(3), needOf(5), needOf(10)], [3, 3, 5, 10]);
  const heavy = DEFINITION();
  (heavy.topics as { importance: number }[])[1]!.importance = 5;           // backprop: 3 items as main topic
  const { id } = begun({ topics: heavy.topics });
  saveItems(id, ITEMS, NOW);
  assert.deepEqual(check(id).thin, [{ id: 'backprop', have: 3, need: 5 }]);
  assert.throws(() => markReady(id, NOW), refusedWith(/Topic "backprop" is the main topic of 3 items; its importance calls for 5 \(max\(3, importance\)\)\. Write 2 more\./));
  // An item that only touches the topic does not count: it is the main topic that counts.
  saveItems(id, [ITEM('backprop-touch', ['cnn', 'backprop'])], NOW);
  assert.deepEqual(check(id).thin, [{ id: 'backprop', have: 3, need: 5 }]);
  saveItems(id, [ITEM('chain-rule', ['backprop']), ITEM('vector-jacobian', ['backprop'], 'medium')], NOW);
  assert.deepEqual(check(id).thin, []);
  solveAll(id);
  assert.equal(markReady(id, NOW).status, 'ready');
});

test('spoilers: the answer\'s own numbers may not show on the way in', () => {
  assert.deepEqual([...numberTokens('ridge point B=500, 1,500 FLOPs, 0.50 and $\\tfrac14$ or $\\frac{3}{4}$; Part C3, x10, 12/15/2026, 7')], ['1/4', '3/4', '500', '1500', '0.5']);
  const leaky = ITEM('ridge-point', ['backprop'], 'medium', {
    title: 'Ridge point of a GPU',
    question: [text('A GPU does 1500 GFLOP/s and moves 3 GB/s. Find the ridge point $B$.')],
    post: {
      title: 'Where compute meets memory', tldr: 'The ridge point is B=500.',
      sections: [
        { name: 'If you get stuck', gist: 'Divide: the share is $\\frac{3}{4}$ of the first one.', story: [text('Peak 1500 over bandwidth 3.')], detail: [text('So B = 500 and 3/4 of it.')] },
        { name: 'How it is marked', gist: 'Two marks.', story: [{ kind: 'table', head: ['step', 'marks'], rows: [['500 FLOP/byte', '2']] }], detail: [] },
      ],
    },
    answer: [text('$B = 1500 / 3 = 500$ FLOP/byte; the share is $3/4$.')],
  });
  const { id } = begun();
  const saved = saveItems(id, [...ITEMS, leaky], NOW);
  assert.deepEqual(saved.warnings, [
    { slug: 'ridge-point', where: 'tldr', found: '500' },
    { slug: 'ridge-point', where: 'gist: If you get stuck', found: '3/4' },
    { slug: 'ridge-point', where: 'story: How it is marked', found: '500' },
  ]);   // 1500 and 3 are in the question; detail is not linted; 500 never matches inside 1500
  assert.deepEqual(spoilersOf(cardOrRefuse(id).items.find((i) => i.slug === 'sigmoid-grad')!), []);
  assert.equal(check(id).spoilers.length, 3);
  assert.throws(() => markReady(id, NOW), refusedWith(/Item "ridge-point" gives its answer away: 500 is in its tldr\. Move it to the answer or a detail block\./));
  const fixed = { ...leaky, post: { ...leaky.post, tldr: 'Compute over memory.', sections: [{ ...leaky.post.sections[0]!, gist: 'Divide one by the other.' }, { ...leaky.post.sections[1]!, story: [] }] } };
  assert.deepEqual(saveItems(id, [fixed], NOW).warnings, []);
  solveAll(id);
  assert.equal(markReady(id, NOW).status, 'ready');
});

test('handoff: lets go of the run, launches the next one 10 seconds later named by a run id, at most 200 runs; refused when ready, failed or builds are off', async () => {
  const card = createCard('Deep learning final', NOW);                     // gather: a serial step
  const id = card.id;
  const first = begin(id, NOW);
  assert.match(first.run, /^r-[a-z0-9]+-[0-9a-f]{6}$/);
  assert.deepEqual([first.claim, first.parallel], [{ step: 'gather', unit: [], until: new Date(NOW.getTime() + LEASE_MS).toISOString() }, { active: 1, scheduled: 0, max: PARALLEL }]);
  await assert.rejects(handoffCard(id, 'Read 3 of 9 files.', NOW), refusedWith(/A fresh run cannot be launched from here/));
  assert.equal(cardOrRefuse(id).handoffs, undefined);
  assert.deepEqual([HANDOFFS_MAX, HANDOFF_DELAY_MS, PARALLEL, LEASE_MS], [200, 10_000, 3, 35 * 60_000]);

  const all: string[][] = [];
  setLaunchRunner(async (args) => { all.push(args); return args[1] === 'list' ? '{"jobs":[]}' : ''; });
  const launches = () => all.filter((c) => c.includes('--message'));
  delete process.env.LEARN_BUILD_DISABLED;
  try {
    await assert.rejects(handoffCard(id, '  ', NOW), refusedWith(/Say where the build stands/));
    assert.throws(() => learnCommand('handoff', ['--id', id, '--run', 'nope', '--note', 'x'], NOW), refusedWith(/"nope" is not a run id/));
    let run = first.run;
    for (let i = 1; i <= HANDOFFS_MAX; i++) {
      const done = await (learnCommand('handoff', ['--id', id, '--run', run, '--note', `Step ${i} done; the next is next.`], NOW) as Promise<{ handoffs: number; handoffsLeft: number; launched: number; runs: string[] }>);
      assert.deepEqual([done.handoffs, done.handoffsLeft, done.launched], [i, HANDOFFS_MAX - i, 1]);
      if (i === 1) {
        // A second handoff before that run begins launches nothing: the run is counted as scheduled.
        const again = await handoffCard(id, 'A stray run with nothing to do.', NOW);
        assert.deepEqual([again.launched, again.handoffs, again.parallel], [0, 1, { active: 0, scheduled: 1, max: PARALLEL }]);
        assert.match(cardOrRefuse(id).progress.at(-1)!.note, /^Handed on \(1 of 200, 0 runs launched\): A stray run/);
      }
      run = done.runs[0]!;
      // The run begins (as its message says): no longer scheduled, it holds the serial step.
      const b = await (learnCommand('begin', ['--id', id, '--run', run], NOW) as Promise<{ run: string; parallel: { active: number; scheduled: number } }>);
      assert.deepEqual([b.run, b.parallel.active, b.parallel.scheduled], [run, 1, 0]);
    }
    const calls = launches();
    assert.equal(calls.length, 200);
    assert.equal(calls[0]![calls[0]!.indexOf('--at') + 1], new Date(NOW.getTime() + 10_000).toISOString());
    assert.equal(calls[0]![calls[0]!.indexOf('--timeout-seconds') + 1], '1800');
    assert.match(calls[0]![calls[0]!.indexOf('--message') + 1]!, /build learning card deep-learning-final: run `npm run -s learn -- begin --id deep-learning-final --run r-[a-z0-9-]+` in /);
    await assert.rejects(handoffCard(id, 'More.', NOW, run), refusedWith(/already launched 200 runs, the most it may/));
    const b = begin(id, at(5));
    assert.deepEqual([b.handoffs, b.handoffsLeft], [200, 0]);
    assert.match(b.lastHandoff!.note, /^Handed on \(200 of 200\): Step 200 done; the next is next\.$/);

    // He continues it from the page: the count starts again, and nothing holds a claim.
    failBuild(id, 'Ran out of handoffs.', at(5));
    await assert.rejects(handoffCard(id, 'x', at(5)), refusedWith(/has failed \(Ran out of handoffs\.\); a failed build is not handed on/));
    await continueCard(id, at(5));
    assert.equal(launches().length, 201);
    assert.equal(cardOrRefuse(id).handoffs, 0);
    assert.equal(begin(id, at(5)).handoffsLeft, 200);

    const ready = builtCard();
    await assert.rejects(handoffCard(ready.id, 'x', NOW), refusedWith(/is ready; there is no build to hand on/));
  } finally {
    setLaunchRunner(null);
  }
});

test('the watchdog: a quiet build gets a fresh run, three in a row with no progress fail it; added and removed with the builds', async () => {
  // Late in December, so that the files' real times (today) are never "newer" than the test's clock.
  const T = (hour: number, minute: number) => at(20, hour, minute);
  const calls: string[][] = [];
  let jobs: { id: string; name: string; enabled: boolean; state?: { runningAtMs?: number } }[] = [];
  setLaunchRunner(async (args) => {
    calls.push(args);
    if (args[0] === 'cron' && args[1] === 'list') return JSON.stringify({ jobs });
    return '{}';
  });
  delete process.env.LEARN_BUILD_DISABLED;
  const launches = () => calls.filter((c) => c[1] === 'add' && c.includes('--message')).length;
  try {
    const card = createCard('Statistics midterm', T(8, 0));
    // The CLI's begin adds the watchdog: a command job every 5 minutes running `learn tend`, no model.
    const b = await (learnCommand('begin', ['--id', card.id], T(9, 0)) as Promise<{ watchdog: string }>);
    assert.equal(b.watchdog, 'added');
    const add = calls.find((c) => c.includes('--command-argv'))!;
    assert.equal(add[add.indexOf('--name') + 1], WATCHDOG_NAME);
    assert.equal(add[add.indexOf('--every') + 1], '5m');
    assert.equal(add[add.indexOf('--command-cwd') + 1], process.cwd());
    const argv = JSON.parse(add[add.indexOf('--command-argv') + 1]!) as string[];
    assert.deepEqual([argv[0], argv.at(-2), argv.at(-1)], [process.execPath, path.join(process.cwd(), 'scripts', 'learn.ts'), 'tend']);
    assert.ok(!add.includes('--message') && add.includes('--no-deliver'));
    jobs = [{ id: 'job-w', name: WATCHDOG_NAME, enabled: true }];
    assert.equal(await ensureWatchdog(), 'exists');
    assert.equal(await removeWatchdog(), 'kept');                          // a card is being built

    // Heard from at 9:00: quiet, nothing to do until 9:20.
    assert.deepEqual((await tend(T(9, 15))).relaunched, []);
    // Its own run still scheduled or running: only waiting.
    jobs.push({ id: 'job-run', name: `Agentic Journal Learning Card ${card.id}`, enabled: true, state: { runningAtMs: 1 } });
    assert.deepEqual((await tend(T(9, 25))).waiting.map((w) => [w.id, w.why]), [[card.id, 'its run is still scheduled or running']]);
    jobs.pop();
    // Dead: a fresh run, counted.
    let out = await tend(T(9, 25));
    assert.deepEqual(out.relaunched, [{ id: card.id, count: 1, step: 'gather', runs: 1 }]);
    assert.equal(launches(), 1);
    assert.match(cardOrRefuse(card.id).progress.at(-1)!.note, /^The watchdog started a fresh run \(1 of 3\): nothing was heard for 25 minutes at step gather\.$/);
    assert.deepEqual((await tend(T(9, 40))).relaunched, []);                // 15 minutes since the relaunch
    // The fresh run begins (a begin is not progress) and dies again.
    begin(card.id, T(9, 26));
    assert.deepEqual((await tend(T(9, 46))).relaunched, [{ id: card.id, count: 2, step: 'gather', runs: 1 }]);
    // A note from the build is progress: the count starts again.
    note(card.id, 'Copying his slides in.', T(9, 50));
    assert.deepEqual((await tend(T(10, 11))).relaunched, [{ id: card.id, count: 1, step: 'gather', runs: 1 }]);
    assert.deepEqual((await tend(T(10, 32))).relaunched, [{ id: card.id, count: 2, step: 'gather', runs: 1 }]);
    assert.deepEqual((await tend(T(10, 53))).relaunched, [{ id: card.id, count: 3, step: 'gather', runs: 1 }]);
    // A fourth time with nothing in between: the card fails, saying where it stopped, and the watchdog goes.
    out = await tend(T(11, 14));
    assert.deepEqual([out.relaunched, out.failed, out.watchdog], [[], [{ id: card.id, step: 'gather' }], 'removed']);
    assert.deepEqual(calls.at(-1), ['cron', 'rm', 'job-w', '--json']);
    const failed = cardOrRefuse(card.id);
    assert.deepEqual([failed.status, failed.error], ['failed', 'The build stopped three times in a row at step gather.']);
    assert.equal(launches(), 5);

    // A handoff ends a run well: the count starts again. Saved work is progress too.
    await continueCard(card.id, T(12, 0));
    begin(card.id, T(12, 1));
    await tend(T(12, 30));
    await tend(T(12, 51));
    assert.equal(cardOrRefuse(card.id).tend!.count, 2);
    await handoffCard(card.id, 'Gathered nothing yet.', T(12, 55));
    assert.equal(cardOrRefuse(card.id).tend, undefined);

    // Ready: nothing left to build, the watchdog is removed (and `tend` with nothing to do removes it too).
    jobs = [{ id: 'job-w', name: WATCHDOG_NAME, enabled: true }];
    failBuild(card.id, 'Given up for the test.', T(13, 0));
    assert.equal(await removeWatchdog(), 'removed');
    jobs = [];
    assert.deepEqual(await tend(T(13, 5)), { checked: 0, relaunched: [], failed: [], waiting: [], watchdog: 'none' });
    // A build paused by hand (its run and the watchdog removed) resumes with begin: the watchdog is added again.
    const resumed = await (learnCommand('begin', ['--id', card.id], T(13, 10)) as Promise<{ status: string; watchdog: string }>);
    assert.deepEqual([resumed.status, resumed.watchdog], ['building', 'added']);
    assert.equal(calls.at(-1)![calls.at(-1)!.indexOf('--name') + 1], WATCHDOG_NAME);
    // Builds off: tend does nothing at all.
    process.env.LEARN_BUILD_DISABLED = '1';
    const other = createCard('Another one', T(13, 0));
    begin(other.id, T(13, 0));
    const before = calls.length;
    assert.deepEqual(await tend(T(15, 0)), { checked: 0, relaunched: [], failed: [], waiting: [], watchdog: null });
    assert.equal(calls.length, before);
  } finally {
    setLaunchRunner(null);
  }
});

// ---- Triage: which listed questions the material itself poses

/** A small real PDF with a line of text on each page (Helvetica), with a correct cross-reference table. */
function textPdf(lines: string[]): Buffer {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${lines.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] /Count ${lines.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  lines.forEach((line, i) => {
    const content = `BT /F1 12 Tf 10 50 Td (${line.replace(/[()\\]/g, '\\$&')}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 100] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/**
 * A card whose map is saved over 63 listed questions: a.md (26: q2-q27), board.jpg (1: q28), lecture.pdf (3:
 * q29-q31) and late.md (33: q32-q64, read after the map); q1 is the fixture PDF's, carried by "sigmoid-grad".
 */
function mapped() {
  const { id, sources } = begun();
  saveItems(id, [ITEMS[3]!], NOW);                                          // sigmoid-grad carries q1
  const qs = (n: number, label = 'Q') => Array.from({ length: n }, (_, i) => ({ where: `${label}${i + 1}`, what: `Question ${label}${i + 1}.` }));
  fs.writeFileSync(path.join(sources, 'a.md'), Array.from({ length: 26 }, (_, i) => `Q${i + 1}. Compute thing ${i + 1}.\nSome notes.\n`).join(''));
  fs.writeFileSync(path.join(sources, 'board.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
  fs.writeFileSync(path.join(sources, 'lecture.pdf'), textPdf(['Attention, the idea', 'Try: the softmax of scores 13, 9, 9', 'Worked: two tokens attend']));
  recordRead(id, [{ path: 'sources/a.md', read: 'whole', gives: 'Exercises.', questions: qs(26) }], NOW);
  recordRead(id, [{ path: 'sources/board.jpg', read: 'whole', gives: 'A board.', outline: [{ page: 1, says: 'A question on the board.' }], questions: [{ where: 'the board', what: 'Shapes of Q and K.' }] }], NOW);
  recordRead(id, [{
    path: 'sources/lecture.pdf', read: 'whole', gives: 'Lecture 7.', outline: outline(3),
    questions: [{ where: 'Page 2, Try', what: 'Softmax of [13, 9, 9].' }, { where: 'Pages 3-4, worked example', what: 'Two-token self-attention.' }, { where: 'the attention slides', what: 'Explain attention.' }],
  }], NOW);
  fs.writeFileSync(path.join(sources, 'late.md'), Array.from({ length: 33 }, (_, i) => `L${i + 1}. Later thing ${i + 1}.\n`).join(''));
  recordRead(id, [{ path: 'sources/late.md', read: 'whole', gives: 'More exercises.', questions: qs(33, 'L') }], NOW);
  return { id, sources };
}
type Triage = Extract<Step, { kind: 'triage' }>;

test('triage comes after the map: 30 questions a run, a file\'s together, a PDF question with its page, text and PNG', () => {
  const { id, sources } = mapped();
  const b = begin(id, NOW);
  assert.equal(b.step.kind, 'triage');
  const step = b.step as Triage;
  // a.md's 26, the board's 1 and the lecture's 3 make 30; late.md's 33 wait. q1 is carried, so it is judged.
  assert.equal(TRIAGE_BATCH, 30);
  assert.deepEqual([step.questions.length, step.questions[0]!.id, step.questions.at(-1)!.id, step.left], [30, 'q2', 'q31', 33]);
  assert.match(step.say, /^Judge these 30 questions with the page in front of you: "posed" only when the material itself asks it[\s\S]*save the verdicts with `triage`, then `handoff`\. 33 questions wait for later runs\. This is run (r-[a-z0-9-]+): other runs may work on this card at the same time, so keep your files in \S+\/work\/runs\/\1\/ and end with `handoff --id deep-learning-final --run \1 --note "\.\.\."`\.$/);
  assert.equal(b.paths.run, path.join(b.paths.work, 'runs', b.run) + path.sep);
  // A text question: the lines around it.
  const text = step.questions.find((q) => q.id === 'q6')!;
  assert.deepEqual([text.page, text.sheet], [undefined, undefined]);
  assert.match(text.text!, /^Q1\. Compute thing 1\.[\s\S]*Q5\. Compute thing 5\.[\s\S]*Q20\. Compute thing 20\./);
  // An image question: the image itself.
  assert.deepEqual(step.questions.find((q) => q.id === 'q28'), { id: 'q28', path: 'sources/board.jpg', where: 'the board', what: 'Shapes of Q and K.', sheet: path.join(sources, 'board.jpg') });
  // A PDF question with no page named: nothing more.
  assert.deepEqual(step.questions.find((q) => q.id === 'q31'), { id: 'q31', path: 'sources/lecture.pdf', where: 'the attention slides', what: 'Explain attention.' });
  if (pdfToolsAvailable()) {
    const png = path.join(ws, 'learn', id, 'work', 'pages', 'lecture', '2.png');
    const posed = step.questions.find((q) => q.id === 'q29')!;
    assert.deepEqual([posed.page, posed.sheet], [2, png]);
    assert.match(posed.text!, /^Try: the softmax of scores 13, 9, 9$/);
    assert.ok(fs.existsSync(png));
    const range = step.questions.find((q) => q.id === 'q30')!;
    assert.deepEqual([range.page, range.text, range.sheet], [3, 'Worked: two tokens attend', path.join(ws, 'learn', id, 'work', 'pages', 'lecture', '3.png')]);
    // A page PNG gone: the PDF is drawn again.
    fs.rmSync(png);
    assert.equal((stepNow(id, true) as Triage).questions.find((q) => q.id === 'q29')!.sheet, png);
    assert.ok(fs.existsSync(png));
  }
  // Without drawing (check, tend) the questions come bare.
  assert.deepEqual(Object.keys((stepNow(id) as Triage).questions[0]!), ['id', 'path', 'where', 'what']);
  // The first page a `where` names.
  assert.deepEqual(['Page 12', 'Pages 31-34', 'p. 7', 'page 7, P02', 'p2, Q1', 'pp. 3-4', 'P02', 'Part A, Question P1', 'Cell 18'].map(firstPage), [12, 31, 7, 7, 2, 3, null, null, null]);
});

test('triage verdicts: refusals all or nothing; posed confirms, the rest waive with the verdict as prefix; source items only from confirmed', () => {
  const { id } = mapped();
  saveItems(id, [ITEM('softmax-scores', ['attention'], 'easy', { origin: 'source', carries: 'q29' })], NOW);   // carried before triage
  let message = '';
  try {
    recordTriage(id, [
      { id: 'q2', verdict: 'posed' },
      { id: 'q3', verdict: 'maybe' },
      { id: 'q4', verdict: 'content' },
      { id: 'q5', verdict: 'content', why: 'x' },
      { id: 'q6', verdict: 'duplicate', why: 'The same as another one.' },
      { id: 'q7', verdict: 'duplicate', why: 'The same as itself.', of: 'q7' },
      { id: 'q8', verdict: 'duplicate', why: 'The same as Q8 there.', of: 'q9' },
      { id: 'q9', verdict: 'not-askable', why: 'A PyTorch API call.' },
      { id: 'q10', verdict: 'posed', of: 'q2' },
      { id: 'q29', verdict: 'content', why: 'The slide only shows it.' },
      { id: 'q40', verdict: 'posed' },
      { id: 'q999', verdict: 'posed' },
      { id: 'q2', verdict: 'content', why: 'Twice.' },
      { id: 'Q11', verdict: 'posed' },
    ], NOW);
  } catch (e) { message = (e as Error).message; }
  assert.match(message, /^The verdicts were refused\. Nothing was saved\. Fix these:/);
  assert.match(message, /Verdict "q3", verdict: One of posed, content, not-askable or duplicate\./);
  assert.match(message, /Verdict "q4", why: a "content" verdict says why, in 3 to 200 characters\./);
  assert.match(message, /Verdict "q5", why: Say why in 3 to 200 characters\./);
  assert.match(message, /Verdict "q6", of: name the question it duplicates/);
  assert.match(message, /Verdict "q7", of: a question is not a duplicate of itself\./);
  assert.match(message, /Verdict "q8", of: q9 is waived \(before, or by this file\); a duplicate names the question that is kept\./);
  assert.match(message, /Verdict "q10", of: only a "duplicate" verdict names the question it duplicates\./);
  assert.match(message, /Verdict "q29": item "softmax-scores" carries q29, so it is not waived\./);
  assert.match(message, /Verdict "q40": q40 is not in the current triage step, so it is not judged now\./);
  assert.match(message, /Verdict "q999": there is no question q999 in the reading ledger\./);
  assert.match(message, /Verdict "q2": the id is given twice in this file\./);
  assert.match(message, /Verdict "Q11", id: A question id from the reading ledger, like "q7"\./);
  assert.doesNotMatch(message, /Verdict "q9"/);
  assert.deepEqual([check(id).untriaged, check(id).confirmed], [62, 0]);
  assert.throws(() => recordTriage(id, [], NOW), refusedWith(/a JSON array of verdicts/));

  // Part of the batch, through the CLI: posed confirms; content, not-askable and duplicate waive, prefixed.
  const file = path.join(dir, 'verdicts.json');
  fs.writeFileSync(file, JSON.stringify([
    { id: 'q2', verdict: 'posed' }, { id: 'q3', verdict: 'posed', why: 'Exercise Q2 in a.md.' },
    { id: 'q4', verdict: 'content', why: 'The notes explain it; nothing asks it.' },
    { id: 'q5', verdict: 'not-askable', why: 'A PyTorch API call; the exam is on paper.' },
    { id: 'q6', verdict: 'duplicate', why: 'Asks what Q1 asks.', of: 'q2' },
    { id: 'q7', verdict: 'duplicate', why: 'Same as q40, which comes later.', of: 'q40' },   // of may be untriaged
  ]));
  const out = learnCommand('triage', ['--id', id, '--file', file], NOW) as { confirmed: number; waived: number; untriaged: number };
  assert.deepEqual([out.confirmed, out.waived, out.untriaged], [2, 4, 56]);
  assert.throws(() => learnCommand('triage', ['--id', id], NOW), refusedWith(/^Usage: learn triage --id <id> --file verdicts\.json/));
  let report = check(id);
  assert.deepEqual([report.untriaged, report.confirmed, report.waivedBy], [56, 2, { content: 1, 'not-askable': 1, duplicate: 2 }]);
  assert.deepEqual(report.waived.map((w) => [w.id, w.why, w.verdict]), [
    ['q4', 'content: The notes explain it; nothing asks it.', 'content'],
    ['q5', 'not-askable: A PyTorch API call; the exam is on paper.', 'not-askable'],
    ['q6', 'duplicate: Asks what Q1 asks. (of q2)', 'duplicate'],
    ['q7', 'duplicate: Same as q40, which comes later.', 'duplicate'],
  ]);
  // The questions left out come back in the next batch; judged ones may be corrected.
  const next = stepNow(id) as Triage;
  assert.deepEqual([next.kind, next.questions[0]!.id, next.questions.length, next.left], ['triage', 'q8', 23, 33]);
  recordTriage(id, [{ id: 'q4', verdict: 'posed' }, { id: 'q2', verdict: 'content', why: 'On a second look, only the notes.' }], NOW);
  report = check(id);
  assert.deepEqual([report.confirmed, report.waived.map((w) => w.id)], [2, ['q2', 'q5', 'q6', 'q7']]);   // in ledger order
  // `waive` still works on a confirmed question, and takes its mark back.
  waive(id, 'q3', 'Writing it showed it is a slide.', NOW);
  assert.deepEqual([check(id).confirmed, check(id).waivedBy], [1, { 'not-askable': 1, duplicate: 2, content: 1, other: 1 }]);

  // Every question judged: source items are offered only the confirmed ones no item carries.
  let more = stepNow(id) as Triage;
  while (more.kind === 'triage') {
    recordTriage(id, more.questions.map((q) => (['q8', 'q31', 'q64'].includes(q.id) ? { id: q.id, verdict: 'posed' as const } : { id: q.id, verdict: 'content' as const, why: 'A slide that presents it.' })), NOW);
    more = stepNow(id) as Triage;
  }
  assert.equal(stepNow(id).kind, 'models');
  recordModels(id, { q: 'q8,q64', none: false, why: 'The exercises the test is said to vary.' }, NOW);
  const src = stepNow(id) as Extract<Step, { kind: 'source-items' }>;
  assert.deepEqual([src.kind, src.questions.map((q) => q.id), src.left], ['source-items', ['q4', 'q8', 'q31', 'q64'], 0]);
  assert.equal(check(id).untriaged, 0);
});

test('a card mapped before triage resumes at triage: its older ledger loads, its waivers stay', () => {
  const { id, sources } = begun();
  fs.writeFileSync(path.join(sources, 'quiz.txt'), 'Q1. One.\nQ2. Two.\nQ3. Three.\n');
  recordRead(id, [{ path: 'sources/quiz.txt', read: 'whole', gives: 'A quiz.', questions: [{ where: 'Q1', what: 'One.' }, { where: 'Q2', what: 'Two.' }, { where: 'Q3', what: 'Three.' }] }], NOW);
  // The ledger as the map run left it before this change: no `confirmed`, a waiver with a plain reason.
  const file = path.join(dir, 'learn', id, 'reading.json');
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  old.entries = old.entries.map((e: { questions: { id: string; where: string; what: string }[] }) => ({ ...e, questions: e.questions.map(({ id: q, where, what }) => ({ id: q, where, what })) }));
  old.waived = [{ id: 'q4', why: 'Duplicate of q3.', at: NOW.toISOString() }];
  fs.writeFileSync(file, JSON.stringify(old));
  const b = begin(id, NOW);
  assert.deepEqual([b.step.kind, (b.step as Triage).questions.map((q) => [q.id, q.text?.split('\n')[0]])], ['triage', [['q1', undefined], ['q2', 'Q1. One.'], ['q3', 'Q1. One.']]]);
  assert.deepEqual(check(id).waivedBy, { other: 1 });
  if (pdfToolsAvailable()) assert.equal((b.step as Triage).questions[0]!.page, 1);    // a blank page: its PNG, no text
  recordTriage(id, ['q1', 'q2', 'q3'].map((q) => ({ id: q, verdict: 'posed' })), NOW);
  assert.equal(stepNow(id).kind, 'models');
  recordModels(id, { none: true, why: 'A quiz; the test is not drawn from it.', override: 'quiz.txt is a weekly check-in the test does not draw on.' }, NOW);
  assert.deepEqual((stepNow(id) as Extract<Step, { kind: 'source-items' }>).questions.map((q) => q.id), ['q1', 'q2', 'q3']);
  assert.deepEqual(check(id).waived.map((w) => w.id), ['q4']);
});

// ---- Parallel runs: claims, launching, and several processes writing one card

type Read = Extract<Step, { kind: 'read' }>;
/** A card at the read step with `n` small notes (10 a batch): it begins (gather), then the notes are copied in. */
function readStep(n: number) {
  const card = createCard('Deep learning final', NOW);
  const b = begin(card.id, NOW);
  for (let i = 1; i <= n; i++) fs.writeFileSync(path.join(b.paths.sources, `n${String(i).padStart(2, '0')}.md`), `# Note ${i}\n`);
  return { id: card.id, sources: b.paths.sources };
}
const filesOf = (step: Step) => (step as Read).files.map((f) => f.path);
const readAll = (paths: string[]) => paths.map((p) => ({ path: p, read: 'whole', gives: 'A note.' }));
const later = (ms: number) => new Date(NOW.getTime() + ms);

test('parallel: each begin gets a unit nobody holds, a fifth waits, a run beginning again keeps its own; a deliverable or a lease running out lets go', () => {
  const { id } = readStep(40);
  const runs = ['r-a', 'r-b', 'r-c', 'r-d'];
  const got = runs.map((r) => begin(id, NOW, r));
  const units = got.map((b) => filesOf(b.step));
  assert.deepEqual(units.map((u) => u.length), [10, 10, 10, 10]);
  assert.equal(new Set(units.flat()).size, 40);
  assert.deepEqual(got.map((b) => b.claim!.unit), units);
  assert.deepEqual(got.map((b) => (b.step as Read).left), [30, 20, 10, 0]);
  assert.deepEqual(got.at(-1)!.parallel, { active: 4, scheduled: 0, max: PARALLEL });
  assert.deepEqual(readClaims(id).claims.map((c) => [c.runId, c.step, c.until]), runs.map((r) => [r, 'read', later(LEASE_MS).toISOString()]));

  const fifth = begin(id, NOW, 'r-e');
  assert.deepEqual([fifth.step.kind, fifth.claim, fifth.parallel.active], ['wait', null, 4]);
  assert.match((fifth.step as { say: string }).say, /^Other runs are working on every part of this read step\. Do nothing else: end with `handoff` now\. This is run r-e:/);
  // A run that begins again gets what it holds.
  assert.deepEqual(filesOf(begin(id, later(60_000), 'r-b').step), units[1]);
  assert.equal(readClaims(id).claims.length, 4);

  // `read` takes any held unit's files (r-c's here), and recording them lets r-c's claim go.
  recordRead(id, readAll(units[2]!), later(120_000));
  assert.deepEqual(readClaims(id).claims.map((c) => c.runId), ['r-a', 'r-b', 'r-d']);
  assert.equal(begin(id, later(130_000), 'r-f').step.kind, 'wait');     // every file left is held
  // A file of no unit is refused, as before.
  fs.writeFileSync(path.join(ws, 'learn', id, 'sources', 'n99.md'), '# Late\n');
  assert.equal(begin(id, later(140_000), 'r-g').claim!.unit.join(), 'sources/n99.md');
  assert.throws(() => recordRead(id, readAll(['sources/n99.md', 'sources/zz.md']), later(150_000)), refusedWith(/no file "sources\/zz\.md"/));

  // 35 minutes on, the first four leases have run out (r-g's, two minutes younger, has not): r-a's batch goes to a new run.
  const late = begin(id, later(LEASE_MS + 1000), 'r-h');
  assert.deepEqual(filesOf(late.step), units[0]);
  assert.deepEqual(readClaims(id).claims.map((c) => c.runId), ['r-g', 'r-h']);
});

test('parallel: triage hands out batches and takes each held batch\'s verdicts; topic-items never gives one topic to two runs at once', () => {
  const { id } = mapped();
  const a = begin(id, NOW, 'r-a'), b = begin(id, NOW, 'r-b'), c = begin(id, NOW, 'r-c');
  const ids = [a, b, c].map((x) => (x.step as Triage).questions.map((q) => q.id));
  assert.deepEqual(ids.map((q) => [q[0], q.at(-1), q.length]), [['q2', 'q31', 30], ['q32', 'q61', 30], ['q62', 'q64', 3]]);
  assert.equal(begin(id, NOW, 'r-d').step.kind, 'wait');
  // r-b's verdicts are taken although its batch is not the first; a question of no batch is not.
  assert.throws(() => triage(id, [{ id: 'q99', verdict: 'posed' }], NOW), refusedWith(/no question q99/));
  triage(id, ids[1]!.map((q) => ({ id: q, verdict: 'content', why: 'A slide that presents it.' })), NOW);
  assert.deepEqual(readClaims(id).claims.map((cl) => cl.runId), ['r-a', 'r-c']);

  // Topics: no material, a map with four thin topics.
  const card = createCard('Probability puzzles', NOW);
  const first = begin(card.id, NOW);
  fs.writeFileSync(path.join(first.paths.sources, 'no-material.md'), 'Nothing to read.\n');
  recordRead(card.id, [{ path: 'sources/no-material.md', read: 'whole', gives: 'Nothing.' }], NOW);
  saveDefinition(card.id, DEFINITION({ sources: [] }), NOW);
  const topics = ['r-a', 'r-b', 'r-c', 'r-d'].map((r) => begin(card.id, NOW, r).step as Extract<Step, { kind: 'topic-items' }>);
  assert.deepEqual(topics.map((t) => [t.topic.id, t.write]), [['backprop', 3], ['attention', 3], ['linear-algebra', 3], ['cnn', 3]]);
  assert.equal(begin(card.id, NOW, 'r-e').step.kind, 'wait');
  // Two of backprop's three in: r-a still holds it; the third lets it go.
  saveItems(card.id, [ITEM('bp-1', ['backprop']), ITEM('bp-2', ['backprop'])], NOW);
  assert.deepEqual(readClaims(card.id).claims.map((cl) => [cl.runId, cl.want]), [['r-a', 3], ['r-b', 3], ['r-c', 3], ['r-d', 3]]);
  saveItems(card.id, [ITEM('bp-3', ['backprop'])], NOW);
  assert.deepEqual(readClaims(card.id).claims.map((cl) => cl.runId), ['r-b', 'r-c', 'r-d']);
});

test('handoff fills the step up to PARALLEL runs, never more than the units nobody holds; the last unit\'s run launches the serial step', async () => {
  const calls: string[][] = [];
  setLaunchRunner(async (args) => { calls.push(args); return ''; });
  delete process.env.LEARN_BUILD_DISABLED;
  const runOf = (args: string[]) => /--run (r-[a-z0-9-]+)/.exec(args[args.indexOf('--message') + 1]!)![1]!;
  try {
    const { id } = readStep(60);                                             // 6 batches
    // The build as it was before parallel runs: no claims file, a run that began under the old code hands off.
    fs.rmSync(path.join(dir, 'learn', id, 'claims.json'), { force: true });
    let out = await handoffCard(id, 'Copied 60 notes in.', NOW);
    assert.deepEqual([out.launched, out.handoffs, out.parallel], [3, 3, { active: 0, scheduled: 3, max: PARALLEL }]);
    assert.deepEqual(calls.map(runOf), out.runs);
    assert.equal(new Set(out.runs).size, 3);
    assert.match(cardOrRefuse(id).progress.at(-1)!.note, /^Handed on \(3 of 200, 3 runs launched\): Copied 60 notes in\.$/);
    // A second handoff a second later launches nothing: the three are on their way.
    assert.equal((await handoffCard(id, 'A stray run.', later(1000))).launched, 0);
    const runs = out.runs;
    const units = runs.map((r) => filesOf(begin(id, later(60_000), r).step));
    assert.equal(new Set(units.flat()).size, 30);
    // One records its batch and hands off: two hold claims, so one more run (of the three batches nobody holds).
    recordRead(id, readAll(units[0]!), later(120_000));
    out = await handoffCard(id, 'Read 10 notes.', later(120_000), runs[0]);
    assert.deepEqual([out.launched, out.parallel], [1, { active: 2, scheduled: 1, max: PARALLEL }]);
    assert.equal((await handoffCard(id, 'A stray run.', later(121_000))).launched, 0);
    // That run never begins: a few minutes on it is not counted, and its place is filled again.
    out = await handoffCard(id, 'A stray run.', later(120_000 + HANDOFF_DELAY_MS + SCHEDULED_MS + 1000));
    assert.deepEqual([out.launched, out.parallel], [1, { active: 2, scheduled: 1, max: PARALLEL }]);
    assert.equal(out.handoffs, 5);
    const fourth = out.runs[0]!;
    const unit4 = filesOf(begin(id, later(9 * 60_000), fourth).step);
    // The other two finish; each handoff fills the place it leaves, for the two batches nobody holds.
    const next: string[] = [];
    for (const [i, r] of runs.slice(1).entries()) {
      recordRead(id, readAll(units[i + 1]!), later(10 * 60_000));
      out = await handoffCard(id, 'Read 10 notes.', later(10 * 60_000), r);
      assert.equal(out.launched, 1);
      next.push(...out.runs);
    }
    const [fifth, sixth] = next as [string, string];
    const unit5 = filesOf(begin(id, later(11 * 60_000), fifth).step);
    const unit6 = filesOf(begin(id, later(11 * 60_000), sixth).step);
    assert.equal(new Set([...units.flat(), ...unit4, ...unit5, ...unit6]).size, 60);
    // Two finish while the sixth still holds its batch: nothing is launched.
    recordRead(id, readAll(unit4), later(12 * 60_000));
    assert.equal((await handoffCard(id, 'Read 10 notes.', later(12 * 60_000), fourth)).launched, 0);
    recordRead(id, readAll(unit5), later(12 * 60_000));
    assert.equal((await handoffCard(id, 'Read 10 notes.', later(12 * 60_000), fifth)).launched, 0);
    // The sixth records the last batch: every file is read, and its handoff launches the map, one run.
    recordRead(id, readAll(unit6), later(13 * 60_000));
    out = await handoffCard(id, 'Read the last 10 notes.', later(13 * 60_000), sixth);
    assert.deepEqual([out.launched, out.parallel.active], [1, 0]);
    const map = begin(id, later(14 * 60_000), out.runs[0]!);
    assert.deepEqual([map.step.kind, map.claim!.step, map.claim!.unit], ['map', 'map', []]);
    // While the map's run is at work, a late handoff launches nothing.
    assert.equal((await handoffCard(id, 'A late run.', later(15 * 60_000))).launched, 0);
    // The map saved, its run hands off: triage (one batch, no questions here: straight to topics) gets its runs.
    saveDefinition(id, DEFINITION({ sources: [] }), later(16 * 60_000));
    out = await handoffCard(id, 'Saved the map.', later(16 * 60_000), map.run);
    assert.equal(stepOf(cardOrRefuse(id)).kind, 'topic-items');
    assert.deepEqual([out.launched, out.parallel], [3, { active: 0, scheduled: 3, max: PARALLEL }]);
  } finally {
    setLaunchRunner(null);
  }
});

/** Runs each command in a process of its own (the CLI, scripts/learn.ts), all starting at the same moment. */
async function together(commands: string[][]): Promise<{ success: boolean; data?: unknown; error?: string }[]> {
  const cli = pathToFileURL(path.join(process.cwd(), 'src', 'lib', 'learn', 'cli.ts')).href;
  const script = pathToFileURL(path.join(process.cwd(), 'scripts', 'learn.ts')).href;
  const start = Date.now() + 2500;
  // Loaded first, then held until the start, so the commands' writes overlap.
  const code = `await import(${JSON.stringify(cli)});
const args = JSON.parse(process.env.LEARN_TEST_ARGS);
while (Date.now() < ${start}) {}
process.argv = [process.argv[0], 'scripts/learn.ts', ...args];
await import(${JSON.stringify(script)});`;
  return Promise.all(commands.map((args) => new Promise<{ success: boolean }>((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, LEARN_TEST_ARGS: JSON.stringify(args) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', () => {
      try { resolve(JSON.parse(out.trim().split('\n').at(-1)!)); } catch { reject(new Error(`no answer: ${out} ${err}`)); }
    });
  })));
}

test('several processes at once: items, notes and triage verdicts are all kept', async () => {
  const { id } = mapped();
  const files = Array.from({ length: 8 }, (_, i) => {
    const file = path.join(dir, `items-${i}.json`);
    fs.writeFileSync(file, JSON.stringify([ITEM(`p${i}-one`, ['cnn']), ITEM(`p${i}-two`, ['attention'])]));
    return file;
  });
  // Three runs hold the three triage batches (now: the processes run on the real clock); each saves its verdicts in its own process.
  const held = ['r-a', 'r-b', 'r-c'].map((r) => (begin(id, new Date(), r).step as Triage).questions.map((q) => q.id));
  const verdicts = held.map((qs, i) => {
    const file = path.join(dir, `verdicts-${i}.json`);
    fs.writeFileSync(file, JSON.stringify(qs.map((q, k) => (k % 2 ? { id: q, verdict: 'posed' } : { id: q, verdict: 'content', why: 'A slide that presents it.' }))));
    return file;
  });
  const answers = await together([
    ...files.map((f) => ['items', '--id', id, '--file', f]),
    ...files.map((_, i) => ['note', '--id', id, '--text', `Note from process ${i}.`]),
    ...verdicts.map((f) => ['triage', '--id', id, '--file', f]),
  ]);
  assert.deepEqual(answers.filter((a) => !a.success), []);
  const card = cardOrRefuse(id);
  const slugs = new Set(card.items.map((i) => i.slug));
  for (let i = 0; i < 8; i++) assert.ok(slugs.has(`p${i}-one`) && slugs.has(`p${i}-two`), `process ${i}'s items`);
  assert.equal(card.items.length, 17);                                       // sigmoid-grad and 16
  assert.deepEqual(card.progress.filter((p) => p.note.startsWith('Note from process')).map((p) => p.note).sort(), files.map((_, i) => `Note from process ${i}.`).sort());
  const report = check(id);
  assert.deepEqual([report.untriaged, report.confirmed + report.waived.length], [0, 63]);
  assert.deepEqual(readClaims(id).claims, []);                               // every batch delivered
  assert.deepEqual(fs.readdirSync(path.join(dir, 'learn', id)).filter((f) => f.startsWith('.')), []);   // no lock or temp file left
});

test('the card lock: one holder at a time, re-entrant, and broken when its holder died long ago', () => {
  const { id } = begun();
  const lock = path.join(dir, 'learn', id, '.lock');
  // Held by a live process: others wait, then give up.
  fs.writeFileSync(lock, 'another-process');
  const t0 = Date.now();
  assert.throws(() => withCardLock(id, () => 1, { waitMs: 150 }), refusedWith(/The card is busy/));
  assert.ok(Date.now() - t0 >= 150);
  // Left by a process that died over two minutes ago: broken, and the write goes through.
  const old = new Date(Date.now() - LOCK_STALE_MS - 5000);
  fs.utimesSync(lock, old, old);
  note(id, 'After a stale lock.', NOW);
  assert.equal(cardOrRefuse(id).progress.at(-1)!.note, 'After a stale lock.');
  assert.equal(fs.existsSync(lock), false);
  // Re-entrant: a locked section may change the card.
  assert.equal(withCardLock(id, () => withCardLock(id, () => note(id, 'Inside.', NOW).progress.at(-1)!.note)), 'Inside.');
  assert.throws(() => withCardLock('no-such-card', () => 1), refusedWith(/There is no learning card "no-such-card"/));
});

test('pages: two runs drawing the same PDF at once, and two PDFs at once, leave whole drawings', { skip: !pdfToolsAvailable() }, async () => {
  process.env.LEARN_MONTAGE_DISABLED = '1';
  const { id, sources } = begun();
  fs.writeFileSync(path.join(sources, 'x.pdf'), tinyPdf(12));
  fs.writeFileSync(path.join(sources, 'y.pdf'), tinyPdf(9));
  const pages = pathToFileURL(path.join(process.cwd(), 'src', 'lib', 'learn', 'pages.ts')).href;
  const start = Date.now() + 2500;
  const draw = (rel: string) => new Promise<void>((resolve, reject) => {
    const code = `const { drawPdf } = await import(${JSON.stringify(pages)}); while (Date.now() < ${start}) {} if (!drawPdf(${JSON.stringify(id)}, ${JSON.stringify(rel)})) process.exit(1);`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: process.env, stdio: 'ignore' });
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`drawing ${rel} failed`))));
  });
  await Promise.all([draw('sources/x.pdf'), draw('sources/x.pdf'), draw('sources/x.pdf'), draw('sources/y.pdf')]);
  for (const [rel, n] of [['sources/x.pdf', 12], ['sources/y.pdf', 9]] as const) {
    const drawn = drawPdf(id, rel)!;
    assert.equal(drawn.sheets.length, n);
    assert.ok(drawn.sheets.every((sh) => sh.file.startsWith(pagesDir(id, rel) + path.sep) && fs.existsSync(sh.file)));
    assert.deepEqual(fs.readdirSync(pagesDir(id, rel)).filter((f) => f.endsWith('.png')).length, n);
  }
  // Nothing left half-drawn beside them.
  assert.deepEqual(fs.readdirSync(path.dirname(pagesDir(id, 'sources/x.pdf'))).sort(), ['x', 'y']);
});

// ---- Model questions, their variations, and the test's pace

/** A card past triage: a practice exam of four questions, all confirmed, and the map saved (tiers core, then models). */
function modelCard() {
  const card = createCard('Deep learning final', NOW);
  const b = begin(card.id, NOW);
  fs.writeFileSync(path.join(b.paths.sources, 'practice.md'), '# Practice exam\nQ1. Backprop through a 2-2-1 MLP (10 points).\nQ2. Which mask is causal? (2 points)\nQ3. The softmax gradient by hand.\nQ4. Output size of a strided conv.\n');
  recordRead(card.id, [{
    path: 'sources/practice.md', read: 'whole', gives: 'The practice exam.',
    questions: [{ where: 'Q1', what: 'Backprop through a 2-2-1 MLP.' }, { where: 'Q2', what: 'Which mask is causal.' }, { where: 'Q3', what: 'The softmax gradient by hand.' }, { where: 'Q4', what: 'Output size of a strided conv.' }],
  }], NOW);
  saveDefinition(card.id, DEFINITION({ sources: [] }), NOW);
  recordTriage(card.id, ['q1', 'q2', 'q3', 'q4'].map((q) => ({ id: q, verdict: 'posed' as const })), NOW);
  return card.id;
}
const SOURCE_ITEMS = [
  ITEM('mlp-221', ['backprop'], 'medium', { origin: 'source', carries: 'q1', kind: 'Worked problem' }),
  ITEM('causal-mask', ['attention'], 'easy', { origin: 'source', carries: 'q2', kind: 'Multiple choice', minutes: 1 }),
  ITEM('softmax-by-hand', ['backprop'], 'hard', { origin: 'source', carries: 'q3' }),
  ITEM('strided-conv', ['cnn'], 'easy', { origin: 'source', carries: 'q4', kind: 'Fill in the blank' }),
];
const FILL = ITEMS.filter((i) => i.slug !== 'sigmoid-grad');                  // sigmoid-grad carries q1
const VARY = (slug: string, q: string, topics: string[], over: Record<string, unknown> = {}) => ITEM(slug, topics, 'medium', { origin: 'variation', varies: q, ...over });
type Variations = Extract<Step, { kind: 'variations' }>;

test('models: the step after triage; the CLI records confirmed questions with points and pace, or none with why', () => {
  const id = modelCard();
  const step = stepNow(id) as Extract<Step, { kind: 'models' }>;
  assert.deepEqual([step.kind, step.files.map((f) => [f.path, f.testLike, f.questions.map((q) => [q.id, q.item])]), step.pace], ['models', [['sources/practice.md', 'practice exam', [['q1', null], ['q2', null], ['q3', null], ['q4', null]]]], null]);
  assert.match(step.say, /`learn models --id deep-learning-final --q q1,q2 \[--points q2=10\] \[--pace 60\/100\] --why "\.\.\."`, or `--none --why "\.\.\."`/);
  assert.match(step.say, /not about whether the items are enough/);
  assert.match(step.say, /1 file looks like a test \("testLike": sources\/practice\.md\)/);
  assert.match(check(id).blocking.join('\n'), /The model questions are not recorded: name the questions the test is drawn from with `learn models/);

  waive(id, 'q4', 'A duplicate of Q3.', NOW);
  const cli = (...args: string[]) => learnCommand('models', ['--id', id, ...args], NOW) as { models: { questions: unknown[] }; pace: unknown; wants: unknown[] };
  let message = '';
  try { cli('--q', 'q1,q2,q2,q4,q9,Q3', '--points', 'q1=10,q3=2,q2=x,q1=4', '--pace', '60', '--why', 'x'); } catch (e) { message = (e as Error).message; }
  assert.match(message, /^The model questions were refused\. Nothing was saved\. Fix these:/);
  for (const re of [
    /--why: say in 3 to 300 characters/, /--pace: the test's minutes and its total points as the material gives them, like "60\/100"/,
    /--q: q2 is listed twice\./, /--q: q4 is not a confirmed question/, /--q: there is no question q9 in the reading ledger\./,
    /--q: "Q3" is not a question id/, /--points: q3 is not in --q\./, /--points: "q2=x" is not like "q125=10"\./, /--points: q1 is given twice\./,
  ]) assert.match(message, re);
  assert.throws(() => cli('--why', 'Nothing named.'), refusedWith(/--q: list the model questions' ids/));
  assert.throws(() => cli('--q', 'q1', '--none', '--why', 'Both at once.'), refusedWith(/Give either --q \(the model questions\) or --none/));
  assert.throws(() => cli('--q'), refusedWith(/^Usage: learn models/));
  assert.equal(cardOrRefuse(id).models, undefined);

  // With the test's total known, every model question needs its points, and the refusal says how to find them.
  message = '';
  try { cli('--q', 'q1,q2', '--points', 'q1=10', '--pace', '60/100', '--why', 'The final is variations of the practice exam (announcement).'); } catch (e) { message = (e as Error).message; }
  assert.match(message, /--points: the test's total is known \(100 points\), so every model question needs its points; q2 has none\. Give each the points the material states for it\. When the material gives only part totals or points per format .*give each question of that part those points and say so in --why.*an honest estimate and call it an estimate in --why\./);
  assert.equal(cardOrRefuse(id).models, undefined);
  const out = cli('--q', 'q1,q2', '--points', 'q1=10,q2=2', '--pace', '60/100', '--why', 'The final is variations of the practice exam (announcement); Part A multiple choice is 2 pts each.');
  assert.deepEqual([out.models.questions, out.pace], [[{ id: 'q1', points: 10 }, { id: 'q2', points: 2 }], { minutes: 60, points: 100 }]);
  // The pace recorded counts too: recording the models again without --pace still needs points for each.
  assert.throws(() => cli('--q', 'q1,q2', '--points', 'q1=10', '--why', 'Again.'), refusedWith(/so every model question needs its points; q2 has none/));
  assert.equal(stepNow(id).kind, 'source-items');
  // There being none is a record too, with why the practice exam is not the source; the pace stays.
  cli('--none', '--override', 'practice.md is a warm-up sheet; the syllabus says the test is drawn from the lectures.', '--why', 'On a second look the test is drawn from no known questions.');
  assert.deepEqual([cardOrRefuse(id).models!.questions, cardOrRefuse(id).pace, check(id).models!.none, check(id).models!.override], [[], { minutes: 60, points: 100 }, true, 'practice.md is a warm-up sheet; the syllabus says the test is drawn from the lectures.']);
});

/** A card past triage whose material is several files, a question each, all confirmed; `prompt` is his request. */
function candidatesCard(prompt: string, only?: string[]) {
  const card = createCard(prompt, NOW);
  const b = begin(card.id, NOW);
  const all: [string, string, string | null][] = [
    ['announcements.md', 'Announcements: the final is variations of the practice exam questions, 60 minutes.', null],
    ['exams/PRACTICE_EXAM_TRANSCRIPTION.md', 'Transcription of the review session photos.', 'Backprop through a 2-2-1 MLP.'],
    ['hw/hw1.md', 'Homework 1: backprop by hand.', 'Gradient of a 2-layer MLP.'],
    ['lecture-5.md', 'Lecture 5: attention, with a worked example.', 'Attention weights of a 3-token sequence.'],
    ['week3.md', 'Week 3 review notes, past paper Q4 worked through.', 'Output size of a strided conv.'],
  ];
  const files = all.filter(([rel]) => !only || only.includes(rel));
  for (const [rel] of files) {
    fs.mkdirSync(path.dirname(path.join(b.paths.sources, rel)), { recursive: true });
    fs.writeFileSync(path.join(b.paths.sources, rel), `# ${rel}\nQ1. A question.\n`);
  }
  recordRead(card.id, files.map(([rel, gives, q]) => ({ path: `sources/${rel}`, read: 'whole' as const, gives, questions: q ? [{ where: 'Q1', what: q }] : [] })), NOW);
  saveDefinition(card.id, DEFINITION({ sources: [] }), NOW);
  recordTriage(card.id, files.filter(([, , q]) => q).map((_, i) => ({ id: `q${i + 1}`, verdict: 'posed' as const })), NOW);
  return card.id;
}

test('models: the step lists the confirmed questions by file, the test-like files flagged first, with the ledger lines on how the test is made', () => {
  const id = candidatesCard('Deep learning final');
  const step = stepNow(id) as Extract<Step, { kind: 'models' }>;
  assert.equal(step.kind, 'models');
  // Flagged by its path (practice exam) and by what the ledger says it gives (past paper); homework is coursework,
  // test-like only when his request or a line on how the test is made names it.
  assert.deepEqual(step.files.map((f) => [f.path, f.testLike, f.questions.map((q) => q.id)]), [
    ['sources/exams/PRACTICE_EXAM_TRANSCRIPTION.md', 'practice exam', ['q1']],
    ['sources/week3.md', 'past paper', ['q4']],
    ['sources/hw/hw1.md', null, ['q2']],
    ['sources/lecture-5.md', null, ['q3']],
  ]);
  assert.deepEqual(step.evidence, [{ path: 'sources/announcements.md', gives: 'Announcements: the final is variations of the practice exam questions, 60 minutes.' }]);
  assert.deepEqual(step.target, { goal: 'The 60-minute final, 100 points.', request: 'Deep learning final' });
  assert.match(step.say, /^Where does the test come from\?/);
  assert.match(step.say, /items that carry a model question do not replace its variations, which are always extra/);
  assert.match(step.say, /2 files look like a test \("testLike": sources\/exams\/PRACTICE_EXAM_TRANSCRIPTION\.md, sources\/week3\.md\)/);

  // His request says the test reuses homework: the homework is flagged too.
  const hw = candidatesCard('My midterm reuses homework problems');
  assert.deepEqual((stepNow(hw) as Extract<Step, { kind: 'models' }>).files.map((f) => [f.path, f.testLike]), [
    ['sources/exams/PRACTICE_EXAM_TRANSCRIPTION.md', 'practice exam'], ['sources/hw/hw1.md', 'homework'], ['sources/week3.md', 'past paper'], ['sources/lecture-5.md', null],
  ]);
});

test('models: --none is refused while a test-like file holds confirmed questions, unless --override names each with why', () => {
  const id = candidatesCard('Deep learning final');
  const cli = (...args: string[]) => learnCommand('models', ['--id', id, ...args], NOW) as { models: { questions: unknown[]; override?: string } };
  const why = 'The 95 existing items already cover the practice exam problems.';
  let message = '';
  try { cli('--none', '--why', why); } catch (e) { message = (e as Error).message; }
  assert.match(message, /--none: these files look like what the test is drawn from: sources\/exams\/PRACTICE_EXAM_TRANSCRIPTION\.md \("practice exam"; 1 confirmed question: q1\); sources\/week3\.md \("past paper"; 1 confirmed question: q4\)\./);
  assert.match(message, /not whether the items cover them: items that carry these questions do not replace their variations\. Name the model questions with --q \(every question of a practice exam or past paper the test is drawn from; sources\/exams\/PRACTICE_EXAM_TRANSCRIPTION\.md alone would be --q q1\), or, only when the test is not drawn from them, give --none --override "<for each of these files by name, why the test is not drawn from it>"\./);
  // An override must name every flagged file (its path, file name or name without extension).
  assert.throws(() => cli('--none', '--override', 'The practice exam transcription is from another course.', '--why', why), refusedWith(/--override: name each test-like file and say why the test is not drawn from it; it does not name sources\/exams\/PRACTICE_EXAM_TRANSCRIPTION\.md, sources\/week3\.md\./));
  assert.throws(() => cli('--none', '--override', 'PRACTICE_EXAM_TRANSCRIPTION is another course.', '--why', why), refusedWith(/it does not name sources\/week3\.md\.$/m));
  assert.throws(() => cli('--q', 'q1', '--override', 'week3 and PRACTICE_EXAM_TRANSCRIPTION.', '--why', why), refusedWith(/--override goes only with --none/));
  assert.throws(() => cli('--none', '--override'), refusedWith(/^Usage: learn models/));
  assert.equal(cardOrRefuse(id).models, undefined);

  // The practice exam is the model set.
  assert.deepEqual(cli('--q', 'q1,q4', '--why', 'The announcement says the final is variations of the practice exam.').models.questions, [{ id: 'q1' }, { id: 'q4' }]);
  // Or, with a reason for each flagged file, none; the override is recorded.
  const override = 'PRACTICE_EXAM_TRANSCRIPTION.md is from a different course; week3.md quotes a 2019 paper of another syllabus.';
  assert.equal(cli('--none', '--override', override, '--why', 'The test is drawn from no known questions.').models.override, override);
  assert.equal(check(id).models!.override, override);
  // With nothing test-like, --none needs no override.
  const plain = candidatesCard('Deep learning final', ['hw/hw1.md', 'lecture-5.md']);
  assert.deepEqual(recordModels(plain, { none: true, why: 'Lecture examples and homework; the test is drawn from no known questions.' }, NOW).models!.questions, []);
});

test('models --clear: the recorded models forgotten while building, so the models step comes again; a ready card is reopened first', () => {
  const id = modelCard();
  saveItems(id, [...SOURCE_ITEMS, ...FILL], NOW);
  recordModels(id, { none: true, why: 'The items already cover it.', override: 'practice.md is not the source.' }, NOW);
  const card = cardOrRefuse(id);
  card.status = 'ready';
  writeCard(card, NOW);
  const clear = (...args: string[]) => learnCommand('models', ['--id', id, '--clear', ...args], NOW) as { models: null; pace: unknown; step: string };
  assert.throws(() => clear('--why', 'Recorded as none by mistake.'), refusedWith(/is ready: the model questions are cleared only while building\. Reopen it first/));
  reopenCard(id, 'models were recorded as none although the practice exam is the test\'s source', NOW);
  assert.throws(() => clear('--none', '--why', 'x y z'), refusedWith(/--clear takes only --why/));
  assert.throws(() => clear(), refusedWith(/^Usage: learn models/));
  assert.deepEqual(clear('--why', 'Recorded as none by mistake.'), { id, models: null, pace: null, step: 'models' });
  assert.equal(cardOrRefuse(id).models, undefined);
  assert.equal(cardOrRefuse(id).progress.at(-1)!.note, 'Model questions cleared: Recorded as none by mistake.');
  assert.equal(check(id).step, 'models');
  assert.throws(() => clear('--why', 'Again.'), refusedWith(/are not recorded: there is nothing to clear/));
});

test('a card built before the models step: past triage it goes to models first (even at finish), its runs at work keep their claims; a ready one is left alone', () => {
  const id = modelCard();
  // Every question carried, every topic but attention full: it would be at topic-items, with a run at work on attention.
  saveItems(id, [...SOURCE_ITEMS, ...FILL.filter((i) => i.topics[0] !== 'attention')], NOW);
  writeClaims(id, { version: 1, claims: [{ runId: 'r-old', step: 'topic-items', unit: ['attention'], want: 3, at: NOW.toISOString(), until: later(LEASE_MS).toISOString() }], scheduled: [] });
  assert.equal(stepNow(id).kind, 'models');
  const claims = settle(cardOrRefuse(id), readClaims(id), later(1000));
  assert.deepEqual(claims.claims.map((c) => c.runId), ['r-old']);
  assert.equal(wanted(cardOrRefuse(id), claims), 0);                       // the models run waits for r-old
  assert.equal(wanted(cardOrRefuse(id), releaseRun(claims, 'r-old')), 1);  // and is launched when it hands off
  recordModels(id, { none: true, why: 'Lecture exercises; the test is not drawn from them.', override: 'sources/practice.md is an old sheet, not the source.' }, later(2000));
  assert.deepEqual([stepNow(id).kind, begin(id, later(3000), 'r-new').step.kind], ['topic-items', 'wait']);   // attention is still r-old's
  saveItems(id, FILL.filter((i) => i.topics[0] === 'attention'), later(4000));
  solveAll(id);
  assert.equal(stepNow(id).kind, 'finish');

  // At finish, before this change: models first.
  const late = modelCard();
  saveItems(late, [...SOURCE_ITEMS, ...FILL], NOW);
  assert.equal(stepNow(late).kind, 'models');
  assert.throws(() => markReady(late, NOW), refusedWith(/The model questions are not recorded/));

  // A card made ready before this change stays ready, and nothing blocks it for models.
  const old = modelCard();
  saveItems(old, [...SOURCE_ITEMS, ...FILL], NOW);
  const card = cardOrRefuse(old);
  card.status = 'ready';
  writeCard(card, NOW);
  assert.deepEqual(stepNow(old), { kind: 'ready' });
  const b = begin(old, NOW, 'r-grow');
  assert.deepEqual([b.status, b.step.kind], ['ready', 'ready']);
  assert.equal(check(old).blocking.some((p) => /model question/.test(p)), false);
});

test('variations: wanted by points or the top tier, handed out a heavy question or six light ones a run, gated for ready, waivable with why', () => {
  const id = modelCard();
  recordModels(id, { q: 'q1,q2,q3,q4', points: 'q1=10,q2=2,q3=8,q4=2', pace: '60/100', none: false, why: 'The final is variations of the practice exam.' }, NOW);
  // Their items at the test's pace, but for mlp-221 (q1), which says no minutes.
  const paced = SOURCE_ITEMS.map((i) => (i.slug === 'softmax-by-hand' ? { ...i, minutes: 5 } : i.slug === 'strided-conv' ? { ...i, minutes: 1 } : i));
  saveItems(id, [...paced, ...FILL], NOW);
  // q1 is worth 10 and q3 8 (heavy); q2 and q4 2 (light).
  assert.equal(VARIATIONS.heavyPoints, 8);
  assert.deepEqual(check(id).models!.questions.map((q) => [q.id, q.heavy, q.want, q.have, q.carrier]), [
    ['q1', true, 3, 0, 'mlp-221'], ['q2', false, 1, 0, 'causal-mask'], ['q3', true, 3, 0, 'softmax-by-hand'], ['q4', false, 1, 0, 'strided-conv'],
  ]);
  assert.match(check(id).blocking.join('\n'), /Model question q1 \(worth 10 points\) has 0 of the 3 variations it wants: write 3 more \(origin "variation", "varies": "q1"\), or `learn waive-variations/);

  // Three runs: q1 alone, then q2 and q4 together (the next is light), then q3 alone; a fourth waits.
  const [a, b, c, d] = ['r-a', 'r-b', 'r-c', 'r-d'].map((r) => begin(id, NOW, r));
  const qs = (x: typeof a) => (x.step as Variations).questions;
  assert.deepEqual([a, b, c].map((x) => qs(x).map((q) => [q.id, q.write])), [[['q1', 3]], [['q2', 1], ['q4', 1]], [['q3', 3]]]);
  assert.equal(d!.step.kind, 'wait');
  assert.deepEqual(readClaims(id).claims.map((cl) => [cl.runId, cl.step, cl.unit]), [['r-a', 'variations', ['q1']], ['r-b', 'variations', ['q2', 'q4']], ['r-c', 'variations', ['q3']]]);
  // What a run is handed: the question as asked (its item and its lines in the material), the minutes it may take, what it has.
  const q1 = qs(a)[0]!;
  assert.deepEqual([q1.heavy, q1.points, q1.minutes, q1.carrier!.slug, q1.carrier!.question, q1.has], [true, 10, { lo: 3, hi: 9 }, 'mlp-221', SOURCE_ITEMS[0]!.question, []]);
  assert.match(q1.text!, /Q1\. Backprop through a 2-2-1 MLP/);
  assert.deepEqual(qs(b).map((q) => q.minutes), [{ lo: 1, hi: 2 }, { lo: 1, hi: 2 }]);
  assert.match((a.step as Variations).say, /^Write 3 variations of this model question/);

  // What `varies` may say.
  assert.throws(() => saveItems(id, [VARY('v-x', 'q9', ['backprop'])], NOW), refusedWith(/Item "v-x", varies: q9 is not a model question\. Vary one of: q1, q2, q3, q4\./));
  assert.throws(() => saveItems(id, [ITEM('v-y', ['backprop'], 'easy', { varies: 'q1' })], NOW), refusedWith(/Item "v-y", varies: only an item of origin "variation" varies a model question\./));
  assert.throws(() => saveItems(id, [VARY('v-z', 'q1', ['backprop'], { carries: 'q1' })], NOW), refusedWith(/Item "v-z": a variation either carries a question it completes or varies a model question, not both\./));

  // r-a's three in: its claim goes. q3 cannot be varied: waived with why, r-c's goes.
  const v1 = [1, 2, 3].map((n) => VARY(`mlp-221-v${n}`, 'q1', ['backprop'], { minutes: 6, kind: 'Worked problem' }));
  assert.deepEqual(saveItems(id, v1, NOW).offPace, []);
  assert.deepEqual(readClaims(id).claims.map((cl) => cl.runId), ['r-b', 'r-c']);
  assert.throws(() => waiveVariations(id, 'q9', 'Not one.', NOW), refusedWith(/q9 is not a model question/));
  assert.deepEqual(learnCommand('waive-variations', ['--id', id, '--q', 'q3', '--why', 'A derivation: new numbers change nothing.'], NOW), { id, unvaried: [{ id: 'q3', why: 'A derivation: new numbers change nothing.' }] });
  assert.deepEqual(readClaims(id).claims.map((cl) => cl.runId), ['r-b']);
  assert.equal(check(id).models!.questions.some((q) => q.id === 'q3'), false);
  saveItems(id, [VARY('causal-mask-v1', 'q2', ['attention'], { kind: 'Multiple choice', minutes: 1 }), VARY('strided-conv-v1', 'q4', ['cnn'], { kind: 'Fill in the blank', minutes: 1 })], NOW);

  // Everything varied; the item that carries q1 says no minutes: fixed before the blind solves, with the range it must be in.
  const fix = stepNow(id) as Extract<Step, { kind: 'fix' }>;
  assert.deepEqual([fix.kind, fix.items, fix.problems], ['fix', ['mlp-221'], ['Item "mlp-221" (carries q1, 10 points) says no minutes; at the test\'s pace (60 minutes for 100 points) it is worth about 6: give "minutes" 3 to 9.']]);
  assert.deepEqual(fix.pace, [{ slug: 'mlp-221', title: SOURCE_ITEMS[0]!.title, model: 'q1', how: 'carries', points: 10, minutes: null, expected: 6, range: { lo: 3, hi: 9 } }]);
  assert.match(fix.say, /Items in "pace": give "minutes" in "range"/);
  // A model question the items vary stays a model question.
  assert.throws(() => recordModels(id, { q: 'q2,q3,q4', points: 'q2=2,q3=8,q4=2', none: false, why: 'Without q1.' }, NOW), refusedWith(/Item "mlp-221-v1" varies q1: keep q1 among the model questions/));
  saveItems(id, [{ ...SOURCE_ITEMS[0]!, minutes: 6 }], NOW);
  assert.equal(stepNow(id).kind, 'solve');
  solveAll(id);

  // The map's points come to more than the test's total: finish says so.
  const topics = DEFINITION().topics as { id: string; companies: string }[];
  const over = topics.map((t) => (t.id === 'backprop' ? { ...t, companies: 'Part B: 60 of 100 points (cover page).' } : t.id === 'attention' ? { ...t, companies: 'Part C: 50 of 100 points, an estimate.' } : t));
  saveDefinition(id, DEFINITION({ sources: [], topics: over }), NOW);
  const finish = stepNow(id) as Extract<Step, { kind: 'finish' }>;
  assert.deepEqual([finish.kind, finish.points], ['finish', { total: 100, mapped: 110 }]);
  assert.match(finish.say, /the topics' points in the map come to 110 of the test's 100/);
  assert.deepEqual(check(id).points, mappedPoints(cardOrRefuse(id)));
  saveDefinition(id, DEFINITION({ sources: [], topics: over.map((t) => (t.id === 'attention' ? { ...t, companies: 'Part C: 40 of 100 points, an estimate.' } : t)) }), NOW);
  assert.deepEqual(stepNow(id), { kind: 'finish', say: 'Everything `ready` needs is there: run `ready`. No handoff after it.' });
  assert.equal(markReady(id, NOW).status, 'ready');
});

test('heaviness: points decide once given (8 or more is heavy); the top tier decides only on a card with no pace', () => {
  const id = modelCard();
  saveItems(id, [...SOURCE_ITEMS, ...FILL], NOW);
  const heavy = () => check(id).models!.questions.map((q) => [q.id, q.points, q.heavy, q.want]);
  // No pace, no points: the carrier's main topic decides (q1 and q3 are backprop, the top tier).
  recordModels(id, { q: 'q1,q2,q3,q4', none: false, why: 'The practice exam.' }, NOW);
  assert.deepEqual(heavy(), [['q1', null, true, 3], ['q2', null, false, 1], ['q3', null, true, 3], ['q4', null, false, 1]]);
  // Points given: they decide, whatever the tier (a 2-point question in the top tier is light, a 10-point one outside it heavy).
  recordModels(id, { q: 'q1,q2,q3,q4', points: 'q1=2,q2=2,q3=2,q4=10', none: false, why: 'The practice exam.' }, NOW);
  assert.deepEqual(heavy(), [['q1', 2, false, 1], ['q2', 2, false, 1], ['q3', 2, false, 1], ['q4', 10, true, 3]]);
  // A pace with points missing (a card recorded before points were required): no tier guess, light until given.
  const card = cardOrRefuse(id);
  card.models = { ...card.models!, questions: card.models!.questions.map((q) => (q.id === 'q4' ? q : { id: q.id })) };
  card.pace = { minutes: 60, points: 100 };
  writeCard(card, NOW);
  assert.deepEqual(heavy(), [['q1', null, false, 1], ['q2', null, false, 1], ['q3', null, false, 1], ['q4', 10, true, 3]]);
  assert.match(check(id).blocking.join('\n'), /Model question q1 \(no points given yet\) has 0 of the 1 variation it wants/);
});

test('models --points without --q: points added to the models recorded, their variations and the runs at work kept; unknown ids and points above the total refused', () => {
  const id = modelCard();
  const cli = (...args: string[]) => learnCommand('models', ['--id', id, ...args], NOW) as { models: { questions: { id: string; points?: number }[]; pointsWhy?: string; at: string }; pace: unknown };
  // Nothing recorded yet: --points alone cannot record them.
  assert.throws(() => cli('--points', 'q1=10', '--why', 'From the cover page.'), refusedWith(/The model questions are not recorded yet: name them with --q, each with its points/));
  // Recorded with no pace (points then optional), with items and a variation of q1, and a run at work on q2's variations.
  recordModels(id, { q: 'q1,q2,q3,q4', points: 'q1=10', none: false, why: 'The final is variations of the practice exam.' }, NOW);
  const at = cardOrRefuse(id).models!.at;
  saveItems(id, [...SOURCE_ITEMS, ...FILL, VARY('mlp-221-v1', 'q1', ['backprop'], { minutes: 6 })], NOW);
  writeClaims(id, { version: 1, claims: [{ runId: 'r-v', step: 'variations', unit: ['q2'], at: NOW.toISOString(), until: later(LEASE_MS).toISOString() }], scheduled: [] });
  assert.equal(stepNow(id).kind, 'variations');

  let message = '';
  try { cli('--points', 'q9=2,q1=150,q2=x', '--pace', '60/100', '--override', 'x', '--why', 'From the cover page.'); } catch (e) { message = (e as Error).message; }
  assert.match(message, /^The model questions were refused\. Nothing was saved\. Fix these:/);
  for (const re of [
    /--points: q9 is not a model question of this card; points go to the ones recorded \(q1, q2, q3, q4\)\./,
    /--points: q1=150 is not a point value from 0 to the test's total \(100\)\./, /--points: "q2=x" is not like "q125=10"\./,
    /--override goes only with --none/,
    /so every model question needs its points; q3, q4 have none/,      // q2 is named, malformed: its own problem
  ]) assert.match(message, re);
  // A pace whose total is below points already recorded.
  assert.throws(() => cli('--pace', '6/8', '--points', 'q2=2,q3=2,q4=2', '--why', 'A quiz.'), refusedWith(/--points: q1 is recorded as worth 10 points, more than the test's total of 8: give it again/));
  assert.deepEqual([cardOrRefuse(id).models!.questions, cardOrRefuse(id).pace], [[{ id: 'q1', points: 10 }, { id: 'q2' }, { id: 'q3' }, { id: 'q4' }], undefined]);

  const out = cli('--points', 'q2=2,q3=8,q4=2', '--pace', '60/100', '--why', 'Cover table: Part A multiple choice 2 pts each (q2, q4); q3 is C4, 8 points.');
  assert.deepEqual([out.models.questions, out.pace, out.models.pointsWhy, out.models.at], [
    [{ id: 'q1', points: 10 }, { id: 'q2', points: 2 }, { id: 'q3', points: 8 }, { id: 'q4', points: 2 }], { minutes: 60, points: 100 },
    'Cover table: Part A multiple choice 2 pts each (q2, q4); q3 is C4, 8 points.', at,
  ]);
  // The variation stays, and so does the run at work on q2.
  assert.deepEqual([cardOrRefuse(id).items.filter((i) => i.varies).map((i) => i.slug), readClaims(id).claims.map((c) => [c.runId, c.unit])], [['mlp-221-v1'], [['r-v', ['q2']]]]);
  assert.deepEqual([check(id).models!.noPoints, check(id).models!.pointsWhy, stepNow(id).kind], [[], 'Cover table: Part A multiple choice 2 pts each (q2, q4); q3 is C4, 8 points.', 'variations']);
  // A correction of one: the others keep theirs.
  assert.deepEqual(cli('--points', 'q3=16', '--why', 'q3 is C3, 16 points.').models.questions.map((q) => q.points), [10, 2, 16, 2]);

  // A card that records none has nothing to give points to.
  const none = candidatesCard('Deep learning final', ['hw/hw1.md', 'lecture-5.md']);
  recordModels(none, { none: true, why: 'Lecture examples and homework.' }, NOW);
  assert.throws(() => learnCommand('models', ['--id', none, '--points', 'q1=2', '--why', 'Points.'], NOW), refusedWith(/the card records no model questions \(--none\)/));
});

test('a building card with a pace whose model questions lack points goes back to models, ahead of variations; the runs at work keep their claims; the step hands the questions and the lines that state points', () => {
  const id = modelCard();
  const b = begin(id, NOW);
  fs.appendFileSync(path.join(b.paths.sources, 'practice.md'), '\n## Cover page\nTime: 60 minutes. Total: 100 points.\n\n| Part | Format | Points |\n| :--- | :--- | :---: |\n| A | 2 multiple choice (2 pts each) | 4 |\n| C1 | Backprop | 10 |\n| C2 | Softmax | 8 |\n\nRead the question twice.\n');
  recordModels(id, { q: 'q1,q2,q3,q4', points: 'q1=10', none: false, why: 'The final is variations of the practice exam.' }, NOW);
  saveItems(id, [...SOURCE_ITEMS, ...FILL], NOW);
  // A card whose pace was recorded before points were required, at variations, a run at work on q1.
  const card = cardOrRefuse(id);
  card.pace = { minutes: 60, points: 100 };
  writeCard(card, NOW);
  writeClaims(id, { version: 1, claims: [{ runId: 'r-v', step: 'variations', unit: ['q1'], at: NOW.toISOString(), until: later(LEASE_MS).toISOString() }], scheduled: [] });

  assert.equal(stepNow(id).kind, 'models');
  const c = check(id);
  assert.deepEqual([c.step, c.models!.noPoints], ['models', ['q2', 'q3', 'q4']]);
  assert.match(c.blocking[0]!, /^3 model questions have no points, and the test's total is known \(100 points in 60 minutes\): q2, q3, q4\. Add them without recording the models again: `learn models --id deep-learning-final --points q2=2,q3=2,\.\.\. --why "<where the points come from>"` \(no --q; the models and their variations stay\)\./);
  // r-v keeps its claim, so the models run waits for it.
  const settled = settle(cardOrRefuse(id), readClaims(id), later(1000));
  assert.deepEqual([settled.claims.map((x) => x.runId), wanted(cardOrRefuse(id), settled)], [['r-v'], 0]);

  const run = begin(id, later(2000), 'r-points');
  const step = run.step as Extract<Step, { kind: 'models' }>;
  assert.deepEqual([step.kind, step.missing, step.files.map((f) => [f.path, f.questions.map((q) => q.id)]), step.evidence], ['models', ['q2', 'q3', 'q4'], [['sources/practice.md', ['q2', 'q3', 'q4']]], []]);
  assert.match(step.say, /^The model questions are recorded, but 3 of them have no points while the test's total is known \(100 points in 60 minutes\): q2, q3, q4\./);
  assert.match(step.say, /`learn models --id deep-learning-final --points q2=2,q3=2,\.\.\. --why "<where the points come from: stated, from a part's per-question points, or estimated>"`/);
  // The lines of the material that state points, the cover table whole (its separator row left out).
  assert.deepEqual(step.points, [{ path: 'sources/practice.md', lines: [
    'Q1. Backprop through a 2-2-1 MLP (10 points).', 'Q2. Which mask is causal? (2 points)', 'Time: 60 minutes. Total: 100 points.',
    '| Part | Format | Points |', '| A | 2 multiple choice (2 pts each) | 4 |', '| C1 | Backprop | 10 |', '| C2 | Softmax | 8 |',
  ] }]);
  assert.deepEqual(readClaims(id).claims.map((x) => [x.runId, x.step]), [['r-v', 'variations'], ['r-points', 'models']]);

  // Points added: back to variations, r-v's claim still held, q3 now heavy by its points.
  recordModels(id, { points: 'q2=2,q3=8,q4=2', none: false, why: 'The cover table: Part A 2 pts each; C2 8 points.' }, later(3000));
  assert.equal(stepNow(id).kind, 'variations');
  assert.deepEqual(check(id).models!.questions.map((q) => [q.id, q.heavy]), [['q1', true], ['q2', false], ['q3', true], ['q4', false]]);
  assert.ok(readClaims(id).claims.some((x) => x.runId === 'r-v'));
});

test('pace: an item of a model question takes about its share of the test\'s time; none checked without a pace', () => {
  const pace = { minutes: 60, points: 100 };
  assert.deepEqual(paceRange(pace, 2), { expected: 1.2, lo: 1, hi: 2 });
  assert.deepEqual(paceRange(pace, 16), { expected: 9.6, lo: 4, hi: 15 });
  assert.deepEqual(paceRange(pace, 1), { expected: 0.6, lo: 1, hi: 1 });
  const id = modelCard();
  recordModels(id, { q: 'q1,q2', points: 'q1=10,q2=2', none: false, why: 'The practice exam.' }, NOW);
  const slow = SOURCE_ITEMS.map((i) => ({ ...i, minutes: 30 }));
  assert.deepEqual(saveItems(id, [...slow, ITEM('slow-new', ['cnn'], 'easy', { minutes: 30 })], NOW).offPace, []);   // no pace known: no check
  recordModels(id, { q: 'q1,q2', points: 'q1=10,q2=2', pace: '60/100', none: false, why: 'The practice exam, 60 minutes for 100 points.' }, NOW);
  assert.deepEqual(check(id).offPace, [
    'Item "mlp-221" (carries q1, 10 points) says 30 minutes; at the test\'s pace (60 minutes for 100 points) it is worth about 6: give "minutes" 3 to 9.',
    'Item "causal-mask" (carries q2, 2 points) says 30 minutes; at the test\'s pace (60 minutes for 100 points) it is worth about 1.2: give "minutes" 1 to 2.',
  ]);
  assert.match(readyProblemsOf(id), /Item "causal-mask" \(carries q2, 2 points\) says 30 minutes/);
});
const readyProblemsOf = (id: string) => check(id).blocking.join('\n');

test('reopen: a ready card goes back to building by hand, keeps its items, and continue launches its next run', async () => {
  const card = builtCard();
  assert.throws(() => learnCommand('reopen', ['--id', card.id], NOW), refusedWith(/^Usage: learn reopen --id <id> --why/));
  assert.throws(() => reopenCard(card.id, 'x', NOW), refusedWith(/Say why in 3 to 200 characters/));
  const out = learnCommand('reopen', ['--id', card.id, '--why', 'Add the model questions and their variations.'], NOW) as { status: string; items: number; step: string };
  assert.deepEqual([out.status, out.items, out.step], ['building', 12, 'finish']);
  const reopened = cardOrRefuse(card.id);
  assert.deepEqual([reopened.reopened, reopened.progress.at(-1)!.note], [{ at: NOW.toISOString(), why: 'Add the model questions and their variations.' }, 'Reopened: Add the model questions and their variations.']);
  assert.deepEqual([isStale(reopened, NOW), summaryOf(reopened, NOW).stale], [true, true]);   // the page offers to continue it
  assert.throws(() => reopenCard(card.id, 'Again, please.', NOW), refusedWith(/is building, not ready: only a ready card is reopened/));

  const calls: string[][] = [];
  setLaunchRunner(async (args) => { calls.push(args); return ''; });
  delete process.env.LEARN_BUILD_DISABLED;
  try {
    const res = await cardPOST(req('/x', { action: 'continue' }), card.id);
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    const after = cardOrRefuse(card.id);
    assert.deepEqual([after.status, after.reopened, isStale(after, NOW), after.items.length], ['building', undefined, false, 12]);
    // A run begins on it: the build goes on to ready.
    assert.equal(begin(card.id, NOW).step.kind, 'finish');
    assert.equal(markReady(card.id, NOW).status, 'ready');
  } finally {
    setLaunchRunner(null);
  }
});

// ---- Form: unfilled template slots, and lettered parts on a light exam question.

test('slots: <<name>> anywhere, {name} / {{name}} / ${name} outside math and code; nothing LaTeX is flagged', () => {
  // LaTeX-heavy text with no slot in it.
  for (const clean of [
    'Compute $\\frac{a}{b} + x^{2} + \\mathbf{W}_{ij}$ and $\\sum_{k=1}^{n} e^{-z_k}$.',
    '$$\n\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix} {n \\choose k}\n$$',
    'The set $\\left\\{ x \\mid x > 0 \\right\\}$ and $\\{a, b\\}$, with $\\mathbf{{W}}$ and $\\text{softmax}({z})$.',
    'Inline groups: ${n}^2$, ${x}$, ${n} \\cdot 2$ and $\\operatorname{diag}(\\mathbf{v})$.',
    'LaTeX left outside math: \\frac{a}{b}, e^{-x}, x_{t}, \\mathrm{ReLU}{x}, \\{x\\} and money \\$5.',
    'Code spans are code: `f"{x:.2f}"` and `{{ name }}` and `${y}`.',
    'A set {1, 2, 3}, a dict {"a": 1}, an empty {} and {x + y}.',
  ]) assert.deepEqual(slotsIn(clean), [], clean);
  // A listing is code: braces are its own; only <<name>> is a slot there.
  assert.deepEqual(slotsIn('d = {k: v for k, v in x}\nprint(f"{d}")\ns = "{{name}}"', true), []);
  assert.deepEqual(slotsIn('n = <<n>>', true), ['<<n>>']);
  // The slots the first variations shipped, and the leftovers of other template styles.
  assert.deepEqual(slotsIn('For a sequence of <<m>> keys where <<k>> positions (from 1 to <<m>>) are zeroed'), ['<<m>>', '<<k>>']);
  assert.deepEqual(slotsIn('Scores $S = [<<s1>>, <<s2>>, <<s3>>]$ and $V = << v_1 >>$'), ['<<s1>>', '<<s2>>', '<<s3>>', '<< v_1 >>']);
  assert.deepEqual(slotsIn('The output is {out_size} pixels; weights {g.W1}, {v[0]} and {x:.2f}, {name!r}.'), ['{out_size}', '{g.W1}', '{v[0]}', '{x:.2f}', '{name!r}']);
  assert.deepEqual(slotsIn('There are {{count}} items.'), ['{{count}}']);
  assert.deepEqual(slotsIn('Sizes ${a} and ${b} here.'), ['{b}', '${a}']);
});

test('parts: lettered lines are parts, bulleted ones options, lettered blanks blanks; a choice question with unbulleted options keeps them', () => {
  const q = (...texts: string[]) => texts.map(text);
  const mc = (question: ReturnType<typeof q>) => partsOf({ kind: 'Multiple choice', question: question as never });
  const fill = (question: ReturnType<typeof q>) => partsOf({ kind: 'Fill in the blank', question: question as never });
  const options = '- (a) 4608\n- (b) 4640\n- (c) 544\n- (d) 4624';
  // The first variations' shape: bulleted options, then parts in blocks of their own.
  assert.deepEqual(mc(q(`How many parameters?\n${options}`, 'Solve the following:', '(a) Identify the correct option.', '(b) State the formula.', '(c) Compute the count.', '(d) Explain the wrong options.')), ['a', 'b', 'c', 'd']);
  // As the test asks it: options only, bulleted or not, in either case.
  assert.deepEqual(mc(q(`How many parameters?\n${options}`)), []);
  assert.deepEqual(mc(q('How many parameters?\n(a) 4608\n(b) 4640\n(c) 544\n(d) 4624')), []);
  assert.deepEqual(mc(q('How many parameters?\nA) 4608\nB) 4640\nC) 544')), []);
  assert.deepEqual(mc(q('How many parameters?\n1. (a) 4608\n2. (b) 4640')), []);
  // Unbulleted options and then parts: the second run is parts.
  assert.deepEqual(mc(q('How many?\n(a) 4608\n(b) 4640', '(a) Pick one.\n(b) Prove it.')), ['a', 'b']);
  // A fill-in: its parts are parts, its lettered blanks are blanks; parts written inline or one alone are no list.
  assert.deepEqual(fill(q('A 3x3 conv, stride 2, on 32x32.', '(a) Determine the output shape.', '(b) Compute the weights.', '**(c)** Compute the biases.')), ['a', 'b', 'c']);
  assert.deepEqual(fill(q('A 3x3 conv, stride 2, on 32x32.\n(a) The output is ____ by ____.\n(b) It has $\\underline{\\hspace{1cm}}$ weights.')), []);
  assert.deepEqual(fill(q('Find (a) $V_A$; (b) $i_3$; (c) the power.')), []);
  assert.deepEqual(fill(q('(a) The only part.')), []);
  assert.deepEqual(partsOf({ kind: 'Worked problem', question: q('Part (a): forward.\nPart (b): backward.') as never }), ['a', 'b']);
});

// The shapes of the live card's first build: a 2-point multiple choice whose extra parts the fix took out of the
// question and left in the answer, and fill-ins whose answers worked parts beyond their blanks.
const XOR_Q = 'A 2-layer network with 2 hidden units, $h = \\sigma(W_1 x + b_1)$, $y = W_2 h + b_2$. Which activation fails XOR whatever the weights?\n- (a) $\\sigma(z) = \\max(0, z)$ (ReLU)\n- (b) $\\sigma(z) = \\alpha z + \\beta$ (affine activation)\n- (c) $\\sigma(z) = \\frac{1}{1 + e^{-z}}$ (logistic sigmoid)\n- (d) $\\sigma(z) = \\tanh(z)$';
const XOR_PARTED = [
  '**Answer.** (a) (b) $\\sigma(z) = \\alpha z + \\beta$ (affine activation). (b) $W_{eff} = \\alpha W_2 W_1$. (c) Weights $W_1 = [[20, 20], [20, 20]]$ yield outputs $\\approx 0$ and $\\approx 1$. (d) Polynomial activations fail universal approximation.',
  '**(a) Correct Option:**',
  '**(b) $\\sigma(z) = \\alpha z + \\beta$ with non-zero scalar $\\alpha$** is an affine function, which cannot solve XOR.',
  '**(b) Proof of Affine Activation Collapse:**',
  'Substituting $h$ gives $y = W_{eff} x + b_{eff}$: one straight line.',
  '**(c) Explicit Working Sigmoid Network for XOR:**',
  'Unit 1 computes OR, unit 2 AND.',
  '**(d) Universal Approximation Theorem Requirement:**',
  'A polynomial of degree $k$ ...',
].join('\n');
const XOR_ONE = [
  '**Answer.** (b) $\\sigma(z) = \\alpha z + \\beta$: an affine activation fails XOR for every choice of weights.',
  '**(b) $\\sigma(z) = \\alpha z + \\beta$ (affine activation)** is the correct option.',
  'With $\\sigma(z) = \\alpha z + \\beta$ the network is $y = W_{eff} x + b_{eff}$, a straight line, and XOR is not linearly separable. (a), (c) and (d) are nonlinear: a 2-unit hidden layer of any of them separates XOR.',
  '',
  '**Common wrong answers.**',
  '- (a): ReLU is piecewise linear, but not linear: $\\max(0, z)$ bends at 0.',
  '- (d): $\\tanh$ is a rescaled sigmoid.',
].join('\n');

test('answer parts: an answer may not label or work parts its question does not pose; a choice names its option once, a fill-in lists its blanks, a parted question keeps its parts', () => {
  const q = (t: string) => [text(t)] as never;
  const of = (kind: string, question: string, answer: string) => answerPartsOf({ kind, question: q(question), answer: q(answer) });
  const mc = (answer: string) => of('Multiple choice', XOR_Q, answer);
  // Clause-opening labels of the summary line, and part headings.
  assert.deepEqual(summaryLabels('**Answer.** (a) (b) $\\sigma(z) = z$. (b) $W = 2$; (c) $3$. (d) none'), ['a', 'b', 'b', 'c', 'd']);
  assert.deepEqual(summaryLabels('**Answer.** (c), not (a) or (b): it sums to 1.'), ['c']);
  assert.deepEqual(summaryLabels('**Answer.** (b) sums to less than 1, because (a) renormalizes.'), ['b']);
  assert.deepEqual(summaryLabels('Answer: (b) 4640, unlike $f(a)$ and (c).'), ['b']);
  assert.deepEqual(headingOf('**(b) Proof of Affine Activation Collapse:**'), { letter: 'b', title: 'Proof of Affine Activation Collapse' });
  assert.deepEqual(headingOf('**(c) Explicit Working Sigmoid Network**'), { letter: 'c', title: 'Explicit Working Sigmoid Network' });
  assert.deepEqual(headingOf('### (d) Universal approximation'), { letter: 'd', title: 'Universal approximation' });
  assert.deepEqual(headingOf('**(a)** Tensor shapes:'), { letter: 'a', title: 'Tensor shapes' });
  assert.equal(headingOf('**(b) sums to less than 1** is the correct statement.'), null);
  assert.equal(headingOf('**(b) $W_{eff} = \\alpha W_2 W_1$** is an affine map, so it fails.'), null);
  assert.equal(headingOf('- **(a) ReLU:**'), null);
  assert.equal(headingOf('(b) The output is $8 \\times 8$ because the stride halves it.'), null);

  // A multiple choice: the parted answer is flagged; one that names its option once, then reasons in prose, is not.
  assert.equal(mc(XOR_PARTED)!.found, '(a), (b), (c) and (d), on a question of one task (a multiple choice: its answer names one option)');
  assert.equal(mc(XOR_ONE), null);
  assert.equal(mc('**Answer.** (b) sums to less than 1.\n**(b) sums to less than 1**\nThe masked mass is removed without renormalizing; (a) would hold only after renormalizing.'), null);
  assert.equal(mc('**Answer.** (c), not (a) or (b).\nWhy: ...'), null);
  // Headings alone, with no summary labels, and a summary of parts alone, are each enough.
  assert.ok(mc('**Answer.** (b).\n**(a) Correct option:**\nIt is (b).\n**(b) Proof:**\nAffine maps compose.'));
  assert.ok(mc('**Answer.** (a) (b) affine. (b) $W = W_2 W_1$.'));
  // A single task with no options: headings of parts it does not have.
  assert.ok(of('Worked problem', 'Why does attention scale by $\\sqrt{d}$?', '**Answer.** To keep the logits at unit variance.\n**(a) Variance of a dot product:**\n$d$ terms.\n**(b) Softmax saturation:**\nLarge logits.'));
  assert.equal(of('Worked problem', 'Why does attention scale by $\\sqrt{d}$?', '**Answer.** To keep the logits at unit variance.\n**Variance of a dot product.** $d$ terms of variance 1.'), null);

  // A fill-in: its blanks' values in order, labelled or not, one per blank or one per line of blanks.
  const temp = 'For logits $z = [4, 0, 0]$:\n- $\\text{softmax}(z / 2) =$ `_____`\n- As $T \\to 0^+$, $\\text{softmax}(z / T) \\to$ `_____`\n- As $T \\to \\infty$, $\\text{softmax}(z / T) \\to$ `_____`';
  assert.equal(of('Fill-in-the-blank', temp, '**Answer.** $[7/9, 1/9, 1/9]$; $[1, 0, 0]$; $[1/3, 1/3, 1/3]$.\nWith $e^2 \\approx 7$ ...'), null);
  assert.equal(of('Fill-in-the-blank', temp, '**Answer.** (a) $[7/9, 1/9, 1/9]$. (b) $[1, 0, 0]$. (c) $[1/3, 1/3, 1/3]$.\n**(a) Evaluation of softmax(z/2):**\n...\n**(b) Cold limit:**\n...\n**(c) Hot limit:**\n...'), null);
  assert.equal(of('Fill-in-the-blank', temp, '**Answer.** (a) $[7/9, 1/9, 1/9]$. (b) $[1, 0, 0]$. (c) $[1/3, 1/3, 1/3]$. (d) $T \\to 0$ is greedy decoding.\n**(d) Temperature in generative language models:**\n...')!.found, 'labels (a) to (d), on a question of 3 blanks');
  // Five blanks on two lines: labels per line (2) or per blank (5) are fine, three are a part too many.
  const ssl = 'Name three self-supervised pretext tasks for images and two for text:\n- Images: `_____`, `_____`, `_____`\n- Text: `_____`, `_____`';
  assert.equal(of('Fill-in-the-blank', ssl, '**Answer.** (a) Images: contrastive, MAE, rotation. (b) Text: MLM, next-token.'), null);
  assert.equal(of('Fill-in-the-blank', ssl, '**Answer.** (a) Images: contrastive, MAE, rotation. (b) Text: MLM, next-token.\n**(c) Transferability to downstream tasks:**\n...')!.found, 'labels (a) to (c), on a question of 5 blanks on 2 lines');
  // One blank in LaTeX: the steps that fill it are no parts; labelled ones are.
  assert.ok(of('Fill-in-the-blank', 'The output size is $\\underline{\\hspace{1cm}}$.', '**Answer.** (a) $8 \\times 8$. (b) $\\lfloor 14/2 \\rfloor + 1 = 8$. (c) With $P = 0$: $7 \\times 7$.'));
  assert.equal(of('Fill-in-the-blank', 'The output size is $\\underline{\\hspace{1cm}}$.', '**Answer.** $8 \\times 8$.\n$\\lfloor (15 - 3 + 2)/2 \\rfloor + 1 = 8$.'), null);

  // A question with parts: labels up to its last part, and none past it.
  const parted = 'A 2-2-1 MLP with ReLU.\n(a) Forward pass.\n(b) Backward pass.\n(c) One SGD step.';
  const worked = '**Answer.** (a) $y = 3$. (b) $\\partial L / \\partial W_1 = 2$. (c) $W_1 = 0.8$.\n**(a) Forward:**\n...\n**(b) Backward:**\n...\n**(c) Update:**\n...';
  assert.equal(of('Worked problem', parted, worked), null);
  assert.equal(of('Worked problem', parted, `${worked}\n**(d) Why ReLU:**\n...`)!.found, "(d), past the question's last part (c)");
  // Parts written inline count; a heavy multiple choice keeps the parts its question poses.
  assert.equal(of('Worked problem', 'Find (a) $V_A$; (b) $i_3$; (c) the power.', '**Answer.** (a) 4 V. (b) 2 A. (c) 8 W.'), null);
  assert.equal(of('Multiple choice', `${XOR_Q}\n\nSolve the following:\n(a) Identify the correct option.\n(b) Prove it.\n(c) Give a working network.\n(d) Explain universal approximation.`, XOR_PARTED), null);
  // Labels in math or code are no labels: $f(a)$, `x(b)`.
  assert.equal(mc('**Answer.** (b) since $f(a) + f(b) \\ne f(a + b)$ and `g(c)` is linear.'), null);
});

/** A card at the models step with q2 (a multiple choice) worth 2 points and q1 (a hand calculation) worth 10. */
const PARTED = (slug: string, over: Record<string, unknown> = {}) => ITEM(slug, ['attention'], 'easy', {
  kind: 'Multiple choice', minutes: 1,
  question: [text('Which mask is causal?\n- (a) upper\n- (b) lower'), text('(a) Identify the correct option.'), text('(b) Prove it for $n = 3$.')],
  ...over,
});

test('form: items with a slot, or lettered parts on a light model question, are refused; heavy ones keep their parts; a card that gains points blocks and the fix step lists them with the model question', () => {
  const id = modelCard();
  recordModels(id, { q: 'q1,q2,q3,q4', points: 'q1=10,q2=2,q3=8,q4=2', none: false, why: 'The practice exam: Q1 10 points, Q2 2.' }, NOW);
  let message = '';
  try {
    saveItems(id, [
      PARTED('causal-mask-v1', { origin: 'variation', varies: 'q2' }),
      ITEM('slotted', ['cnn'], 'easy', { question: [text('For a sequence of <<m>> keys, how many scores?')] }),
    ], NOW);
  } catch (e) { message = (e as Error).message; }
  assert.match(message, /^The items were refused\. Nothing was saved\./);
  assert.match(message, /Item "causal-mask-v1" \(varies q2, 2 points\) poses lettered parts \(a\) to \(b\) in its question; a question worth under 8 points is one task on the test\. Pose it as the test does \(a multiple choice asks him to pick one option\), with the same parts as the model question and no more\. Move the derivations, the checks and why the other options are wrong to the answer \(the worked solution\) and the post\./);
  assert.match(message, /Item "slotted" has an unfilled template slot in its question: <<m>>\. Fill every value from the code that computed it/);
  // A heavy model question (10 points) keeps the parts its original has; an item of no model question is not held to it.
  saveItems(id, [ITEM('mlp-221-v1', ['backprop'], 'medium', { origin: 'variation', varies: 'q1', question: [text('A 2-2-1 MLP.'), text('(a) Forward.\n(b) Backward.\n(c) Update.')] }), PARTED('free-practice')], NOW);

  // Recorded before the points were known: saved; once q2 has points the card blocks and the fix step lists it.
  const late = modelCard();
  recordModels(late, { q: 'q1,q2,q3,q4', none: false, why: 'The practice exam.' }, NOW);
  saveItems(late, [...SOURCE_ITEMS.map((i) => (i.slug === 'causal-mask' ? PARTED('causal-mask', { origin: 'source', carries: 'q2' }) : i)), ...FILL], NOW);
  for (const q of ['q1', 'q2', 'q3', 'q4']) waiveVariations(late, q, 'Not varied in this test.', NOW);
  recordModels(late, { points: 'q1=10,q2=2,q3=8,q4=2', none: false, why: 'The cover table.' }, NOW);
  assert.match(check(late).blocking.join('\n'), /Item "causal-mask" \(carries q2, 2 points\) poses lettered parts \(a\) to \(b\)/);
  assert.deepEqual(check(late).form.map((f) => [f.slug, f.kind, f.found]), [['causal-mask', 'parts', '(a) to (b)']]);
  // Fixed before any solve (the solves leave it out until it is rewritten): the fix step comes first.
  assert.equal(toSolve(cardOrRefuse(late)).some((i) => i.slug === 'causal-mask'), false);
  const fix = stepNow(late, true) as Extract<Step, { kind: 'fix' }>;
  assert.equal(fix.kind, 'fix');
  assert.match(fix.say, /Items in "format" with lettered parts: rewrite each question as the test poses its model question/);
  assert.equal(fix.format.length, 1);
  const f = fix.format[0]!;
  assert.deepEqual([f.slug, f.kind, f.model!.id, f.model!.points, f.model!.path, f.model!.where, f.model!.what], ['causal-mask', 'Multiple choice', 'q2', 2, 'sources/practice.md', 'Q2', 'Which mask is causal.']);
  assert.match(f.model!.text!, /Q2\. Which mask is causal\? \(2 points\)/);   // the model question as the material has it
  assert.match(f.problem, /poses lettered parts/);
  // Rewritten as the test asks it: then every item is solved, it among them, and the card can finish.
  saveItems(late, [PARTED('causal-mask', { origin: 'source', carries: 'q2', question: [text('Which mask is causal?\n- (a) upper\n- (b) lower')] })], NOW);
  assert.deepEqual([stepNow(late).kind, toSolve(cardOrRefuse(late)).some((i) => i.slug === 'causal-mask')], ['solve', true]);
  solveAll(late);
  assert.equal(stepNow(late).kind, 'finish');
});

test('answer parts: items refuses them, check blocks, the fix step hands over the answer to rewrite, and the blind solve skips the item until it is rewritten', () => {
  const id = modelCard();
  recordModels(id, { q: 'q1,q2,q3,q4', points: 'q1=10,q2=2,q3=8,q4=2', none: false, why: 'The practice exam: Q1 10 points, Q2 2.' }, NOW);
  const xor = (answer: string, over: Record<string, unknown> = {}) => ITEM('causal-mask', ['attention'], 'easy', { origin: 'source', carries: 'q2', kind: 'Multiple choice', minutes: 1, question: [text(XOR_Q)], answer: [text(answer)], ...over });
  assert.throws(() => saveItems(id, [xor(XOR_PARTED)], NOW), refusedWith(/Item "causal-mask" has an answer that labels or works parts its question does not pose: \(a\), \(b\), \(c\) and \(d\), on a question of one task \(a multiple choice: its answer names one option\)\. An answer answers what is asked: rewrite the answer to give first the option it chose \(its letter and words\), once, then the worked reasoning as prose under it \(why it is right, and why each other option is wrong\), with no part labels or part headings for parts the question does not have\..*solved again blind after the edit\./));
  // Not only light items: a heavy one's answer may not work a part past its question's last.
  assert.throws(() => saveItems(id, [ITEM('mlp-221-v1', ['backprop'], 'medium', { origin: 'variation', varies: 'q1', question: [text('A 2-2-1 MLP.\n(a) Forward.\n(b) Backward.')], answer: [text('**Answer.** (a) 3. (b) 2. (c) 0.8.')] })], NOW), refusedWith(/Item "mlp-221-v1" has an answer that labels or works parts its question does not pose: \(c\), past the question's last part \(b\)\. An answer answers what is asked: rewrite the answer to give first an answer to each of its parts \(a\) to \(b\) and to no other,/));

  // A card built before the check, its item solved and agreed: it blocks, goes back to the fix step, and is not solved as it is.
  const late = modelCard();
  recordModels(late, { q: 'q1,q2,q3,q4', none: false, why: 'The practice exam.' }, NOW);
  saveItems(late, [...SOURCE_ITEMS.map((i) => (i.slug === 'causal-mask' ? xor(XOR_ONE) : i)), ...FILL], NOW);
  for (const q of ['q1', 'q2', 'q3', 'q4']) waiveVariations(late, q, 'Not varied in this test.', NOW);
  recordModels(late, { points: 'q1=10,q2=2,q3=8,q4=2', none: false, why: 'The cover table.' }, NOW);
  solveAll(late);
  assert.equal(stepNow(late).kind, 'finish');
  const card = cardOrRefuse(late);
  card.items = card.items.map((i) => (i.slug === 'causal-mask' ? { ...i, answer: [text(XOR_PARTED)] as never, solved: { sig: itemSig({ question: i.question, answer: [text(XOR_PARTED)] as never }), answer: '(b)', verdict: 'agree' as const, at: NOW.toISOString() } } : i));
  writeCard(card, NOW);
  const report = check(late);
  assert.deepEqual(report.form.map((f) => [f.slug, f.kind, f.where]), [['causal-mask', 'answer-parts', 'answer']]);
  assert.equal(report.canBeReady, false);
  assert.match(report.blocking.join('\n'), /Item "causal-mask" has an answer that labels or works parts its question does not pose/);
  assert.equal(toSolve(cardOrRefuse(late)).some((i) => i.slug === 'causal-mask'), false);
  const fix = stepNow(late, true) as Extract<Step, { kind: 'fix' }>;
  assert.deepEqual([fix.kind, fix.items], ['fix', ['causal-mask']]);
  assert.deepEqual(fix.format.map((f) => [f.slug, f.model?.id, (f.answer as { text: string }[] | undefined)?.[0]?.text]), [['causal-mask', 'q2', XOR_PARTED]]);
  assert.match(fix.say, /Items in "format" with an "answer": the answer labels or works parts the question does not pose; rewrite the answer to answer exactly what the question asks/);
  // A new blind solve of it is refused until it is rewritten (a run that has it from before skips it).
  const rec = cardOrRefuse(late);
  rec.items = rec.items.map((i) => (i.slug === 'causal-mask' ? { ...i, solved: undefined } : i));
  writeCard(rec, NOW);
  assert.throws(() => learnCommand('solved', ['--id', late, '--slug', 'causal-mask', '--answer', '(b)'], NOW), refusedWith(/Item "causal-mask" has a form problem the fix step rewrites first \(answer-parts\); it is solved after that\. Skip it/));
  // Rewritten to answer what is asked: solved again blind, then the card can finish.
  saveItems(late, [xor(XOR_ONE)], NOW);
  assert.deepEqual([stepNow(late).kind, toSolve(cardOrRefuse(late)).map((i) => i.slug)], ['solve', ['causal-mask']]);
  const shown = learnCommand('solved', ['--id', late, '--slug', 'causal-mask', '--answer', '(b)'], NOW) as { itemAnswer: string; next: string };
  assert.equal(shown.itemAnswer, XOR_ONE);
  assert.match(shown.next, /Read the item's whole answer \("itemAnswer"\), not only its first line\..*--agree\` only when its final answer is yours .* and every number and claim in its working is right/);
  learnCommand('solved', ['--id', late, '--slug', 'causal-mask', '--agree'], NOW);
  assert.equal(stepNow(late).kind, 'finish');
});

test('solve: the item\'s answer shown to compare is whole, cut at 4000 characters', () => {
  const long = Array.from({ length: 120 }, (_, k) => `Step ${k}: $x_{${k}} = ${k * k}$, checked twice by code.`).join('\n');
  const shown = answerText({ answer: [text('**Answer.** $x = 3$.'), text(long), { kind: 'table', head: ['k', 'x'], rows: [['1', '1']] }] as never });
  assert.ok(shown.length <= SOLVE_LIMITS.shown && shown.length > 3500);
  assert.match(shown, /^\*\*Answer\.\*\* \$x = 3\$\.\n\nStep 0:/);
  assert.match(shown, /… \(cut here; the whole answer is in "answer"\)$/);
  assert.equal(answerText({ answer: [text('One line.'), text('Two.')] as never }), 'One line.\n\nTwo.');
});

// ---- The blind solve.

type Solve = Extract<Step, { kind: 'solve' }>;

test('solve: after the variations, eight items a run as questions only; the answer is recorded before the item\'s is shown, then agree or disagree', () => {
  const { id } = begun();
  saveItems(id, [...ITEMS, ITEM('extra-a', ['cnn']), ITEM('extra-b', ['attention'], 'hard', { kind: 'Essay', question: [text('Why does attention scale by $\\sqrt{d}$? Argue it.')] })], NOW);
  // No models on this card: past the topics it is the solve step, the items in batches of eight.
  assert.equal(stepNow(id).kind, 'solve');
  const [a, b, c] = ['r-s1', 'r-s2', 'r-s3'].map((r) => begin(id, NOW, r));
  const items = (x: typeof a) => (x!.step as Solve).items;
  assert.deepEqual([items(a).length, items(b).length, c!.step.kind], [8, 6, 'wait']);
  assert.deepEqual(readClaims(id).claims.map((cl) => [cl.runId, cl.step, cl.unit.length]), [['r-s1', 'solve', 8], ['r-s2', 'solve', 6]]);
  // Questions only: no answer, no post, anywhere in what begin hands the run.
  assert.deepEqual(Object.keys(items(a)[0]!).sort(), ['kind', 'minutes', 'question', 'slug', 'title']);
  assert.equal(JSON.stringify(a).includes('tfrac14'), false);
  assert.equal(JSON.stringify(a).includes('Start from the definition'), false);
  assert.match((a!.step as Solve).say, /^Solve these 8 items blind, from the question alone/);

  const solved = (slug: string, ...args: string[]) => learnCommand('solved', ['--id', id, '--slug', slug, '--run', 'r-s1', ...args], NOW) as { solved: { verdict?: string; answer?: string }; itemAnswer?: string; left: number };
  // The verdict waits for an answer of its own.
  assert.throws(() => solved('matrix-shapes', '--agree'), refusedWith(/Record your own final answer first, before you see the item's/));
  assert.throws(() => solved('matrix-shapes', '--answer', '1/4', '--agree'), refusedWith(/Give exactly one of --answer, --agree, --disagree, --not-checkable, --item-right/));
  assert.throws(() => solved('matrix-shapes', '--answer'), refusedWith(/^Usage: learn solved/));
  assert.throws(() => solved('nope', '--answer', '1/4'), refusedWith(/There is no item "nope"/));
  const first = solved('matrix-shapes', '--answer', '$\\frac14$');
  // The item's whole answer to compare, every block of it (a table as rows), not its first line only.
  assert.deepEqual([first.solved.answer, first.solved.verdict, first.itemAnswer], ['$\\frac14$', undefined, '$$\\sigma\'(x) = \\sigma(x)(1-\\sigma(x)) = \\tfrac14$$\n\nx | value\n0 | $1/4$']);
  assert.equal(solveState(cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!), 'pending');
  assert.equal(solved('matrix-shapes', '--agree').solved.verdict, 'agree');
  assert.throws(() => solved('matrix-shapes', '--answer', 'again'), refusedWith(/already solved against its question and answer as they are \(agree\)/));
  // The run's other seven: one disagrees (too short a reason first), one has nothing to check, the rest agree.
  const mine = items(a).map((i) => i.slug);
  solved(mine[1]!, '--answer', '1/2');
  assert.throws(() => solved(mine[1]!, '--disagree', 'wrong'), refusedWith(/--disagree: say in 10 to 1000 characters/));
  solved(mine[1]!, '--disagree', 'I get 1/2: the item multiplies by sigma(0) twice.');
  for (const s of mine.slice(2)) { solved(s, '--answer', '1/4'); solved(s, '--agree'); }
  // Its unit done, r-s1's claim goes; r-s2's stays.
  assert.deepEqual(readClaims(id).claims.map((cl) => cl.runId), ['r-s2']);
  solved('extra-b', '--not-checkable', 'An argument in words; there is no single result to compare.');
  const rest = items(b).map((i) => i.slug).filter((s) => s !== 'extra-b');
  for (const s of rest) { solved(s, '--answer', '1/4'); solved(s, '--agree'); }
  assert.deepEqual(readClaims(id).claims, []);

  // The disagreement blocks ready and goes to the fix step with both answers.
  const report = check(id);
  assert.deepEqual([report.step, report.canBeReady, report.solve.agree, report.solve.disagree, report.solve.notCheckable, report.solve.toSolve], ['fix', false, 12, 1, 1, 0]);
  assert.match(report.blocking.join('\n'), new RegExp(`Item "${mine[1]}": a blind solve disagrees with its answer\\. The solver's answer: "1/2"; where it says the item goes wrong: "I get 1/2: the item multiplies by sigma\\(0\\) twice\\."`));
  assert.throws(() => markReady(id, NOW), refusedWith(/a blind solve disagrees with its answer/));
  const fix = stepNow(id) as Extract<Step, { kind: 'fix' }>;
  assert.deepEqual(fix.disagreements.map((d) => [d.slug, d.solver]), [[mine[1], { answer: '1/2', why: 'I get 1/2: the item multiplies by sigma(0) twice.' }]]);
  assert.match(fix.say, /Items in "disagreements": work each out again from its givens/);
  // The item is right after all: said so, with why; the disagreement is kept beside it.
  assert.throws(() => solved('matrix-shapes', '--item-right', 'It is right, worked out again.'), refusedWith(/has no disagreement to answer/));
  const right = learnCommand('solved', ['--id', id, '--slug', mine[1]!, '--item-right', "sigma'(0) = sigma(0)(1 - sigma(0)) = 1/4; the solver dropped the (1 - sigma) factor."], NOW) as { solved: { verdict: string; disagreed: unknown } };
  assert.deepEqual([right.solved.verdict, right.solved.disagreed], ['item-right', { answer: '1/2', why: 'I get 1/2: the item multiplies by sigma(0) twice.' }]);
  assert.equal(stepNow(id).kind, 'finish');

  // An item saved again: unchanged in its question and answer it stays solved (its words may change); a new answer is solved again.
  const item = cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!;
  const asGiven = { ...item };
  delete asGiven.solved;
  saveItems(id, [{ ...asGiven, title: 'Matrix shapes, reworded', solved: { sig: 'forged', verdict: 'agree', at: NOW.toISOString() } }], NOW);
  assert.equal(solveState(cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!), 'closed');
  saveItems(id, [{ ...asGiven, answer: [text('$\\frac{1}{4}$, worked differently.')] }], NOW);
  assert.equal(cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!.solved, undefined);
  assert.deepEqual([stepNow(id).kind, (stepNow(id) as Solve).items.map((i) => i.slug)], ['solve', ['matrix-shapes']]);
  // A new item cannot bring a solve of its own.
  saveItems(id, [{ ...ITEM('forged', ['cnn']), solved: { sig: itemSig(ITEM('forged', ['cnn']) as never), answer: 'x', verdict: 'agree', at: NOW.toISOString() } }], NOW);
  assert.equal(cardOrRefuse(id).items.find((i) => i.slug === 'forged')!.solved, undefined);
});

test('solve: a building card goes there after its variations; a ready card is never sent back', () => {
  const card = builtCard();
  saveItems(card.id, [ITEM('grown', ['cnn'])], NOW);
  assert.deepEqual([stepNow(card.id).kind, check(card.id).solve.toSolve], ['ready', 1]);
  // A model question still short of its variations comes first; then the solve step.
  const id = modelCard();
  recordModels(id, { q: 'q2', points: 'q2=2', none: false, why: 'Only Q2.' }, NOW);
  saveItems(id, [...SOURCE_ITEMS, ...FILL], NOW);
  assert.equal(stepNow(id).kind, 'variations');
  saveItems(id, [ITEM('causal-mask-v1', ['attention'], 'easy', { origin: 'variation', varies: 'q2', kind: 'Multiple choice', minutes: 1 })], NOW);
  assert.equal(stepNow(id).kind, 'solve');
});

const parseItemsOf = (items: unknown, card: LearnCard) => parseItems(items, card, () => true);
const LIVE = path.join(import.meta.dirname, '..', 'src', 'backend', 'data', 'learn', process.env.LEARN_LIVE_CARD ?? 'deep-learning-final-exam');
test('the live card\'s data still reads: its items parse as items, check and the step run, and its slots are found', { skip: !fs.existsSync(path.join(LIVE, 'card.json')) }, () => {
  // A copy, never the card itself.
  const id = path.basename(LIVE);
  fs.mkdirSync(path.join(dir, 'learn', id), { recursive: true });
  for (const f of ['card.json', 'reading.json']) if (fs.existsSync(path.join(LIVE, f))) fs.copyFileSync(path.join(LIVE, f), path.join(dir, 'learn', id, f));
  const card = cardOrRefuse(id);
  const raw = card.items.map((i) => { const copy = { ...i }; delete copy.solved; return copy; });
  const parsed = parseItemsOf(raw, card);
  assert.ok('items' in parsed, 'problems' in parsed ? parsed.problems.slice(0, 3).join('\n') : '');
  const report = check(id);
  assert.equal(typeof report.step, 'string');
  assert.equal(report.solve.unsolved + report.solve.pending + report.solve.agree + report.solve.disagree + report.solve.notCheckable + report.solve.itemRight, card.items.length);
  // Every slot found is in an item whose text has one; nothing else is flagged.
  for (const p of card.items.flatMap((i) => formOf(card, i))) {
    if (p.kind === 'slot') assert.match(JSON.stringify(card.items.find((i) => i.slug === p.slug)), /<<|\{\{|\$\{|\{[A-Za-z_]/);
  }
});

// ---- Intake, questions to him, research: a card from a prompt alone, or from a folder of his material.

/** An intake as a run gives it: a card from a prompt alone, two things to look up on the web. */
const INTAKE = (over: Record<string, unknown> = {}) => ({
  name: 'Probability for quant interviews', goal: 'Solve the probability questions of a quant trading first round in 10 minutes each.',
  deadline: null, purpose: 'interview', material: null,
  plan: 'No material of his: the published interview guides and a standard problem collection, from the web.',
  research: [{ ask: 'What quant firms ask in first-round probability interviews' }, { ask: 'Standard brainteaser problems with worked answers' }],
  assumptions: ['A phone screen, no calculator.'],
  ...over,
});
/** A page a research run fetched into its run folder. */
function fetched(name: string, body = '# A page\nThe expected number of rolls until a six is 6.\n'): string {
  const file = path.join(ws, 'fetched', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
}

test('intake: a card asked for on the page starts with its intake; a prompt-only card goes intake, research, read of the saved pages, map, never gather', async () => {
  const { card } = await requestCard('Probability brainteasers for quant interviews, I have no material', NOW);
  const id = card.id;
  assert.equal(card.intake, null);
  assert.equal(stepKind(card), 'intake');
  // A card made before intake (no intake field) starts at gather, as before.
  assert.equal(stepKind(createCard('Statistics midterm', NOW)), 'gather');

  const b = begin(id, NOW, 'r-intake');
  assert.equal(b.step.kind, 'intake');
  assert.equal((b.step as Extract<Step, { kind: 'intake' }>).request, 'Probability brainteasers for quant interviews, I have no material');
  assert.match((b.step as { say: string }).say, /learn intake --id .* --file intake\.json/);
  assert.equal(b.intake, null);
  assert.deepEqual(b.claim, { step: 'intake', unit: [], until: new Date(NOW.getTime() + LEASE_MS).toISOString() });
  assert.throws(() => recordIntake(id, { goal: 'x' }, NOW), refusedWith(/The intake was refused\. Nothing was saved\.[\s\S]*goal: What he is preparing for[\s\S]*purpose: Missing/));
  assert.throws(() => recordIntake(id, INTAKE({ research: Array.from({ length: 9 }, (_, i) => ({ ask: `Thing number ${i}` })) }), NOW), refusedWith(/At most 8 things to look up/));
  const out = learnCommand('intake', ['--id', id, '--file', (() => { const f = path.join(ws, 'intake.json'); fs.writeFileSync(f, JSON.stringify(INTAKE())); return f; })()], NOW) as ReturnType<typeof recordIntake>;
  assert.deepEqual(out.intake!.research.map((r) => r.id), ['r1', 'r2']);
  const after = cardOrRefuse(id);
  assert.deepEqual([after.name, after.goal, after.deadline], ['Probability for quant interviews', INTAKE().goal, null]);
  assert.match(after.progress.at(-1)!.note, /^Intake: interview; no material of his, 2 things to look up on the web\.$/);
  // No gather: his request names no material. Research is parallel, one thing to look up a run.
  assert.equal(stepKind(after), 'research');
  assert.equal(readClaims(id).claims.length, 0);                          // the intake run's claim is let go
  const r1 = begin(id, NOW, 'r-one'), r2 = begin(id, NOW, 'r-two'), r3 = begin(id, NOW, 'r-three');
  assert.deepEqual([r1.step.kind, r1.claim?.unit, r2.claim?.unit, r3.step.kind], ['research', ['r1'], ['r2'], 'wait']);
  const step = r1.step as Extract<Step, { kind: 'research' }>;
  assert.deepEqual([step.unit, step.cap, step.saved], [{ id: 'r1', ask: 'What quant firms ask in first-round probability interviews' }, { unit: RESEARCH.perUnit, total: RESEARCH.total, savedTotal: 0 }, []]);
  assert.match(step.say, /never with his material or anything private/);
  assert.equal(wanted(cardOrRefuse(id), settle(cardOrRefuse(id), readClaims(id), NOW)), 0);

  // A page is saved with its sidecar, from a public address only.
  const saved = saveWebPage(id, { unit: 'r1', url: 'https://example.org/quant-guide', title: 'A quant interview guide', file: fetched('guide.md') }, NOW);
  assert.equal(saved.saved, 'sources/web/r1/a-quant-interview-guide.md');
  const sidecar = JSON.parse(fs.readFileSync(path.join(ws, 'learn', id, 'sources/web/r1/a-quant-interview-guide.md.source.json'), 'utf8'));
  assert.deepEqual(sidecar, { url: 'https://example.org/quant-guide', title: 'A quant interview guide', fetched: NOW.toISOString(), unit: 'r1' });
  assert.deepEqual(inventory(id).files.map((f) => f.path), ['sources/web/r1/a-quant-interview-guide.md']);   // the sidecar is not material
  assert.throws(() => saveWebPage(id, { unit: 'r1', url: 'https://example.org/quant-guide', title: 'Again', file: fetched('again.md') }, NOW), refusedWith(/that page is saved already/));
  assert.throws(() => saveWebPage(id, { unit: 'r1', url: 'http://localhost:3000/api/learn', title: 'His journal', file: fetched('j.md') }, NOW), refusedWith(/localhost is not a public site/));
  assert.throws(() => saveWebPage(id, { unit: 'r1', url: 'https://example.org/p', title: 'An html page', file: fetched('p.html', '<html></html>') }, NOW), refusedWith(/save the page as text/));
  assert.throws(() => saveWebPage(id, { unit: 'r9', url: 'https://example.org/q', title: 'Nowhere', file: fetched('q.md') }, NOW), refusedWith(/"r9" is not one of its research units \(r1, r2\)/));
  for (let i = 2; i <= RESEARCH.perUnit; i++) saveWebPage(id, { unit: 'r1', url: `https://example.org/p${i}`, title: `Page number ${i}`, file: fetched(`p${i}.md`) }, NOW);
  assert.throws(() => saveWebPage(id, { unit: 'r1', url: 'https://example.org/one-more', title: 'One more', file: fetched('more.md') }, NOW), refusedWith(new RegExp(`r1 has ${RESEARCH.perUnit} pages, the most`)));
  assert.equal(stepKind(cardOrRefuse(id)), 'research');                  // saved pages wait until research is done
  recordResearched(id, 'r1', 'Two guides and three problem sets; nothing on market-making.', NOW, 'r-one');
  assert.deepEqual(readClaims(id).claims.map((c) => c.unit), [['r2']]);  // r1's claim is let go with its unit done
  assert.throws(() => recordResearched(id, 'r1', 'Again, the same thing.', NOW), refusedWith(/r1 is done already/));
  assert.throws(() => saveWebPage(id, { unit: 'r1', url: 'https://example.org/late', title: 'Late page', file: fetched('late.md') }, NOW), refusedWith(/r1 is done already/));
  learnCommand('researched', ['--id', id, '--unit', 'r2', '--note', 'Nothing public worth saving beyond r1.'], NOW);

  // The saved pages are read like his files: the read step says where each came from, the ledger keeps it.
  assert.equal(stepKind(cardOrRefuse(id)), 'read');
  const read = begin(id, NOW, 'r-read').step as Extract<Step, { kind: 'read' }>;
  assert.equal(read.files.length, RESEARCH.perUnit);
  assert.deepEqual(read.files[0]!.web, { url: 'https://example.org/quant-guide', title: 'A quant interview guide', fetched: NOW.toISOString(), unit: 'r1' });
  recordRead(id, read.files.map((f) => ({ path: f.path, read: 'whole', gives: 'Probability problems with answers.' })), NOW);
  const entry = inventory(id).files[0]!.entry!;
  assert.deepEqual(entry.web, { url: 'https://example.org/quant-guide', title: 'A quant interview guide' });
  assert.equal(stepKind(cardOrRefuse(id)), 'map');
  stepOf(cardOrRefuse(id), true);
  assert.match(fs.readFileSync(outlinePath(id), 'utf8'), /Web page: A quant interview guide <https:\/\/example\.org\/quant-guide>/);
  // The intake is recorded before the map, not after.
  saveDefinition(id, DEFINITION({ sources: [] }), NOW);
  assert.throws(() => recordIntake(id, INTAKE(), NOW), refusedWith(/the intake is recorded before the map/));
});

test('intake: with his material named, gather comes first; with no material and nothing to look up, the map comes straight after', async () => {
  const folder = (await requestCard('My stats midterm, slides on the MacBook in ~/stats', NOW)).card.id;
  begin(folder, NOW);
  recordIntake(folder, INTAKE({ material: 'macbook:~/stats', research: [{ ask: 'The course syllabus' }] }), NOW);
  const g = stepOf(cardOrRefuse(folder)) as Extract<Step, { kind: 'gather' }>;
  assert.deepEqual([g.kind, g.material], ['gather', 'macbook:~/stats']);
  assert.match(g.say, /His material \("material": macbook:~\/stats\) is not in/);
  // A saved web page is not his material: gather is still due.
  fs.mkdirSync(path.join(ws, 'learn', folder, 'sources', 'web', 'r1'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'learn', folder, 'sources', 'web', 'r1', 'x.md'), 'x');
  assert.equal(stepKind(cardOrRefuse(folder)), 'gather');
  fs.writeFileSync(path.join(ws, 'learn', folder, 'sources', 'slides.md'), '# Slides\n');
  assert.equal(stepKind(cardOrRefuse(folder)), 'research');

  const bare = (await requestCard('Teach me the basics of options pricing', NOW)).card.id;
  begin(bare, NOW);
  recordIntake(bare, INTAKE({ research: [] }), NOW);
  const map = stepOf(cardOrRefuse(bare)) as Extract<Step, { kind: 'map' }>;
  assert.deepEqual([map.kind, map.questions], ['map', 0]);
  assert.match(map.say, /There is no material: write the map from his request, the intake/);
});

test('asks: a blocking question holds the build at wait-answer (no run launched, not stale, the watchdog waits); his answer launches the next run', async () => {
  const T = (hour: number, minute: number) => at(20, hour, minute);
  const calls: string[][] = [];
  setLaunchRunner(async (args) => { calls.push(args); return args[1] === 'list' ? '{"jobs":[]}' : '{}'; });
  const launches = () => calls.filter((c) => c[1] === 'add' && c.includes('--message')).length;
  try {
    const { card } = await requestCard('Help me prepare for the actuarial exam P', T(8, 0));
    const id = card.id;
    const b = begin(id, T(8, 1), 'r-in');
    assert.equal(b.step.kind, 'intake');
    assert.throws(() => askQuestion(id, { text: 'When is the exam?', why: 'The deadline.' }, T(8, 2)), refusedWith(/--assume: what the build assumes until he answers/));
    assert.throws(() => askQuestion(id, { text: 'When?', why: 'The deadline.', blocking: true, assume: 'May' }, T(8, 2)), refusedWith(/--blocking or --assume, not both/));
    assert.throws(() => learnCommand('ask', ['--id', id, '--text', 'Which sitting?', '--why', 'It sets the deadline.', '--options', 'only one', '--blocking'], T(8, 2)), refusedWith(/--options: 2 to 6 answers/));
    const asked = learnCommand('ask', ['--id', id, '--text', 'Which sitting are you taking?', '--why', 'It sets the deadline and the syllabus version.', '--options', 'January|March|May', '--blocking', '--run', 'r-in'], T(8, 2)) as ReturnType<typeof askQuestion>;
    assert.deepEqual([asked.ask.id, asked.ask.blocking, asked.ask.options, asked.waiting], ['a1', true, ['January', 'March', 'May'], true]);
    let now = cardOrRefuse(id);
    assert.equal(stepKind(now), 'wait-answer');
    assert.match(now.progress.at(-1)!.note, /^Waiting for your answer: Which sitting are you taking\?$/);
    // The run hands off: nothing is launched.
    delete process.env.LEARN_BUILD_DISABLED;
    const handed = await handoffCard(id, 'Asked which sitting; waiting.', T(8, 3), 'r-in');
    assert.equal(handed.launched, 0);
    assert.equal(launches(), 0);
    // A run that begins meanwhile is told to hand off at once, and holds nothing.
    const w = begin(id, T(8, 4), 'r-stray');
    assert.deepEqual([w.step.kind, w.claim], ['wait-answer', null]);
    assert.deepEqual((w.step as Extract<Step, { kind: 'wait-answer' }>).asks.map((a) => a.id), ['a1']);
    // The page shows it; it is never stale, never relaunched, and cannot be made ready.
    now = cardOrRefuse(id);
    const summary = summaryOf(now, T(12, 0));
    assert.deepEqual([summary.needsYou, summary.stale, summary.asks.map((a) => [a.id, a.blocking, a.options])], [true, false, [['a1', true, ['January', 'March', 'May']]]]);
    await assert.rejects(continueCard(id, T(12, 0)), refusedWith(/waits for your answer to a question on the card/));
    const tended = await tend(T(12, 0));
    assert.deepEqual([tended.relaunched, tended.waiting.map((x) => [x.id, x.why])], [[], [[id, 'it waits for his answer']]]);
    assert.throws(() => markReady(id, T(12, 0)), refusedWith(/Question a1 \("Which sitting are you taking\?"\) waits for his answer/));

    // He answers on the page: recorded, a line in the progress, and the next run launched (the intake again).
    const res = await cardPOST(req(`/api/learn/${id}`, { action: 'answer', ask: 'a1', answer: 'May' }), id);
    assert.equal(res.status, 200);
    now = cardOrRefuse(id);
    assert.deepEqual([now.asks![0]!.answer, now.asks![0]!.answeredAt], ['May', now.updatedAt]);
    assert.match(now.progress.at(-1)!.note, /^You answered "Which sitting are you taking\?": May$/);
    assert.equal(stepKind(now), 'intake');
    assert.equal(launches(), 1);
    assert.equal(summaryOf(now, T(12, 1)).needsYou, false);
    // Every later run is handed his answer.
    const next = begin(id, T(12, 2));
    assert.deepEqual(next.asks, [{ id: 'a1', text: 'Which sitting are you taking?', blocking: true, answer: 'May', answeredAt: now.asks![0]!.answeredAt }]);
    // The API: an unknown question, an empty answer, another origin.
    assert.equal((await cardPOST(req(`/api/learn/${id}`, { action: 'answer', ask: 'a9', answer: 'x' }), id)).status, 404);
    assert.equal((await cardPOST(req(`/api/learn/${id}`, { action: 'answer', ask: 'a1', answer: '  ' }), id)).status, 400);
    const foreign = new NextRequest(`http://127.0.0.1:3000/api/learn/${id}`, { method: 'POST', body: '{"action":"answer","ask":"a1","answer":"x"}', headers: { origin: 'https://evil.example' } });
    assert.equal((await cardPOST(foreign, id)).status, 403);
  } finally {
    setLaunchRunner(null);
  }
});

test('asks: a non-blocking question goes on with its assumption; a later answer is handed to every run; the runs at work keep their parts while the build waits', async () => {
  const { card } = await requestCard('Probability brainteasers for quant interviews', NOW);
  const id = card.id;
  begin(id, NOW, 'r-in');
  recordIntake(id, INTAKE(), NOW);
  const asked = askQuestion(id, { text: 'Is this for a trading or a research role?', why: 'Research rounds go deeper into stochastic processes.', assume: 'A trading role: fast mental probability.' }, NOW);
  assert.equal(asked.waiting, false);
  assert.equal(stepKind(cardOrRefuse(id)), 'research');                  // the build goes on
  const r1 = begin(id, NOW, 'r-one');
  assert.deepEqual(r1.asks, [{ id: 'a1', text: 'Is this for a trading or a research role?', blocking: false, open: true, assume: 'A trading role: fast mental probability.' }]);
  assert.deepEqual(summaryOf(cardOrRefuse(id), NOW).asks.map((a) => [a.id, a.blocking, a.assume]), [['a1', false, 'A trading role: fast mental probability.']]);
  assert.equal(summaryOf(cardOrRefuse(id), NOW).needsYou, false);
  // A blocking question asked while r-one holds r1: the build waits, and r-one keeps its unit.
  askQuestion(id, { text: 'Do you want market-making games too?', why: 'They need a topic of their own.', blocking: true }, NOW);
  assert.equal(stepKind(cardOrRefuse(id)), 'wait-answer');
  assert.deepEqual(settle(cardOrRefuse(id), readClaims(id), NOW).claims.map((c) => [c.runId, c.unit]), [['r-one', ['r1']]]);
  // Answered (builds off: nothing launched, all the same recorded): research again, r1 still held by r-one.
  const out = await answerAsk(id, 'a2', 'Yes', NOW);
  assert.equal(out.launched, 0);
  const r2 = begin(id, NOW, 'r-two');
  assert.deepEqual([r2.step.kind, r2.claim?.unit], ['research', ['r2']]);
  await answerAsk(id, 'a1', 'Trading', NOW);
  assert.deepEqual(begin(id, NOW, 'r-three').asks.map((a) => [a.id, 'answer' in a ? a.answer : null]), [['a1', 'Trading'], ['a2', 'Yes']]);
  assert.deepEqual(summaryOf(cardOrRefuse(id), NOW).asks, []);
  // At most five open at once; a ready card does not wait.
  for (let i = 0; i < 5; i++) askQuestion(id, { text: `Question number ${i}?`, why: 'To know more.', assume: 'The usual.' }, NOW);
  assert.throws(() => askQuestion(id, { text: 'One more question?', why: 'To know more.', assume: 'The usual.' }, NOW), refusedWith(/5 questions wait for his answer already/));
  const ready = builtCard();
  assert.throws(() => askQuestion(ready.id, { text: 'Which week next?', why: 'To add items.', blocking: true }, NOW), refusedWith(/A ready card does not wait/));
});

test('research addresses: public http(s) pages only', () => {
  for (const ok of ['https://example.org/a', 'http://www.fcc.gov/x', 'https://fdic.gov', 'https://[2606:4700::1111]/']) assert.equal(urlProblem(ok), null, ok);
  for (const bad of ['file:///home/me/notes.md', 'http://localhost:3000', 'http://127.0.0.1/', 'http://10.0.0.5/', 'http://192.168.1.2/', 'http://100.101.1.1/', 'https://laptop.tail1234.ts.net/x', 'http://[::1]/', 'https://user:pw@example.org/', 'http://intranet/', 'not a url']) {
    assert.notEqual(urlProblem(bad), null, bad);
  }
});

test('reading lighter: a PDF with a text layer is read from its text, and only sheets with a page of little text are in front of the run', { skip: !pdfToolsAvailable() }, () => {
  process.env.LEARN_MONTAGE_DISABLED = '1';
  const card = createCard('Deep learning final', NOW);
  const b = begin(card.id, NOW);
  // Pages 1 and 3 have a good text layer, page 2 none (a figure, a scan).
  const words = 'The softmax of a vector is its exponentials divided by their sum; subtract the maximum first so that nothing overflows. '.repeat(3);
  fs.writeFileSync(path.join(b.paths.sources, 'slides.pdf'), wordsPdf([words, '', words]));
  const step = begin(card.id, NOW).step as Extract<Step, { kind: 'read' }>;
  const f = step.files.find((x) => x.path === 'sources/slides.pdf')!;
  assert.deepEqual([f.pages, f.look, f.sheets?.map((sh) => sh.pages)], [3, [2], [[2, 2]]]);
  assert.match(fs.readFileSync(f.text!, 'utf8'), /--- page 3 ---\nThe softmax of a vector/);
  assert.match(step.say, /read all of its text, one outline line per page, and look at every sheet given: the pages with little text/);
  // Still read whole: an outline line for nearly every page, from the text.
  assert.throws(() => recordRead(card.id, [{ path: 'sources/slides.pdf', read: 'whole', gives: 'Softmax.', outline: [{ page: 2, says: 'A figure of the softmax curve.' }] }], NOW), refusedWith(/outline: lines for 1 of its 3 pages/));
});

// A card made before intake, built through every step with several runs at once: the steps, the units handed out,
// the runs wanted and the claims, as before intake, asks and research existed (recorded from that code), but for the
// fix step, which since December 2026 comes before the blind solves and hands out items in batches.
test('a card made before intake (the live card\'s shape) is routed exactly as before', () => {
  const D = { ...DEFINITION({ sources: [] }), basis: 'Cover page.' };
  const trace: unknown[] = [];
  const card0 = createCard('Deep learning final', NOW);
  const id = card0.id;
  const snap = (label: string) => {
    const card = cardOrRefuse(id);
    const claims = settle(card, readClaims(id), NOW);
    const s = stepOf(card, false, notHeld(claims));
    trace.push([label, stepKind(card), s.kind, unitOf(s)?.unit ?? null, unitsLeft(card), wanted(card, claims), claims.claims.map((c) => [c.step, c.unit.length])]);
  };
  const I = (slug: string, topics: string[], difficulty = 'easy', over: Record<string, unknown> = {}) => ({ ...ITEM(slug, topics, difficulty, over), title: slug, answer: [text('$$\\sigma\'(x) = \\sigma(x)(1-\\sigma(x)) = \\tfrac14$$')] });
  const FILL11 = [
    I('matrix-shapes', ['linear-algebra']), I('outer-product', ['linear-algebra']), I('rank-one', ['linear-algebra'], 'medium'),
    I('mlp-backprop', ['backprop', 'linear-algebra'], 'medium'), I('softmax-grad', ['backprop'], 'hard'),
    I('conv-output-size', ['cnn'], 'easy', { kind: 'Multiple choice' }), I('conv-params', ['cnn']), I('pooling-grad', ['cnn', 'backprop'], 'medium'),
    I('attention-shapes', ['attention'], 'easy', { kind: 'Multiple choice' }), I('scaled-dot', ['attention']), I('mask-softmax', ['attention', 'backprop'], 'medium'),
  ];
  const SOURCE4 = [
    I('mlp-221', ['backprop'], 'medium', { origin: 'source', carries: 'q1', kind: 'Worked problem' }),
    I('causal-mask', ['attention'], 'easy', { origin: 'source', carries: 'q2', kind: 'Multiple choice', minutes: 1 }),
    I('softmax-by-hand', ['backprop'], 'hard', { origin: 'source', carries: 'q3' }),
    I('strided-conv', ['cnn'], 'easy', { origin: 'source', carries: 'q4', kind: 'Fill in the blank' }),
  ];
  snap('new');
  const b = begin(id, NOW, 'r-a1');
  snap('begun');
  fs.writeFileSync(path.join(b.paths.sources, 'practice.md'), '# Practice exam\nQ1. Backprop.\nQ2. Mask.\nQ3. Softmax.\nQ4. Conv.\n');
  fs.writeFileSync(path.join(b.paths.sources, 'notes.md'), '# Notes\n');
  snap('gathered');
  begin(id, NOW, 'r-a2');
  snap('read-claimed');
  recordRead(id, [{ path: 'sources/notes.md', read: 'whole', gives: 'Notes.' }, { path: 'sources/practice.md', read: 'whole', gives: 'The practice exam.', questions: ['Q1', 'Q2', 'Q3', 'Q4'].map((w) => ({ where: w, what: `Question ${w}.` })) }], NOW);
  snap('read');
  saveDefinition(id, D, NOW);
  snap('mapped');
  begin(id, NOW, 'r-a3');
  snap('triage-claimed');
  recordTriage(id, ['q1', 'q2', 'q3', 'q4'].map((q) => ({ id: q, verdict: 'posed' as const })), NOW);
  snap('triaged');
  recordModels(id, { q: 'q1,q2', points: 'q1=10,q2=2', pace: '60/100', none: false, why: 'The practice exam.' }, NOW);
  snap('models');
  saveItems(id, [...SOURCE4, ...FILL11], NOW);
  snap('items');
  saveItems(id, [I('mlp-v1', ['backprop'], 'medium', { origin: 'variation', varies: 'q1', kind: 'Worked problem', minutes: 6 }), I('mlp-v2', ['backprop'], 'medium', { origin: 'variation', varies: 'q1', kind: 'Worked problem', minutes: 6 }), I('mlp-v3', ['backprop'], 'medium', { origin: 'variation', varies: 'q1', kind: 'Worked problem', minutes: 6 }), I('mask-v1', ['attention'], 'easy', { origin: 'variation', varies: 'q2', kind: 'Multiple choice', minutes: 1 })], NOW);
  snap('varied');
  // mlp-221 says no minutes: fixed first (one run, one item), then every item solved blind.
  for (const r of ['r-f1', 'r-f2']) { const x = begin(id, NOW, r); trace.push(['begin', r, x.step.kind, x.claim?.unit.length ?? null]); }
  snap('fix-claimed');
  saveItems(id, [{ ...SOURCE4[0]!, minutes: 6 }], NOW);
  snap('paced');
  for (const r of ['r-s1', 'r-s2', 'r-s3', 'r-s4']) { const x = begin(id, NOW, r); trace.push(['begin', r, x.step.kind, x.claim?.unit.length ?? null]); }
  snap('solve-claimed');
  const card = cardOrRefuse(id);
  card.items = card.items.map((i, n) => ({ ...i, solved: { sig: itemSig(i), answer: 'x', verdict: n === 0 ? 'disagree' as const : 'agree' as const, why: 'Because it is not.', at: NOW.toISOString() } }));
  writeCard(card, NOW);
  snap('solved');
  recordSolved(id, { slug: card.items[0]!.slug, itemRight: 'The item stands, worked again.' }, NOW);
  snap('fixed');
  assert.equal(cardOrRefuse(id).intake, undefined);
  assert.deepEqual(trace, [
    ['new', 'gather', 'gather', null, 0, 1, []], ['begun', 'gather', 'gather', null, 0, 0, [['gather', 0]]],
    ['gathered', 'read', 'read', ['sources/notes.md', 'sources/practice.md'], 1, 1, []], ['read-claimed', 'read', 'wait', null, 1, 0, [['read', 2]]],
    ['read', 'map', 'map', null, 0, 1, []], ['mapped', 'triage', 'triage', ['q1', 'q2', 'q3', 'q4'], 1, 1, []],
    ['triage-claimed', 'triage', 'wait', null, 1, 0, [['triage', 4]]], ['triaged', 'models', 'models', null, 0, 1, []],
    ['models', 'source-items', 'source-items', ['q1', 'q2', 'q3', 'q4'], 1, 1, []], ['items', 'variations', 'variations', ['q1'], 2, 2, []],
    ['varied', 'fix', 'fix', ['mlp-221'], 1, 1, []],
    ['begin', 'r-f1', 'fix', 1], ['begin', 'r-f2', 'wait', null],
    ['fix-claimed', 'fix', 'wait', null, 1, 0, [['fix', 1]]],
    ['paced', 'solve', 'solve', ['matrix-shapes', 'outer-product', 'rank-one', 'mlp-221', 'softmax-by-hand', 'mlp-backprop', 'softmax-grad', 'mlp-v1'], 3, 3, []],
    ['begin', 'r-s1', 'solve', 8], ['begin', 'r-s2', 'solve', 8], ['begin', 'r-s3', 'solve', 3], ['begin', 'r-s4', 'wait', null],
    ['solve-claimed', 'solve', 'wait', null, 3, 0, [['solve', 8], ['solve', 8], ['solve', 3]]],
    ['solved', 'fix', 'fix', ['matrix-shapes'], 1, 1, []], ['fixed', 'finish', 'finish', null, 0, 1, []],
  ]);
});

// ---- The fix step in parallel: item problems in batches, what the card lacks as its own unit.

type Fix = Extract<Step, { kind: 'fix' }>;
const UNPARTED = [text('Which mask is causal?\n- (a) upper\n- (b) lower')];
/**
 * A card at the fix step shaped like the live one: 16 items with problems (8 with lettered parts on q2, a light model
 * question; 6 off the test's pace on q1 and q4; one with an unfilled slot; one a blind solve disagrees with) and one
 * problem of the card as a whole (model question q3, waived since).
 */
function fixCard() {
  const id = modelCard();
  recordModels(id, { q: 'q1,q2,q3,q4', none: false, why: 'The practice exam.' }, NOW);
  saveItems(id, [
    SOURCE_ITEMS[0]!, PARTED('causal-mask', { origin: 'source', carries: 'q2' }), SOURCE_ITEMS[3]!, ...FILL,
    ...[1, 2, 3].map((n) => VARY(`mlp-221-v${n}`, 'q1', ['backprop'], { minutes: 6, kind: 'Worked problem' })),
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => PARTED(`causal-mask-v${n}`, { origin: 'variation', varies: 'q2' })),
    ...[1, 2, 3, 4].map((n) => VARY(`strided-conv-v${n}`, 'q4', ['cnn'], { minutes: 9, kind: 'Fill in the blank' })),
  ], NOW);
  waiveVariations(id, 'q3', 'Not varied in this test.', NOW);
  recordModels(id, { points: 'q1=10,q2=2,q3=8,q4=2', pace: '60/100', none: false, why: 'The cover table.' }, NOW);
  waive(id, 'q3', 'A duplicate of q1, found while writing its items.', NOW);
  solveAll(id);
  const card = cardOrRefuse(id);
  card.items = card.items.map((i) => {
    if (i.slug === 'conv-params') return { ...i, question: [text('For a sequence of <<m>> keys, how many scores?')] as never };
    if (i.slug === 'matrix-shapes') return { ...i, solved: { sig: itemSig(i), answer: '1/2', verdict: 'disagree' as const, why: 'I get 1/2: the item drops a factor.', at: NOW.toISOString() } };
    return i;
  });
  writeCard(card, NOW);
  return id;
}
/** An item as a fix run saves it: one task, minutes at the test's pace, no slot. */
function fixedItem(id: string, slug: string, over: Record<string, unknown> = {}) {
  const item = { ...cardOrRefuse(id).items.find((i) => i.slug === slug)! } as Record<string, unknown> & LearnCard['items'][number];
  delete item.solved;
  const q = item.varies ?? item.carries;
  const minutes = q === 'q1' ? 6 : q === 'q2' || q === 'q4' ? 1 : item.minutes;
  const question = q === 'q2' ? UNPARTED : slug === 'conv-params' ? ITEM('x', ['cnn']).question : item.question;
  return { ...item, minutes, question, ...over };
}
/** Every batch the fix step hands out, one after the other, as runs that each leave the others' keys alone would get them. */
function fixBatches(id: string): Fix[] {
  const out: Fix[] = [];
  const taken = new Set<string>();
  for (;;) {
    const s = stepOf(cardOrRefuse(id), false, (k) => !taken.has(k));
    if (s.kind !== 'fix') return out;
    out.push(s);
    for (const k of unitOf(s)!.unit) taken.add(k);
  }
}

test('fix: the work comes in units, up to six items with every problem of each (one model question\'s items together), and what the card lacks alone', () => {
  const id = fixCard();
  const card = cardOrRefuse(id);
  assert.equal(FIX_BATCH, 6);
  assert.deepEqual([stepKind(card), unitsLeft(card), check(id).fix], ['fix', 4, { items: 16, card: true }]);
  const batches = fixBatches(id);
  // What the card lacks first, alone; then three batches of items.
  assert.deepEqual(batches.map((b) => [b.unit, b.items.length, b.left]), [['card', 0, 3], ['items', 6, 2], ['items', 6, 1], ['items', 4, 0]]);
  assert.deepEqual(unitOf(batches[0]!), { unit: ['@card'] });
  assert.deepEqual(batches[0]!.problems, ['Model question q3 is no longer a confirmed question of the ledger (waived since): record the models again without it (`learn models`).']);
  assert.match(batches[0]!.say, /^Fix what the card as a whole still lacks/);
  const order = batches.flatMap((b) => b.items);
  assert.deepEqual(new Set(order).size, 16);
  // One model question's items are taken together.
  const groupOf = (slug: string) => { const i = card.items.find((x) => x.slug === slug)!; return i.varies ?? i.carries ?? i.topics[0]; };
  for (const g of ['q2', 'q4']) {
    const at = order.map((s, n) => (groupOf(s) === g ? n : -1)).filter((n) => n >= 0);
    assert.equal(at.at(-1)! - at[0]! + 1, at.length, `${g} together`);
  }
  // A batch's problems are its items' and every one of them; the card's problems are in no batch.
  const blocking = check(id).blocking;
  for (const b of batches.slice(1)) {
    assert.deepEqual([...b.problems].sort(), blocking.filter((p) => b.items.some((s) => p.startsWith(`Item "${s}"`))).sort());
    assert.match(b.say, /^Fix these \d items \("items"; every problem of each is in "problems"\) and only them: other runs fix the others\./);
  }
  assert.deepEqual(batches.flatMap((b) => b.problems).sort(), blocking.filter((p) => !/not solved blind yet/.test(p)).sort());

  // Three runs begin: the card's unit, then a batch each; nothing more is wanted while three are at work.
  const [r1, r2, r3] = ['r-f1', 'r-f2', 'r-f3'].map((r) => begin(id, NOW, r));
  assert.deepEqual([r1, r2, r3].map((x) => [x!.claim!.step, x!.claim!.unit]), [['fix', ['@card']], ['fix', batches[1]!.items], ['fix', batches[2]!.items]]);
  const claims = settle(cardOrRefuse(id), readClaims(id), NOW);
  assert.deepEqual([wanted(cardOrRefuse(id), claims), unitsLeft(cardOrRefuse(id), notHeld(claims))], [0, 1]);
  // What a run is handed for its items: the model question's page for lettered parts, the minutes' range, both answers of a disagreement.
  const steps = [r2, r3].map((x) => x!.step as Fix);
  const format = steps.flatMap((s) => s.format).find((f) => f.slug === 'causal-mask')!;
  assert.deepEqual([format.model!.id, format.model!.points], ['q2', 2]);
  assert.match(format.model!.text!, /Q2\. Which mask is causal\? \(2 points\)/);
  const pace = steps.flatMap((s) => s.pace).find((p) => p.slug === 'strided-conv-v1')!;
  assert.deepEqual([pace.model, pace.how, pace.points, pace.minutes, pace.range], ['q4', 'varies', 2, 9, { lo: 1, hi: 2 }]);
  const d = steps.flatMap((s) => s.disagreements).find((x) => x.slug === 'matrix-shapes')!;
  assert.deepEqual([d.solver, d.rounds, d.last, d.answer], [{ answer: '1/2', why: 'I get 1/2: the item drops a factor.' }, 1, false, cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!.answer]);
  assert.ok(steps.flatMap((s) => s.format).some((f) => f.slug === 'conv-params' && /unfilled template slot/.test(f.problem)));
  // Only its own items: nothing of another run's batch.
  for (const s of steps) assert.deepEqual([...new Set([...s.format, ...s.pace, ...s.disagreements, ...s.spoilers].map((x) => x.slug))].every((slug) => s.items.includes(slug)), true);
});

test('fix: each run\'s claim goes when its items are fixed; the rewritten items are solved again only when every fix unit is done, then the disagreements, then finish; a disagreement goes round twice at most', () => {
  const id = fixCard();
  const [r1, r2, r3] = ['r-f1', 'r-f2', 'r-f3'].map((r) => begin(id, NOW, r));
  const mine = (x: typeof r1) => (x!.step as Fix).items;
  // r-f2 fixes its items (the disagreement among them, by correcting the answer): its claim goes, the step stays fix.
  assert.ok(mine(r2).includes('matrix-shapes'));
  saveItems(id, mine(r2).map((s) => fixedItem(id, s, s === 'matrix-shapes' ? { answer: [text('$\\frac14$, corrected.')] } : {})), NOW);
  assert.deepEqual(readClaims(id).claims.map((c) => c.runId), ['r-f1', 'r-f3']);
  assert.equal(stepKind(cardOrRefuse(id)), 'fix');
  assert.equal(cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!.disagreements, 1);
  // r-f1 records the models again without q3: the card's unit is done.
  recordModels(id, { q: 'q1,q2,q4', points: 'q1=10,q2=2,q4=2', pace: '60/100', none: false, why: 'The practice exam, q3 a duplicate.' }, NOW);
  assert.deepEqual(readClaims(id).claims.map((c) => c.runId), ['r-f3']);
  saveItems(id, mine(r3).map((s) => fixedItem(id, s)), NOW);
  assert.deepEqual(readClaims(id).claims, []);
  // One batch left: the next run takes it; the rewritten items wait for it.
  const r4 = begin(id, NOW, 'r-f4');
  assert.equal(r4.step.kind, 'fix');
  assert.equal(stepKind(cardOrRefuse(id)), 'fix');
  saveItems(id, mine(r4).map((s) => fixedItem(id, s)), NOW);
  void r1;

  // Every fix unit done: the rewritten items are solved again (minutes alone change no solve, nor a question put back
  // as it was solved, as conv-params' is with its slot filled).
  const resolve = toSolve(cardOrRefuse(id)).map((i) => i.slug).sort();
  assert.deepEqual(resolve, ['causal-mask', ...[1, 2, 3, 4, 5, 6, 7].map((n) => `causal-mask-v${n}`), 'matrix-shapes'].sort());
  assert.equal(stepKind(cardOrRefuse(id)), 'solve');
  // The solves: matrix-shapes disagrees a second time, causal-mask and six of its variations a first; the rest agree.
  const disagree = ['matrix-shapes', 'causal-mask', ...[1, 2, 3, 4, 5, 6].map((n) => `causal-mask-v${n}`)];
  for (const slug of resolve) {
    recordSolved(id, { slug, answer: disagree.includes(slug) ? '1/2' : '1/4' }, NOW);
    recordSolved(id, disagree.includes(slug) ? { slug, disagree: 'I get 1/2: the item drops a factor.' } : { slug, agree: true }, NOW);
  }
  // The disagreements, in two batches; matrix-shapes has had its two rounds.
  assert.equal(stepKind(cardOrRefuse(id)), 'fix');
  const [a, b] = ['r-d1', 'r-d2'].map((r) => begin(id, NOW, r));
  const da = a!.step as Fix;
  assert.deepEqual([da.items.length, (b!.step as Fix).items.length], [6, 2]);
  const ms = da.disagreements.find((x) => x.slug === 'matrix-shapes')!;
  assert.deepEqual([ms.rounds, ms.last, DISAGREE_ROUNDS], [2, true, 2]);
  assert.match(da.say, /one marked "last" has disagreed too often to be rewritten: it stands \(`--item-right`\) or is dropped/);
  assert.match(check(id).blocking.join('\n'), /Item "matrix-shapes": a blind solve disagrees with its answer\.[^\n]*Blind solves have disagreed with it 2 times, so it is not rewritten again/);
  // It is not rewritten a third time; the count is the CLI's own and survives a save.
  assert.throws(() => saveItems(id, [fixedItem(id, 'matrix-shapes', { answer: [text('Yet another answer.')] })], NOW), refusedWith(/Item "matrix-shapes": blind solves have disagreed with it 2 times, so its question and answer are not rewritten again\. Work it out once more from its givens: when it is right, `learn solved --id [^ ]+ --slug matrix-shapes --item-right/));
  saveItems(id, [fixedItem(id, 'matrix-shapes', { title: 'Matrix shapes, reworded', disagreements: 0 })], NOW);
  assert.deepEqual([cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!.disagreements, solveState(cardOrRefuse(id).items.find((i) => i.slug === 'matrix-shapes')!)], [2, 'disagree']);
  recordSolved(id, { slug: 'matrix-shapes', itemRight: 'sigma\'(0) = 1/4, worked out again: the solver dropped the (1 - sigma) factor.' }, NOW);
  // r-d1 corrects the rest of its items: they go to be solved again while r-d2 still fixes its two, and r-d2 keeps its claim.
  saveItems(id, da.items.filter((s) => s !== 'matrix-shapes').map((s) => fixedItem(id, s, { answer: [text('$\\frac12$, corrected.')] })), NOW);
  let card = cardOrRefuse(id);
  let claims = settle(card, readClaims(id), NOW);
  assert.equal(stepKind(card), 'solve');
  assert.deepEqual(claims.claims.map((c) => [c.runId, c.step, c.unit.length]), [['r-d2', 'fix', 2]]);
  assert.deepEqual([wanted(card, claims), unitsLeft(card, notHeld(claims))], [1, 1]);
  const s1 = begin(id, NOW, 'r-s1');
  assert.deepEqual([s1.step.kind, (s1.step as Solve).items.length], ['solve', 5]);
  for (const i of (s1.step as Solve).items) { recordSolved(id, { slug: i.slug, answer: '1/2' }, NOW); recordSolved(id, { slug: i.slug, agree: true }, NOW); }
  // Back to fix for r-d2's two, which it still holds: no other run is handed them.
  card = cardOrRefuse(id);
  claims = settle(card, readClaims(id), NOW);
  assert.deepEqual([stepKind(card), wanted(card, claims), begin(id, NOW, 'r-d3').step.kind], ['fix', 0, 'wait']);
  for (const s of (b!.step as Fix).items) recordSolved(id, { slug: s, itemRight: 'Worked out again from the givens: the item\'s answer stands.' }, NOW);
  assert.deepEqual([stepKind(cardOrRefuse(id)), readClaims(id).claims.filter((c) => c.step === 'fix')], ['finish', []]);
  markReady(id, NOW);
});

test('fix: a disagreement on its last round can be dropped instead', () => {
  const id = fixCard();
  const card = cardOrRefuse(id);
  card.items = card.items.map((i) => (i.slug === 'matrix-shapes' ? { ...i, disagreements: 2 } : i));
  writeCard(card, NOW);
  const fix = fixBatches(id).find((b) => b.items.includes('matrix-shapes'))!;
  assert.equal(fix.disagreements.find((d) => d.slug === 'matrix-shapes')!.last, true);
  assert.match(fix.problems.join('\n'), /else drop it \(`learn drop --id [^ ]+ --slug matrix-shapes`\)/);
  dropItem(id, 'matrix-shapes', NOW);
  assert.equal(check(id).blocking.some((p) => p.includes('matrix-shapes')), false);
});

test('fix: a run that began the fix step while it was serial finishes normally; its handoff launches up to three fix runs, and begun again it gets a unit', async () => {
  const id = fixCard();
  const until = new Date(NOW.getTime() + LEASE_MS).toISOString();
  // The live card's claims.json as the serial fix step wrote it.
  const legacy = { version: 1, claims: [{ runId: 'r-old', step: 'fix', unit: [], at: NOW.toISOString(), until }], scheduled: [] };
  fs.writeFileSync(path.join(dir, 'learn', id, 'claims.json'), JSON.stringify(legacy, null, 2));
  // It holds the whole card: nothing is wanted, a new run waits.
  let card = cardOrRefuse(id);
  const claims = settle(card, readClaims(id), NOW);
  assert.deepEqual([claims.claims, wanted(card, claims), unitsLeft(card, notHeld(claims))], [legacy.claims, 0, 0]);
  const other = begin(id, NOW, 'r-new');
  assert.deepEqual([other.step.kind, other.claim], ['wait', null]);
  // Its items and solved calls work as before, and it keeps holding the card.
  saveItems(id, [fixedItem(id, 'mlp-221'), fixedItem(id, 'causal-mask')], NOW);
  recordSolved(id, { slug: 'matrix-shapes', itemRight: 'sigma\'(0) = 1/4, worked out again: the solver dropped the (1 - sigma) factor.' }, NOW);
  assert.deepEqual(readClaims(id).claims, legacy.claims);
  // Its handoff lets go of the card and launches three fix runs.
  const calls: string[][] = [];
  setLaunchRunner(async (args) => { calls.push(args); return ''; });
  delete process.env.LEARN_BUILD_DISABLED;
  try {
    const out = await learnCommand('handoff', ['--id', id, '--run', 'r-old', '--note', 'Fixed two items of 16 and the disagreement.'], NOW) as { launched: number; parallel: unknown };
    assert.deepEqual([out.launched, out.parallel, calls.length], [3, { active: 0, scheduled: 3, max: PARALLEL }, 3]);
  } finally {
    setLaunchRunner(null);
  }
  card = cardOrRefuse(id);
  assert.deepEqual([stepKind(card), unitsLeft(card)], ['fix', 4]);

  // Begun again (it calls begin twice), such a run is handed a unit of its own instead.
  const again = fixCard();
  fs.writeFileSync(path.join(dir, 'learn', again, 'claims.json'), JSON.stringify({ ...legacy, claims: [{ ...legacy.claims[0], runId: 'r-old2' }] }));
  const b = begin(again, NOW, 'r-old2');
  assert.deepEqual([b.step.kind, b.claim!.unit], ['fix', ['@card']]);
  assert.deepEqual(readClaims(again).claims.map((c) => [c.runId, c.unit]), [['r-old2', ['@card']]]);
});

test('fix: the live card\'s data routes to the fix step in units', { skip: !fs.existsSync(path.join(LIVE, 'card.json')) }, () => {
  // A copy, never the card itself.
  const id = path.basename(LIVE);
  fs.mkdirSync(path.join(dir, 'learn', id), { recursive: true });
  for (const f of ['card.json', 'reading.json']) if (fs.existsSync(path.join(LIVE, f))) fs.copyFileSync(path.join(LIVE, f), path.join(dir, 'learn', id, f));
  const card = cardOrRefuse(id);
  if (card.status !== 'building' || stepKind(card) !== 'fix') return;
  const batches = fixBatches(id);
  const items = batches.flatMap((b) => b.items);
  assert.ok(batches.length > 1);
  assert.ok(batches.every((b) => b.items.length <= FIX_BATCH));
  assert.equal(new Set(items).size, items.length);
  assert.deepEqual(batches.flatMap((b) => b.problems).sort(), check(id).blocking.filter((p) => !/not solved blind yet/.test(p)).sort());
  assert.equal(unitsLeft(card), batches.length);
});
