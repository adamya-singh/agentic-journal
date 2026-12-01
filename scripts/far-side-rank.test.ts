import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Task } from '../src/lib/types';
import type { FarSideFile, FarSideView } from '../src/lib/far-side/types';
import type { FarRankDeps, FarCompass } from '../src/app/api/tasks/far/rank';

// OpenClaw ranks the far side: the pure batch, prompt, reply and pacing, and the runner with an injected turn.
// Nothing here calls OpenClaw.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-far-rank-'));
const tasksDir = path.join(root, 'backend', 'tasks');
process.env.BACKEND_DATA_DIR = path.join(root, 'backend');
process.env.JOB_APPLICATION_JOBS_DIR = path.join(root, 'jobs');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.OPENCLAW_COMPASS_DIR = path.join(root, 'no-compass');

let rank: typeof import('../src/lib/far-side/rank');
let types: typeof import('../src/lib/far-side/types');
let store: typeof import('../src/lib/far-side/store');
let runner: typeof import('../src/app/api/tasks/far/rank');

const M = 60_000, D = 864e5;
const noon = new Date(2026, 10, 30, 12, 0);
const fresh = (over: Partial<FarSideFile> = {}): FarSideFile => ({
  version: 1, slices: types.DEFAULT_SLICES.map((s) => ({ ...s })), places: {}, head: [], origin: {}, withdrawn: {}, requests: [],
  rankFailures: {}, meta: { rankRuns: null, lastCompassPeriod: null, headKey: null }, ...over,
});
const place = (slice: string, score: number, fingerprint = 'f', at = noon.toISOString()) => ({ score, slice, why: 'w', fingerprint, at });
const entry = (id: string) => ({ task: { id, text: id } as Task });

before(async () => {
  rank = await import('../src/lib/far-side/rank');
  types = await import('../src/lib/far-side/types');
  store = await import('../src/lib/far-side/store');
  runner = await import('../src/app/api/tasks/far/rank');
});

describe('what needs ranking', () => {
  test('never placed first, then changed, old, or in a slice that is gone; three failures rest', () => {
    const file = fresh({
      slices: types.DEFAULT_SLICES.filter((s) => s.key !== 'build').map((s) => ({ ...s })),
      places: {
        ok: place('life', 50), changed: place('life', 50, 'old'), old: place('life', 50, 'f', new Date(noon.getTime() - 30 * D).toISOString()),
        gone: place('build', 50), unclaimed: place('fluidB', 50), tired: place('life', 50, 'old'),
      },
      rankFailures: { tired: 3, new2: 2 },
    });
    const domain = ['ok', 'changed', 'new1', 'old', 'gone', 'unclaimed', 'tired', 'new2'].map(entry);
    const fps = new Map(domain.map((e) => [e.task.id, 'f']));
    assert.deepEqual(rank.rankCandidates(domain, file, fps, null, noon).map((e) => e.task.id), ['new1', 'new2', 'changed', 'old', 'gone', 'unclaimed']);
    // 29 days 23 hours: still fresh.
    assert.deepEqual(rank.rankCandidates([entry('ok')], fresh({ places: { ok: place('life', 5, 'f', new Date(noon.getTime() - 30 * D + 1).toISOString()) } }), fps, null, noon), []);
    // A new compass period: everyone but the resting.
    assert.equal(rank.rankCandidates(domain, { ...file, meta: { ...file.meta, lastCompassPeriod: 'p1' } }, fps, 'p2', noon).length, 7);
    assert.equal(rank.rankCandidates(domain, { ...file, meta: { ...file.meta, lastCompassPeriod: 'p1' } }, fps, null, noon).length, 6, 'an unknown period changes nothing');
  });

  test('a compass change empties every fingerprint once', () => {
    const file = fresh({ places: { a: place('life', 50), b: place('career', 20) } });
    assert.equal(rank.applyCompassChange(file, null), false);
    assert.equal(rank.applyCompassChange(file, 'p1'), true);
    assert.deepEqual(Object.values(file.places).map((p) => p.fingerprint), ['', '']);
    assert.equal(file.meta.lastCompassPeriod, 'p1');
    file.places.a.fingerprint = 'f';
    assert.equal(rank.applyCompassChange(file, 'p1'), false);
    assert.equal(file.places.a.fingerprint, 'f');
  });
});

describe('the batch, the prompt and the reply', () => {
  const tasks = Array.from({ length: 33 }, (_, i) => ({
    taskId: `id-${i}`, listType: (i % 2 ? 'want-to-do' : 'have-to-do') as 'have-to-do' | 'want-to-do', text: `Task ${i}`, fingerprint: `fp${i}`, theirs: i === 1,
    ...(i === 0 ? { projects: ['agentic-journal'], notesMarkdown: `Line one\n\n${'x'.repeat(600)}` } : {}),
  }));

  test('at most 30 tasks, under aliases t1…t30', () => {
    const batch = rank.buildRankBatch(tasks);
    assert.equal(batch.tasks.length, 30);
    assert.equal(batch.aliases.t1, 'id-0');
    assert.equal(batch.aliases.t30, 'id-29');
    assert.equal(batch.aliases.t31, undefined);
  });

  test('the prompt: no tools, payoff now, the compass, the claimed slices, anchors, queue, notes cut, no ids', () => {
    const batch = rank.buildRankBatch(tasks);
    const prompt = rank.buildRankPrompt(batch, {
      now: noon, focus: '1. Land an MLE job\n2. Ship the Journal', notNow: 'Side projects', forAgents: 'Be brief.',
      slices: types.DEFAULT_SLICES.map((s) => ({ ...s })), anchors: [{ title: 'Apply to Acme', score: 90 }, { title: 'Clean desk', score: 5 }],
      currentRanks: { 'id-0': 2 },
    });
    assert.match(prompt, /Use no tools/);
    assert.match(prompt, /Change nothing anywhere and message no one/);
    assert.match(prompt, /PAYOFF OF DOING IT NOW/);
    assert.match(prompt, /least effort/);
    assert.match(prompt, /expires/);
    assert.match(prompt, /unblocks other things/);
    assert.match(prompt, /Recharge tasks for what keeps him sane/);
    assert.match(prompt, /not a schedule/);
    assert.match(prompt, /full range/);
    assert.match(prompt, /- "career": Career\. Stuck applications/);
    assert.match(prompt, /- "fluidA": School · Fall 2026\./);
    assert.doesNotMatch(prompt, /"fluidB"/);
    assert.match(prompt, /1\. Land an MLE job/);
    assert.match(prompt, /Side projects/);
    assert.match(prompt, /Be brief\./);
    assert.match(prompt, /- 90: Apply to Acme\n- 5: Clean desk/);
    assert.match(prompt, /\{"id":"t1","list":"have-to-do \(an obligation\)","task":"Task 0","project":"agentic-journal","queue":3,"notes":"Line one x+…"\}/);
    assert.match(prompt, /\{"id":"t2","list":"want-to-do","task":"Task 1","added":"by OpenClaw, not yet approved by him"\}/);
    assert.equal(/"notes":"([^"]*)"/.exec(prompt)![1].length, 401);
    assert.match(prompt, /at most 140 characters/);
    assert.match(prompt, /Reply with ONLY one JSON object/);
    assert.doesNotMatch(prompt, /id-\d/);
    assert.doesNotMatch(prompt, /\bt31\b/);
    const bare = rank.buildRankPrompt(batch, { now: noon, focus: '', notNow: '', forAgents: '', slices: [], anchors: [], currentRanks: {} });
    assert.match(bare, /could not be read/);
    assert.doesNotMatch(bare, /for calibration/);
  });

  test('the reply is read item by item through the aliases', () => {
    const aliases = { t1: 'a', t2: 'b', t3: 'c', t4: 'd', t5: 'e', t6: 'f', t7: 'g' };
    const check = rank.validateRankReply({
      T1: { s: 72, slice: 'career', why: '  moves\nthe job bet ' },
      t2: { s: 140, slice: 'life', why: 'x'.repeat(300) },
      t3: { s: '-5', slice: 'build' },
      t4: { s: 'high', slice: 'life', why: 'w' },
      t5: { s: 50, slice: 'fluidB', why: 'unclaimed' },
      t6: { s: 50, slice: 'nowhere', why: 'w' },
      t9: { s: 50, slice: 'life', why: 'not sent' },
      constructor: { s: 1, slice: 'life' },
    }, aliases, ['career', 'build', 'life']);
    assert.deepEqual([...check.places.entries()], [
      ['a', { score: 72, slice: 'career', why: 'moves the job bet' }],
      ['b', { score: 100, slice: 'life', why: `${'x'.repeat(139)}…` }],
      ['c', { score: 0, slice: 'build', why: '' }],
    ]);
    assert.equal(check.places.get('b')!.why.length, 140);
    assert.equal(check.problems.length, 5);
    assert.equal(rank.validateRankReply(null, aliases, ['life']).places.size, 0);
    assert.equal(rank.validateRankReply([1], aliases, ['life']).places.size, 0);
  });

  test('outcome: places stored with the fingerprint sent; missing ones count; edited or gone are left', () => {
    const file = fresh({ rankFailures: { a: 2 } });
    const sent = [{ taskId: 'a', fingerprint: 'fa' }, { taskId: 'b', fingerprint: 'fb' }, { taskId: 'gone', fingerprint: 'fg' }, { taskId: 'edited', fingerprint: 'old' }];
    const now = (id: string) => ({ a: 'fa', b: 'fb', edited: 'new' } as Record<string, string>)[id] ?? null;
    const places = new Map([['a', { score: 60, slice: 'life', why: 'w' }], ['edited', { score: 99, slice: 'life', why: 'w' }]]);
    assert.deepEqual(rank.applyRankOutcome(file, sent, { places }, now, noon), { placed: 1, failed: 1 });
    assert.deepEqual(file.places, { a: { score: 60, slice: 'life', why: 'w', fingerprint: 'fa', at: noon.toISOString() } });
    assert.deepEqual(file.rankFailures, { b: 1 });
  });

  test('anchors: up to 12, spread from the top score to the bottom, only tasks still there', () => {
    const places: FarSideFile['places'] = {};
    const titles = new Map<string, string>();
    for (let i = 0; i <= 100; i++) { places[`p${i}`] = place('life', i); titles.set(`p${i}`, `Task ${i}`); }
    places.ghost = place('life', 100);
    places.lost = place('build', 100);
    const anchors = rank.pickAnchors(fresh({ places, slices: types.DEFAULT_SLICES.filter((s) => s.key !== 'build').map((s) => ({ ...s })) }), new Map([...titles, ['lost', 'Lost']]));
    assert.equal(anchors.length, 12);
    assert.equal(anchors[0].score, 100);
    assert.equal(anchors.at(-1)!.score, 0);
    assert.ok(anchors.every((a, i) => i === 0 || a.score < anchors[i - 1].score));
    assert.ok(!anchors.some((a) => a.title === 'Lost'));
    assert.equal(rank.pickAnchors(fresh({ places: { p1: place('life', 3) } }), titles).length, 1);
  });
});

describe('the head', () => {
  const view = (n: number): FarSideView => ({
    slices: [],
    request: null,
    tasks: Array.from({ length: n }, (_, i) => ({
      id: `x${i}`, listType: 'have-to-do', title: `X${i}`, short: `X${i}`, slice: 'life', placed: i % 5 !== 4, theirs: false, score: i % 5 !== 4 ? 100 - (i % 50) : null, why: '',
    })),
  });

  test('the top 40 placed by score; its key ignores order', () => {
    const top = rank.headCandidates(view(80));
    assert.equal(top.length, 40);
    assert.equal(top[0], 'x0');
    assert.ok(!top.some((id) => Number(id.slice(1)) % 5 === 4));
    assert.equal(rank.headKey(['b', 'a']), rank.headKey(['a', 'b']));
    assert.notEqual(rank.headKey(['a', 'b']), rank.headKey(['a', 'c']));
  });

  test('the prompt and the reply: aliases h1…, unknown and repeats dropped, left-out tasks kept in their old order', () => {
    const batch = rank.buildHeadBatch(['a', 'b', 'c', 'd'].map((id, i) => ({ taskId: id, listType: 'have-to-do' as const, text: `Task ${id}`, theirs: false, score: 90 - i, slice: 'career' })));
    const prompt = rank.buildHeadPrompt(batch, { now: noon, focus: 'Jobs', notNow: '', forAgents: '', slices: types.DEFAULT_SLICES.map((s) => ({ ...s })), currentRanks: {} });
    assert.match(prompt, /strict order, best payoff now first/);
    assert.match(prompt, /Use no tools/);
    assert.match(prompt, /\{"id":"h1","list":"have-to-do \(an obligation\)","task":"Task a","score":90,"slice":"Career"\}/);
    assert.match(prompt, /\{"order":\["h3","h1","h2"\]\}/);
    assert.doesNotMatch(prompt, /"a"|"b"/);
    const check = rank.validateHeadReply({ order: ['H3', 'h1', 'h3', 'h9', 7] }, batch.aliases);
    assert.deepEqual(check.order, ['c', 'a', 'b', 'd']);
    assert.equal(check.usable, true);
    assert.deepEqual(rank.validateHeadReply(['h2'], batch.aliases).order, ['b', 'a', 'c', 'd']);
    const bad = rank.validateHeadReply('nope', batch.aliases);
    assert.equal(bad.usable, false);
    assert.deepEqual(bad.order, ['a', 'b', 'c', 'd']);
    const file = fresh();
    rank.applyHeadOrder(file, ['c', 'a', 'c'], 'k');
    assert.deepEqual([file.head, file.meta.headKey], [['c', 'a'], 'k']);
  });
});

describe('pacing', () => {
  const base = { now: noon, disabled: false, running: false, runs: null, candidates: 40, headDue: false };

  test('one turn per 10 minutes, 12 a day, never at night, never two at once; the one-time pass skips the limits', () => {
    assert.equal(rank.decideRankRun(base), 'rank');
    assert.equal(rank.decideRankRun({ ...base, candidates: 0, headDue: true }), 'head');
    assert.equal(rank.decideRankRun({ ...base, candidates: 0 }), 'idle');
    assert.equal(rank.decideRankRun({ ...base, disabled: true, unlimited: true }), 'disabled');
    assert.equal(rank.decideRankRun({ ...base, running: true, unlimited: true }), 'running');
    const night = new Date(2026, 10, 30, 23, 30);
    assert.equal(rank.decideRankRun({ ...base, now: night }), 'quiet');
    assert.equal(rank.decideRankRun({ ...base, now: new Date(2026, 10, 30, 7, 59) }), 'quiet');
    const runs = { day: '2026-11-30', count: 3, lastAt: new Date(noon.getTime() - 9 * M).toISOString() };
    assert.equal(rank.decideRankRun({ ...base, runs }), 'paced');
    assert.equal(rank.decideRankRun({ ...base, runs: { ...runs, lastAt: new Date(noon.getTime() - 10 * M).toISOString() } }), 'rank');
    const full = { day: '2026-11-30', count: 12, lastAt: '2026-11-30T00:00:00.000Z' };
    assert.equal(rank.decideRankRun({ ...base, runs: full }), 'limit');
    assert.equal(rank.decideRankRun({ ...base, runs: { ...full, day: '2026-11-29' } }), 'rank');
    assert.equal(rank.decideRankRun({ ...base, runs: { ...runs, count: 12 }, now: night, unlimited: true }), 'rank');
  });

  test('counting a turn: the one-time pass sets the pace only; a new day lets resting tasks try again', () => {
    const file: FarSideFile = fresh({ rankFailures: { tired: 3, trying: 1 }, meta: { rankRuns: { day: '2026-11-29', count: 12, lastAt: 'x' }, lastCompassPeriod: null, headKey: null } });
    rank.countRankRun(file, noon);
    assert.deepEqual(file.meta.rankRuns, { day: '2026-11-30', count: 1, lastAt: noon.toISOString() });
    assert.deepEqual({ ...file.rankFailures }, { trying: 1 });
    file.rankFailures.tired = 3;
    rank.countRankRun(file, new Date(noon.getTime() + M), true);
    assert.deepEqual(file.meta.rankRuns, { day: '2026-11-30', count: 1, lastAt: new Date(noon.getTime() + M).toISOString() });
    assert.equal(file.rankFailures.tired, 3, 'same day: still resting');
  });
});

describe('the runner', () => {
  const haveFile = path.join(tasksDir, 'have-to-do.json');
  /** 50 have-to-do and 20 want-to-do tasks with no date, plus dated ones that must never be sent. */
  const writeTasks = (edit: (have: Task[], want: Task[]) => void = () => {}) => {
    const have: Task[] = Array.from({ length: 50 }, (_, i) => ({ id: `h${i}`, text: `Have task ${i}` }));
    have.push({ id: 'dated', text: 'Pay rent DATED', dueDate: '2026-12-01' });
    have.push({ id: 'oa', text: 'Complete Acme OA DATED', notesMarkdown: '**Deadline:** not stated\n**Invited:** Mon, Nov 24, 2026, 3:15 PM' });
    have.push({ id: 'daily', text: 'Read DAILY', isDaily: true });
    have.push({ id: 'done', text: 'Finished DONE', completed: true });
    const want: Task[] = Array.from({ length: 20 }, (_, i) => ({ id: `w${i}`, text: `[Recharge] Want task ${i}` }));
    edit(have, want);
    writeFileSync(haveFile, JSON.stringify({ _comment: '', tasks: have }));
    writeFileSync(path.join(tasksDir, 'want-to-do.json'), JSON.stringify({ _comment: '', tasks: want }));
  };
  const turns: { message: string; sessionKey: string; timeoutMs: number }[] = [];
  let compass: FarCompass = { period: 'p1', focus: 'Land the job', notNow: 'Side quests', forAgents: 'Be brief.' };
  const deps = (reply: (message: string) => string | Promise<string>): FarRankDeps => ({
    available: () => true,
    compass: () => compass,
    turn: async (input) => { turns.push(input); return reply(input.message); },
  });
  /** Scores every task in a rank prompt from its number; orders a head prompt in reverse. */
  const judge = (message: string) => {
    if (/"order"/.test(message) && /\{"id":"h1"/.test(message)) {
      const aliases = [...message.matchAll(/\{"id":"(h\d+)"/g)].map((m) => m[1]);
      return JSON.stringify({ order: aliases.reverse() });
    }
    const out: Record<string, unknown> = {};
    for (const m of message.matchAll(/\{"id":"(t\d+)","list":"[^"]+","task":"([^"]+)"/g)) {
      const [, alias, text] = m;
      const n = Number(/(\d+)$/.exec(text)?.[1] ?? 0);
      out[alias] = { s: /Want/.test(text) ? 30 + n : 100 - n, slice: /Want/.test(text) ? 'recharge' : 'career', why: `because ${n}` };
    }
    return `Here:\n\`\`\`json\n${JSON.stringify(out)}\n\`\`\``;
  };
  const readFile = () => JSON.parse(readFileSync(path.join(tasksDir, 'far-side.json'), 'utf8')) as FarSideFile;

  beforeEach(() => {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(tasksDir, { recursive: true });
    writeTasks();
    turns.length = 0;
    compass = { period: 'p1', focus: 'Land the job', notNow: 'Side quests', forAgents: 'Be brief.' };
    delete process.env.FAR_RANK_DISABLED;
  });

  test('switched off, or without the CLI, it does nothing', async () => {
    process.env.FAR_RANK_DISABLED = '1';
    assert.equal((await runner.runFarRankIfDue(noon, deps(judge))).decision, 'disabled');
    delete process.env.FAR_RANK_DISABLED;
    assert.equal((await runner.runFarRankIfDue(noon, { ...deps(judge), available: () => false })).decision, 'no-cli');
    assert.equal(turns.length, 0);
  });

  test('the full pass over 70 tasks: three rank turns, one head turn, then idle; dated tasks never sent', async () => {
    const before = runner.loadFarSide(noon);
    assert.equal(before.tasks.length, 70);
    assert.ok(before.tasks.every((t) => !t.placed));
    assert.equal(before.tasks.find((t) => t.id === 'w0')!.slice, 'recharge');

    const progress: string[] = [];
    const totals = await runner.rankAll(deps(judge), (r) => progress.push(`${r.kind}:${r.decision}:${r.sent}`));
    assert.deepEqual(progress, ['rank:ranked:30', 'rank:ranked:30', 'rank:ranked:10', 'head:ordered:40']);
    assert.equal(totals.stopped, 'idle');
    assert.deepEqual([totals.turns, totals.rankTurns, totals.headTurns, totals.placed, totals.failedTurns], [4, 3, 1, 70, 0]);
    assert.equal(turns.length, 4);
    for (const turn of turns) {
      assert.doesNotMatch(turn.message, /DATED|DAILY|DONE/);
      assert.match(turn.sessionKey, /^agent:main:cron:journal-far-rank-\d+$/);
      assert.equal(turn.timeoutMs, 5 * M);
      assert.match(turn.message, /Land the job/);
    }
    assert.match(turns[1].message, /for calibration/, 'the second batch has anchors from the first');
    assert.doesNotMatch(turns[0].message, /for calibration/);

    const file = readFile();
    assert.equal(Object.keys(file.places).length, 70);
    assert.equal(file.places.h3.score, 97);
    assert.equal(file.places.h3.slice, 'career');
    assert.equal(file.places.w0.slice, 'recharge');
    assert.equal(file.head.length, 40);
    assert.equal(file.meta.lastCompassPeriod, 'p1');
    assert.equal(file.meta.rankRuns!.count, 0, 'the one-time pass does not use up the daily turns');

    const view = runner.loadFarSide(noon);
    // The head turn reversed the top 40 (h0…h39 by score), so h39 leads.
    assert.deepEqual(view.tasks.slice(0, 3).map((t) => t.id), ['h39', 'h38', 'h37']);
    assert.deepEqual(view.tasks.slice(40, 43).map((t) => t.id), ['h40', 'h41', 'h42']);
    assert.ok(view.tasks.every((t) => t.placed));

    assert.equal((await runner.runFarRankIfDue(new Date(), deps(judge), { unlimited: true })).decision, 'idle');
    // The pass set the pace (or, run at night, the quiet hours come first).
    assert.ok(['paced', 'quiet'].includes((await runner.runFarRankIfDue(new Date(), deps(judge))).decision));
    assert.equal(turns.length, 4);
  });

  test('paced on the ticks: one turn, then nothing for 10 minutes, then the next', async () => {
    const first = await runner.runFarRankIfDue(noon, deps(judge));
    assert.deepEqual([first.decision, first.kind, first.sent, first.placed], ['ranked', 'rank', 30, 30]);
    assert.equal((await runner.runFarRankIfDue(new Date(noon.getTime() + 5 * M), deps(judge))).decision, 'paced');
    assert.equal((await runner.runFarRankIfDue(new Date(noon.getTime() + 11 * M), deps(judge))).decision, 'ranked');
    assert.equal(readFile().meta.rankRuns!.count, 2);
    assert.equal((await runner.runFarRankIfDue(new Date(2026, 10, 30, 23, 30), deps(judge))).decision, 'quiet');
  });

  test('a bad reply counts failures and never throws; three in a row rest a task; a thrown turn is a failed turn', async () => {
    writeTasks((have, want) => { have.splice(0, 50, { id: 'x', text: 'Have task 1' }, { id: 'y', text: 'Have task 2' }); want.length = 0; });
    const bad = await runner.runFarRankIfDue(noon, deps(() => 'I could not decide.'));
    assert.deepEqual([bad.decision, bad.sent, bad.placed, bad.failed], ['failed', 2, 0, 2]);
    assert.deepEqual(readFile().rankFailures, { x: 1, y: 1 });
    const thrown = await runner.runFarRankIfDue(noon, deps(() => { throw new Error('gateway down'); }), { unlimited: true });
    assert.equal(thrown.decision, 'failed');
    assert.deepEqual(thrown.problems, ['gateway down']);
    // y is answered; x is left out a third time and rests.
    const partial = await runner.runFarRankIfDue(noon, deps(() => JSON.stringify({ t2: { s: 40, slice: 'life', why: 'ok' } })), { unlimited: true });
    assert.deepEqual([partial.decision, partial.placed, partial.failed], ['ranked', 1, 1]);
    assert.deepEqual(readFile().rankFailures, { x: 3 });
    // Nothing left to rank (x rests); one placed task is its own head, no turn needed.
    const n = turns.length;
    assert.equal((await runner.runFarRankIfDue(noon, deps(judge), { unlimited: true })).decision, 'idle');
    assert.equal(turns.length, n);
    // The next day x gets another try.
    const tomorrow = new Date(noon.getTime() + D);
    const again = await runner.runFarRankIfDue(tomorrow, deps(judge));
    assert.deepEqual([again.decision, again.sent], ['ranked', 1]);
    assert.deepEqual(readFile().rankFailures, {});
  });

  test('the one-time pass stops after three failed turns in a row', async () => {
    const totals = await runner.rankAll(deps(() => 'no'));
    assert.deepEqual([totals.stopped, totals.turns, totals.failedTurns], ['failures', 3, 3]);
  });

  test('an edited task is ranked again, alone; one edited while the turn runs is left for the next', async () => {
    await runner.rankAll(deps(judge));
    const h5 = (have: Task[]) => { have[5] = { id: 'h5', text: 'Have task 5, now with a call to make' }; };
    writeTasks(h5);
    const n = turns.length;
    const r = await runner.runFarRankIfDue(new Date(), deps(judge), { unlimited: true });
    assert.deepEqual([r.decision, r.sent, r.placed], ['ranked', 1, 1]);
    assert.match(turns[n].message, /now with a call to make/);
    assert.doesNotMatch(turns[n].message, /Have task 6"/);

    writeTasks((have) => { h5(have); have[7] = { id: 'h7', text: 'Have task 7, edited' }; });
    const during = await runner.runFarRankIfDue(new Date(), deps((message) => {
      writeTasks((have) => { h5(have); have[7] = { id: 'h7', text: 'Have task 7, edited twice' }; });
      return judge(message);
    }), { unlimited: true });
    assert.deepEqual([during.decision, during.sent, during.placed], ['failed', 1, 0]);
    const next = await runner.runFarRankIfDue(new Date(), deps(judge), { unlimited: true });
    assert.deepEqual([next.sent, next.placed], [1, 1]);
    assert.match(turns.at(-1)!.message, /edited twice/);
  });

  test('a new compass period ranks everything again; places of deleted tasks are forgotten', async () => {
    await runner.rankAll(deps(judge));
    compass = { ...compass, period: 'p2', focus: 'Ship the Journal' };
    writeTasks((have) => { have.splice(0, 1); });
    const r = await runner.runFarRankIfDue(new Date(), deps(judge), { unlimited: true });
    assert.deepEqual([r.decision, r.sent], ['ranked', 30]);
    assert.match(turns.at(-1)!.message, /Ship the Journal/);
    const file = readFile();
    assert.equal(file.meta.lastCompassPeriod, 'p2');
    assert.equal(file.places.h0, undefined);
    assert.ok(!file.head.includes('h0'));
    const totals = await runner.rankAll(deps(judge));
    assert.deepEqual([totals.rankTurns, totals.headTurns, totals.stopped], [2, 1, 'idle']);
  });

  test('a head reply it cannot read leaves the head as it was', async () => {
    writeTasks((have, want) => { have.splice(3); want.length = 0; });
    await runner.runFarRankIfDue(noon, deps(judge), { unlimited: true });
    const r = await runner.runFarRankIfDue(noon, deps(() => 'no idea'), { unlimited: true });
    assert.deepEqual([r.decision, r.kind], ['failed', 'head']);
    assert.deepEqual(readFile().head, []);
    const ok = await runner.runFarRankIfDue(noon, deps(judge), { unlimited: true });
    assert.equal(ok.decision, 'ordered');
    assert.deepEqual(readFile().head, ['h2', 'h1', 'h0']);
    assert.equal((await runner.runFarRankIfDue(noon, deps(judge), { unlimited: true })).decision, 'idle');
  });

  test('store helpers and the runner share the file', async () => {
    await runner.runFarRankIfDue(noon, deps(judge), { unlimited: true });
    store.mutateFarSide((d) => { d.origin.h1 = { by: 'openclaw', key: 'k', source: 'noticed', createdAt: noon.toISOString() }; });
    assert.equal(runner.loadFarSide(noon).tasks.find((t) => t.id === 'h1')!.theirs, true);
    store.approveTask('h1', noon);
    assert.equal(runner.loadFarSide(noon).tasks.find((t) => t.id === 'h1')!.theirs, false);
  });
});
