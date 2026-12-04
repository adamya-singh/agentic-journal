import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { practiceRoutes } from '../src/app/api/practice/handler.ts';
import { LEETCODE } from '../src/lib/leetcode/track.ts';
import { PracticeError } from '../src/lib/practice/error.ts';
import { practice } from '../src/lib/practice/practice.ts';
import type { Track } from '../src/lib/practice/track.ts';
import { trackOf } from '../src/lib/practice/tracks.ts';
import type { Attempt, Problem, SkillState } from '../src/lib/practice/types.ts';
import { TENSORTONIC } from '../src/lib/tensortonic/track.ts';

// Fixture problems of our own on a copy of each track, so these tests never depend on the real pools (TensorTonic's
// is replaced wholesale by another file).
const P = (slug: string, difficulty: Problem['difficulty'], topics: string[], order: number, paid = false, tool = 'NumPy'): Problem =>
  ({ slug, number: null, title: slug.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '), difficulty, topics, lists: [], order, paid, tool });
const FIXTURES: Problem[] = [
  P('broadcast-add', 'easy', ['tensors'], 1),
  P('masked-mean', 'easy', ['tensors'], 2),
  P('einsum-batched-matmul', 'medium', ['tensors', 'linear-algebra'], 0),
  P('pro-gather-scatter', 'easy', ['tensors'], 0, true, 'PyTorch'),
  P('softmax-stable', 'easy', ['losses', 'tensors'], 0),
  P('normal-sampling', 'easy', ['probability'], 0),
  P('bayes-update', 'medium', ['probability'], 1),
];
const TT: Track = { ...TENSORTONIC, pool: FIXTURES };
const LC: Track = {
  ...LEETCODE, account: { ...LEETCODE.account!, sync: async () => {} },     // never on the network here
  pool: [{ slug: 'two-sum', number: 1, title: 'Two Sum', difficulty: 'easy', topics: ['hashing', 'arrays'], lists: ['neetcode150'], order: 0, paid: false },
    { slug: 'best-time-to-buy-and-sell-stock', number: 121, title: 'Best Time', difficulty: 'easy', topics: ['arrays'], lists: ['neetcode150'], order: 0, paid: false }],
};
const tt = practice(TT);
const lc = practice(LC);

const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 0, 0);   // Dec <day> 2026, his local time
const NOW = at(3);
const skillsAt = (over: Record<string, Partial<SkillState>> = {}): Record<string, SkillState> =>
  Object.fromEntries(TT.topics.map((t) => [t.id, { score: 3, tried: 0, alone: 0, last: null, ...over[t.id] }]));

// ---- ROI on the machine learning map

test('with every topic at 3, the foundations that need nothing lead', () => {
  const ranked = tt.rankTopics(skillsAt(), NOW);
  assert.equal(ranked.length, 19);
  assert.deepEqual(ranked.slice(0, 3).map((r) => r.topic), ['tensors', 'probability', 'calculus']);
  assert.equal(ranked[0]!.readiness, 1);
  assert.equal(ranked[0]!.blockedBy, null);
  assert.match(ranked[0]!.why, /^Importance 10, you are at 3 of a target 10, and \d+ topics build on it\.$/);
  assert.equal(ranked[2]!.blockedBy, 'linear-algebra');
  // Every topic sits below each topic it needs that itself needs nothing.
  const at = new Map(ranked.map((r, i) => [r.topic, i]));
  for (const topic of TT.topics) for (const need of topic.needs) {
    if (tt.topicOf(need)!.needs.length > 0) continue;
    assert.ok(at.get(topic.id)! > at.get(need)!, `${topic.id} (${at.get(topic.id)}) above ${need} (${at.get(need)})`);
  }
});

test('candidates on a track with no lists: nothing said about lists, then study order and the pool\'s order', () => {
  const found = tt.candidatesFor('tensors', skillsAt(), [], FIXTURES, NOW);
  assert.deepEqual(found.map((c) => c.problem.slug), ['broadcast-add', 'masked-mean', 'einsum-batched-matmul']);
  assert.equal(found[0]!.why, 'Easy fits your 3.');
  assert.equal(found[2]!.why, 'Medium, a step above what your 3 calls for.');
  const mainly = tt.candidatesFor('linear-algebra', skillsAt(), [], FIXTURES, NOW);
  assert.equal(mainly[0]!.why, 'Medium, a step above what your 3 calls for. Mainly Array & tensor fluency.');
  // Problems without a number keep the pool's order on a tie.
  const twins = [P('b-second', 'easy', ['probability'], 0), P('a-first', 'easy', ['probability'], 0)];
  assert.deepEqual(tt.candidatesFor('probability', skillsAt(), [], twins, NOW).map((c) => c.problem.slug), ['b-second', 'a-first']);
});

test('a step uses the track\'s own fast minutes', () => {
  const tried = { difficulty: 'medium' as const, outcome: 'alone' as const, reported: true, wrong: null };
  // 28 min on a medium is fast on TensorTonic (30) and not on LeetCode (25).
  assert.ok(tt.stepFor({ ...tried, minutes: 28 }, 3) > lc.stepFor({ ...tried, minutes: 28 }, 3));
});

// ---- The store

let dir: string, previous: string | undefined;
beforeEach(() => {
  previous = process.env.BACKEND_DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tensortonic-test-'));
  process.env.BACKEND_DATA_DIR = dir;
});
afterEach(() => {
  if (previous === undefined) delete process.env.BACKEND_DATA_DIR;
  else process.env.BACKEND_DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});
const ttFile = () => path.join(dir, 'tensortonic', 'tensortonic.json');
const lcFile = () => path.join(dir, 'leetcode', 'leetcode.json');

test('paid problems are picked only when he has the paid plan', () => {
  assert.equal(tt.readStore().paidToo, false);
  const free = tt.ensureToday(NOW)!;
  assert.equal(free.slug, 'broadcast-add');
  assert.equal(free.url, 'https://www.tensortonic.com/problems/broadcast-add');
  assert.equal(free.tool, 'NumPy');
  let view = tt.viewOf(NOW);
  assert.deepEqual([view.paidToo, view.pool, view.locked], [false, FIXTURES.length - 1, 1]);
  assert.ok(!tt.digest(NOW).candidates.some((t) => (t.candidates as Problem[]).some((p) => p.paid)));
  assert.equal(tt.digest(NOW).paidToo, false);
  assert.throws(() => tt.setPick({ slug: 'pro-gather-scatter', topic: 'tensors', why: 'x', post: null }, NOW), /needs TensorTonic Pro/);
  const outsidePaid = { slug: 'pro-only', title: 'Pro Only', difficulty: 'easy', topics: ['tensors'], paid: true };
  assert.throws(() => tt.setPick({ slug: 'pro-only', topic: 'tensors', why: 'x', post: null, problem: outsidePaid }, NOW), /needs TensorTonic Pro/);
  // Repick never reaches it either.
  assert.ok(![tt.repick(NOW), tt.repick(NOW)].some((p) => p.slug === 'pro-gather-scatter'));

  tt.setPaidToo(true);
  view = tt.viewOf(NOW);
  assert.deepEqual([view.paidToo, view.pool, view.locked], [true, FIXTURES.length, 0]);
  assert.equal(tt.candidatesFor('tensors', skillsAt(), [], FIXTURES, NOW, true)[0]!.problem.slug, 'pro-gather-scatter');
  assert.equal(tt.ensureToday(at(4))!.slug, 'pro-gather-scatter');
  assert.equal(tt.digest(at(4)).paidToo, true);
  assert.equal(tt.setPick({ slug: 'pro-only', topic: 'tensors', why: 'x', post: null, problem: outsidePaid }, at(4)).slug, 'pro-only');
  // A file written before paidToo existed reads as false.
  const raw = JSON.parse(fs.readFileSync(ttFile(), 'utf8'));
  delete raw.paidToo;
  fs.writeFileSync(ttFile(), JSON.stringify(raw));
  assert.equal(tt.readStore().paidToo, false);
  assert.throws(() => tt.setPaidToo('yes' as unknown as boolean), PracticeError);
});

test('LeetCode keeps refusing Premium by default, naming it', () => {
  const premium: Track = { ...LC, pool: [...LC.pool, { slug: 'premium-one', number: 9001, title: 'Premium One', difficulty: 'easy', topics: ['arrays'], lists: [], order: 0, paid: true }] };
  assert.throws(() => practice(premium).setPick({ slug: 'premium-one', topic: 'arrays', why: 'x', post: null }, NOW), /needs LeetCode Premium/);
  assert.equal(practice(premium).viewOf(NOW).locked, 1);
});

test('a report on one track leaves the other track\'s file and scores untouched', () => {
  lc.setScore('graphs', 6, 'Did ten graph problems.', 'you', NOW);
  const lcBefore = fs.readFileSync(lcFile(), 'utf8');
  tt.ensureToday(NOW);
  tt.report({ outcome: 'alone', minutes: 12, note: '' }, NOW);
  assert.ok(tt.readStore().skills.tensors!.score > 3);
  assert.equal(fs.readFileSync(lcFile(), 'utf8'), lcBefore);
  assert.ok(Object.entries(lc.readStore().skills).every(([id, s]) => s.score === (id === 'graphs' ? 6 : 3)));
  assert.equal(lc.readStore().attempts.length, 0);

  const ttBefore = fs.readFileSync(ttFile(), 'utf8');
  lc.ensureToday(NOW);
  lc.report({ outcome: 'failed', minutes: 40, note: '' }, NOW);
  assert.equal(fs.readFileSync(ttFile(), 'utf8'), ttBefore);
  assert.equal(tt.readStore().attempts.length, 1);
  assert.equal(lc.viewOf(NOW).track.id, 'leetcode');
  assert.equal(tt.viewOf(NOW).track.id, 'tensortonic');
});

test('TensorTonic has no profile to read: username and sync are refused, and nothing shows an account', async () => {
  const refused = (e: unknown) => e instanceof PracticeError && e.status === 400 && /^TensorTonic has no public profile the Journal can read/.test(e.message);
  assert.throws(() => tt.setUsername('someone'), refused);
  await assert.rejects(tt.syncAccount(NOW), refused);
  await assert.rejects(tt.command('sync', []), refused);
  assert.doesNotMatch(tt.usage, /sync/);
  assert.match(lc.usage, /^leetcode\.ts digest \| sync \| pick/);
  const view = tt.viewOf(NOW);
  assert.deepEqual([view.track.account, view.username, view.account, view.accepted], [false, '', { syncedAt: null, error: null }, null]);
  assert.deepEqual(view.track, { id: 'tensortonic', name: 'TensorTonic', tiers: [...TT.tiers], lists: [], paidName: 'TensorTonic Pro', account: false, quickMinutes: [15, 30, 45, 60], problemUrl: 'https://www.tensortonic.com/problems/{slug}', more: true });
  assert.equal(tt.digest(NOW).account, null);
  assert.equal(fs.existsSync(ttFile()), false);
  assert.equal(trackOf('tensortonic'), TENSORTONIC);
  assert.equal(trackOf('toString'), undefined);
});

test('the API: username and sync refused, plan sets paidToo, GET carries the track', async () => {
  const { GET, POST } = practiceRoutes(TT);
  const post = (body: unknown) => POST(new NextRequest('http://127.0.0.1:3000/api/tensortonic', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' },
  }));
  for (const body of [{ action: 'username', username: 'someone' }, { action: 'sync' }]) {
    const res = await post(body);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /^TensorTonic has no public profile/);
  }
  const unknown = await (await post({ action: 'nope' })).json();
  assert.equal(unknown.error, 'Unknown change. Use report {outcome, minutes, note}, score {topic, score, why}, plan {paid}, repick, next.');
  const plan = await (await post({ action: 'plan', paid: true })).json();
  assert.equal(plan.data.paidToo, true);
  const got = await (await GET()).json();
  assert.equal(got.data.track.name, 'TensorTonic');
  assert.equal(got.data.pick.slug, 'pro-gather-scatter');
});

test('setPick: a problem from outside the pool comes without a number and may carry its tool', () => {
  tt.ensureToday(NOW);
  const flash = { slug: 'flash-attention-forward', title: 'Flash Attention Forward', difficulty: 'hard', topics: ['inference', 'transformers'], tool: 'Triton' };
  const pick = tt.setPick({ slug: 'flash-attention-forward', topic: 'inference', why: 'Inference pays next.', post: null, problem: flash }, NOW);
  assert.deepEqual([pick.number, pick.tool, pick.url, pick.by], [null, 'Triton', 'https://www.tensortonic.com/problems/flash-attention-forward', 'openclaw']);
  assert.deepEqual(tt.readStore().extra.map((p) => [p.slug, p.number, p.lists, p.paid, p.tool]), [['flash-attention-forward', null, [], false, 'Triton']]);
  assert.throws(() => tt.setPick({ slug: 'x-y', topic: 'tensors', why: 'x', post: null }, NOW), /give the whole problem \(slug, title, difficulty, topics, and tool/);
  assert.throws(() => tt.setPick({ slug: 'x-y', topic: 'tensors', why: 'x', post: null, problem: { ...flash, slug: 'x-y', topics: ['tensors'], lists: ['blind75'] } }, NOW), /TensorTonic problems are on no lists/);
  assert.throws(() => tt.setPick({ slug: 'x-y', topic: 'arrays', why: 'x', post: null }, NOW), /topic ids: tensors, linear-algebra/);
  // LeetCode still asks for the number.
  assert.throws(() => lc.setPick({ slug: 'lru-cache', topic: 'design', why: 'x', post: null, problem: { slug: 'lru-cache', title: 'LRU Cache', difficulty: 'medium', topics: ['design'] } }, NOW), /problem\.number/);
});

test('a problem with no number never leaks "null" or "undefined" into words', async () => {
  const strings = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
  const leaks = (value: unknown) => strings(value).filter((s) => /\b(null|undefined|NaN)\b/.test(s));

  const pick = tt.ensureToday(NOW)!;
  tt.report({ outcome: 'hint', minutes: 25, note: '' }, NOW);
  tt.ensureToday(at(4));
  tt.report({ outcome: 'alone', minutes: null, note: '' }, at(4));
  tt.setPick({ slug: 'no-number-here', topic: 'probability', why: 'Probability next.', post: null, problem: { slug: 'no-number-here', title: 'No Number Here', difficulty: 'medium', topics: ['probability'] } }, at(5));
  const unreported: Attempt = { ...tt.readStore().attempts[0]!, reported: false, wrong: 2 };
  assert.equal(tt.attemptWords(unreported), `Needed a hint on ${pick.title} (easy) in 25 min, after 2 wrong submissions (your TensorTonic account shows it accepted; not reported)`);
  assert.deepEqual(leaks([pick, tt.viewOf(at(5)), tt.digest(at(5)), tt.attemptWords(unreported), tt.candidatesFor('probability', skillsAt(), [], FIXTURES, NOW)]), []);
  assert.equal(await tt.command('view', []).then((v) => (v as { pick: { number: unknown } }).pick.number), null);
});
