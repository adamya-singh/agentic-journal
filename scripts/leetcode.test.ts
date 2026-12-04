import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { TOPICS, topicOf } from '../src/lib/leetcode/topics.ts';
import { PracticeError as LeetCodeError } from '../src/lib/practice/error.ts';
import { practice } from '../src/lib/practice/practice.ts';
import { STALE_DAYS, untriedRun } from '../src/lib/practice/store.ts';
import type { Attempt, Problem, SkillState } from '../src/lib/practice/types.ts';

// Small fixture problems of our own. The store's `./pool.ts` is swapped for them by a resolve hook, so these tests
// never read the real pool (and pass whether or not it exists yet).
const P = (slug: string, number: number, difficulty: Problem['difficulty'], topics: string[], lists: number, order: number, paid = false): Problem =>
  ({ slug, number, title: slug.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '), difficulty, topics, lists: (['neetcode150', 'blind75', 'grind75'] as const).slice(0, lists) as Problem['lists'], order, paid });
const FIXTURES: Problem[] = [
  P('best-time-to-buy-and-sell-stock', 121, 'easy', ['arrays'], 3, 0),
  P('product-of-array-except-self', 238, 'medium', ['arrays'], 3, 1),
  P('trapping-rain-water', 42, 'hard', ['arrays', 'two-pointers'], 3, 2),
  P('premium-arrays', 9001, 'easy', ['arrays'], 3, 0, true),
  P('two-sum', 1, 'easy', ['hashing', 'arrays'], 3, 0),
  P('contains-duplicate', 217, 'easy', ['hashing'], 2, 1),
  P('valid-anagram', 242, 'easy', ['hashing'], 3, 2),
  P('group-anagrams', 49, 'medium', ['hashing'], 2, 3),
  P('top-k-frequent-elements', 347, 'medium', ['heap', 'hashing'], 3, 0),
  P('rotate-image', 48, 'medium', ['math-geometry', 'arrays'], 2, 0),
];
const poolModule = `export const POOL = ${JSON.stringify(FIXTURES)};`;
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === './pool.ts' && context.parentURL && context.parentURL.includes('/lib/leetcode/'))
    return { url: 'data:text/javascript,' + ${JSON.stringify(encodeURIComponent(poolModule))}, shortCircuit: true };
  return next(specifier, context);
}`));
// The track is imported only now, after the hook, so that its `./pool.ts` is the fixtures.
const { LEETCODE } = await import('../src/lib/leetcode/track.ts');
const {
  candidatesFor, rankTopics, topicRoi, applyAttempt, stepFor, digest,
  ensureToday, readStore, recordAccount, repick, report, setPick, setScore, setUsername, viewOf,
} = practice(LEETCODE);

const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 0, 0);   // Dec <day> 2026, his local time
const NOW = at(3);
const skillsAt = (over: Record<string, Partial<SkillState>> = {}): Record<string, SkillState> =>
  Object.fromEntries(TOPICS.map((t) => [t.id, { score: 3, tried: 0, alone: 0, last: null, ...over[t.id] }]));
const ids = (skills: Record<string, SkillState>, now = NOW) => rankTopics(skills, now).map((r) => r.topic);
const attempt = (over: Partial<Attempt>): Attempt => ({
  at: NOW.toISOString(), date: '2026-12-03', slug: 'two-sum', title: 'Two Sum', difficulty: 'easy', topics: ['hashing', 'arrays'],
  outcome: 'alone', minutes: 20, note: '', reported: true, wrong: null, ...over,
});

// ---- ROI

test('the target rises with importance and the gap is what is left to it', () => {
  const skills = skillsAt({ arrays: { score: 3 }, 'math-geometry': { score: 8 } });
  const arrays = topicRoi(topicOf('arrays')!, skills, NOW);
  assert.equal(arrays.target, 10);
  assert.equal(arrays.gap, 7);
  const math = topicRoi(topicOf('math-geometry')!, skills, NOW);
  assert.equal(math.target, 7);
  assert.equal(math.gap, 0);
});

test('with every topic at 3, arrays then hashing lead, and graphs waits on trees and hashing', () => {
  const ranked = rankTopics(skillsAt(), NOW);
  assert.deepEqual(ranked.slice(0, 2).map((r) => r.topic), ['arrays', 'hashing']);
  const graphs = ranked.findIndex((r) => r.topic === 'graphs');
  assert.ok(graphs >= 6, `graphs is at ${graphs}`);
  assert.equal(ranked[graphs]!.readiness, 0.25);          // two needed topics at 3: half each
  assert.ok(['trees', 'hashing'].includes(ranked[graphs]!.blockedBy!));
  const hashing = ranked[1]!;
  assert.equal(hashing.readiness, 0.5);                   // arrays at 3 halves it
  assert.equal(hashing.blockedBy, 'arrays');
  assert.equal(ranked[0]!.readiness, 1);
  assert.equal(ranked[0]!.blockedBy, null);
  assert.ok(ranked[0]!.unlocks > hashing.unlocks && hashing.unlocks > 1);
  assert.equal(ranked[0]!.why, 'Importance 10, you are at 3 of a target 10, and 17 topics build on it.');
  assert.match(hashing.why, /Arrays & strings at 3 holds it back\.$/);
});

test('a needed topic at 6 or more is no drag, and a solid topic no longer gets the unlock bonus', () => {
  const skills = skillsAt({ arrays: { score: 6 } });
  const hashing = topicRoi(topicOf('hashing')!, skills, NOW);
  assert.equal(hashing.readiness, 1);
  assert.equal(hashing.blockedBy, null);
  assert.equal(topicRoi(topicOf('arrays')!, skills, NOW).unlocks, 1);
});

test('once arrays and hashing are at 7.5, the top moves on to the core topics that waited on them', () => {
  const before = ids(skillsAt());
  const after = ids(skillsAt({ arrays: { score: 7.5 }, hashing: { score: 7.5 } }));
  assert.ok(after.indexOf('arrays') >= 5 && after.indexOf('hashing') >= 5, after.join(' '));
  assert.equal(topicOf(after[0]!)!.tier, 'core');
  for (const id of ['stack', 'two-pointers']) {
    assert.ok(after.indexOf(id) < 3, `${id} at ${after.indexOf(id)}`);
    assert.ok(after.indexOf(id) < before.indexOf(id));
  }
});

test('a topic at its target practised yesterday ranks near the bottom', () => {
  const ranked = rankTopics(skillsAt({ 'two-pointers': { score: 9, last: '2026-12-02' } }), NOW);
  const index = ranked.findIndex((r) => r.topic === 'two-pointers');
  assert.ok(index >= ranked.length - 2, `at ${index}`);
  assert.ok(ranked[index]!.roi < 1);
  assert.match(ranked[index]!.why, /At its target; last practised yesterday\.$/);
});

test('upkeep brings a topic at its target round again, never above a weak core topic', () => {
  const solid = Object.fromEntries(TOPICS.map((t) => [t.id, { score: 5 + t.importance / 2, last: '2026-12-02' }]));
  // Everything at its target: the one practised longest ago comes first.
  const allDone = ids(skillsAt({ ...solid, greedy: { score: 8, last: '2026-11-01' } }));
  assert.equal(allDone[0], 'greedy');
  // A core topic at 4 practised yesterday still beats an at-target topic never practised.
  const ranked = ids(skillsAt({ ...solid, 'bit-manipulation': { score: 6.5, last: null }, 'binary-search': { score: 4, last: '2026-12-02' } }));
  assert.deepEqual(ranked.slice(0, 2), ['binary-search', 'bit-manipulation']);
});

// ---- Candidates

test('candidates: the topic\'s own problems, never Premium, easy first at a low score, more lists then study order', () => {
  const found = candidatesFor('hashing', skillsAt(), [], FIXTURES, NOW);
  assert.deepEqual(found.map((c) => c.problem.slug), ['two-sum', 'valid-anagram', 'contains-duplicate', 'group-anagrams']);
  assert.ok(found.every((c) => !c.again));
  assert.match(found[0]!.why, /^Easy fits your 3; on all three lists\.$/);
  assert.ok(!candidatesFor('arrays', skillsAt(), [], FIXTURES, NOW).some((c) => c.problem.paid));
});

test('candidates: solved alone is gone; failed comes back after 4 days and a hint after 7, ahead of new ones', () => {
  const tries = [
    attempt({ slug: 'two-sum', outcome: 'alone', date: '2026-11-01' }),
    attempt({ slug: 'valid-anagram', outcome: 'failed', date: '2026-11-29' }),     // 4 days ago
    attempt({ slug: 'contains-duplicate', outcome: 'hint', date: '2026-11-28' }),  // 5 days ago: not yet
  ];
  const found = candidatesFor('hashing', skillsAt(), tries, FIXTURES, NOW);
  assert.deepEqual(found.map((c) => [c.problem.slug, c.again]), [['valid-anagram', true], ['group-anagrams', false]]);
  assert.match(found[0]!.why, /^Could not solve it on 2026-11-29/);
  const later = candidatesFor('hashing', skillsAt(), tries, FIXTURES, at(5));
  assert.deepEqual(later.map((c) => c.problem.slug), ['valid-anagram', 'contains-duplicate', 'group-anagrams']);
  // The last attempt decides: failed, then solved alone, is done.
  const solvedLater = [...tries, attempt({ slug: 'valid-anagram', outcome: 'alone', date: '2026-12-02' })];
  assert.ok(!candidatesFor('hashing', skillsAt(), solvedLater, FIXTURES, NOW).some((c) => c.problem.slug === 'valid-anagram'));
});

test('candidates: the difficulty fits the score, and the nearest one when it is used up', () => {
  const mid = candidatesFor('arrays', skillsAt({ arrays: { score: 5 } }), [], FIXTURES, NOW);
  assert.equal(mid[0]!.problem.slug, 'product-of-array-except-self');
  const noMedium = candidatesFor('arrays', skillsAt({ arrays: { score: 5 } }), [attempt({ slug: 'product-of-array-except-self', outcome: 'alone' })], FIXTURES, NOW);
  assert.deepEqual(noMedium.map((c) => c.problem.slug), ['trapping-rain-water', 'best-time-to-buy-and-sell-stock']);   // harder first on a tie
  assert.match(noMedium[0]!.why, /^Hard, a step above what your 5 calls for; on all three lists\.$/);
  assert.equal(candidatesFor('arrays', skillsAt({ arrays: { score: 8 } }), [], FIXTURES, NOW)[0]!.problem.slug, 'trapping-rain-water');
});

test('candidates: with none of its own left, problems that list the topic at all', () => {
  const found = candidatesFor('two-pointers', skillsAt(), [], FIXTURES, NOW);
  assert.deepEqual(found.map((c) => c.problem.slug), ['trapping-rain-water']);
  assert.match(found[0]!.why, /Mainly Arrays & strings\.$/);
  assert.deepEqual(candidatesFor('tries', skillsAt(), [], FIXTURES, NOW), []);
});

// ---- Scores

test('solved alone: up, more above his level than below, faster and cleaner counts more', () => {
  const step = (over: Partial<Attempt>, score = 3) => stepFor({ ...attempt({}), ...over }, score);
  const easyAtNine = step({ difficulty: 'easy', minutes: 20 }, 9);
  const hardAtThree = step({ difficulty: 'hard', minutes: 50 }, 3);
  assert.ok(easyAtNine >= 0.25 && easyAtNine < 0.3, String(easyAtNine));
  assert.ok(hardAtThree > 1 && hardAtThree <= 1.2, String(hardAtThree));
  assert.ok(step({ minutes: 12 }) > step({ minutes: 20 }));                    // easy <= 15 min
  assert.ok(step({ minutes: 31 }) < step({ minutes: 20 }));                    // over twice that
  assert.ok(Math.abs(step({ wrong: 4 }) - step({}) * 0.8) < 1e-9);
  assert.ok(Math.abs(step({ reported: false }) - step({}) * 0.7) < 1e-9);
});

test('a hint gains a little only above his level; failing below it costs most', () => {
  const step = (over: Partial<Attempt>, score: number) => stepFor({ ...attempt({}), ...over }, score);
  assert.equal(step({ outcome: 'hint', difficulty: 'medium' }, 3), 0.15);
  assert.equal(step({ outcome: 'hint', difficulty: 'easy' }, 5), -0.3);
  const failEasyAtEight = step({ outcome: 'failed', difficulty: 'easy' }, 8);
  const failHardAtThree = step({ outcome: 'failed', difficulty: 'hard' }, 3);
  assert.ok(failEasyAtEight <= -0.95 && failEasyAtEight >= -1, String(failEasyAtEight));
  assert.ok(failHardAtThree >= -0.2 - 1e-9 && failHardAtThree < 0, String(failHardAtThree));
});

test('applyAttempt: the main topic takes the step, the others half; counts, day and why are kept, within 1-10', () => {
  const skills = skillsAt({ hashing: { score: 3, tried: 2, alone: 1 }, arrays: { score: 9.9 } });
  const { skills: next, changes } = applyAttempt(skills, attempt({ minutes: 12 }), NOW);
  const step = stepFor(attempt({ minutes: 12 }), 3);
  assert.equal(next.hashing!.score, Math.round((3 + step) * 10) / 10);
  assert.equal(next.arrays!.score, 10);                                         // clamped
  assert.deepEqual([next.hashing!.tried, next.hashing!.alone, next.hashing!.last], [3, 2, '2026-12-03']);
  assert.deepEqual([next.arrays!.tried, next.arrays!.alone], [1, 1]);
  assert.equal(skills.hashing!.score, 3);                                       // the given record is not changed
  assert.equal(changes.length, 2);
  assert.equal(changes[0]!.why, 'Solved Two Sum (easy) alone in 12 min');
  assert.deepEqual([changes[0]!.by, changes[0]!.slug, changes[0]!.from], ['report', 'two-sum', 3]);
  const low = applyAttempt(skillsAt({ hashing: { score: 1 } }), attempt({ outcome: 'failed' }), NOW).skills;
  assert.equal(low.hashing!.score, 1);
});

// ---- The store

let dir: string, previous: string | undefined;
beforeEach(() => {
  previous = process.env.BACKEND_DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leetcode-test-'));
  process.env.BACKEND_DATA_DIR = dir;
});
afterEach(() => {
  if (previous === undefined) delete process.env.BACKEND_DATA_DIR;
  else process.env.BACKEND_DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});
const file = () => path.join(dir, 'leetcode', 'leetcode.json');
const goodPost = () => ({
  title: 'Best Time to Buy and Sell Stock', tldr: 'One pass with a running minimum: the habit every array question builds on.',
  sections: [
    { name: 'Why this one', gist: 'Arrays pay most today.', story: [{ kind: 'text', text: 'You are at 3 of 10.' }], detail: [] },
    { name: 'If you get stuck', gist: 'Three nudges, smallest first. Zoom in only when you are stuck.',
      story: [{ kind: 'table', head: ['Nudge', 'Question'], rows: [['1', 'What do you need to remember?']] }], detail: [{ kind: 'listing', text: 'O(n) time, O(1) space' }] },
  ],
});

test('a machine with no record starts every topic at 3 and writes nothing until something changes', () => {
  const s = readStore();
  assert.equal(Object.keys(s.skills).length, TOPICS.length);
  assert.ok(Object.values(s.skills).every((k) => k.score === 3 && k.last === null));
  assert.equal(viewOf(NOW).pick, null);
  assert.equal(fs.existsSync(file()), false);
  // A topic missing from an older file shows up at the starting score.
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ version: 1, username: '', skills: { arrays: { score: 6, tried: 1, alone: 1, last: null } }, changes: [], attempts: [], days: [], extra: [], account: { syncedAt: null, error: null, submissions: [] } }));
  assert.equal(readStore().skills.arrays!.score, 6);
  assert.equal(readStore().skills.graphs!.score, 3);
});

test('ensureToday: the rule picks the best problem of the top topic once a day', () => {
  const pick = ensureToday(NOW)!;
  assert.equal(pick.slug, 'best-time-to-buy-and-sell-stock');
  assert.equal(pick.topic, 'arrays');
  assert.equal(pick.by, 'journal');
  assert.equal(pick.post, null);
  assert.equal(pick.url, 'https://leetcode.com/problems/best-time-to-buy-and-sell-stock/');
  assert.match(pick.why, /^Importance 10, you are at 3 of a target 10, and 17 topics build on it\. Easy fits/);
  assert.ok(fs.existsSync(file()));
  assert.deepEqual(ensureToday(at(3, 18)), pick);                              // same day: the same pick
  assert.equal(ensureToday(at(4))!.date, '2026-12-04');
  assert.equal(readStore().days.length, 2);
});

test('ensureToday: a problem left untried on the last 3 days with a pick sits a day out, then comes back', () => {
  for (const day of [1, 2]) assert.equal(ensureToday(at(day))!.slug, 'best-time-to-buy-and-sell-stock');
  assert.equal(ensureToday(at(3))!.slug, 'best-time-to-buy-and-sell-stock');     // two untried days: still the best problem
  // Picks on days that are not next to each other count: the last three days that have one.
  const rested = ensureToday(at(5))!;
  assert.equal(rested.slug, 'product-of-array-except-self');                       // arrays' next candidate
  assert.equal(rested.topic, 'arrays');
  assert.match(rested.why, / Best Time To Buy And Sell Stock went untried 3 days running, so a fresh one today\.$/);
  assert.deepEqual(rested.passed, ['best-time-to-buy-and-sell-stock']);
  assert.equal(repick(at(5)).slug, 'trapping-rain-water');                         // asking for another does not bring it back today
  // The next day the last three picks are no longer all the same problem: it is eligible again.
  const back = ensureToday(at(6))!;
  assert.equal(back.slug, 'best-time-to-buy-and-sell-stock');
  assert.doesNotMatch(back.why, /untried/);
  assert.equal(back.passed, undefined);
});

test('untriedRun: a try on one of the days ends the run there', () => {
  for (const day of [1, 2, 3]) ensureToday(at(day));
  const s = readStore();
  assert.deepEqual(untriedRun(s, '2026-12-04'), { slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time To Buy And Sell Stock', days: 3 });
  assert.deepEqual(untriedRun(s, '2026-12-03'), { slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time To Buy And Sell Stock', days: 2 });
  s.attempts.push(attempt({ slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time', date: '2026-12-02', outcome: 'failed' }));
  assert.equal(untriedRun(s, '2026-12-04')!.days, 1);                              // only Dec 3 is untried since
  s.attempts.push(attempt({ slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time', date: '2026-12-03', outcome: 'failed' }));
  assert.equal(untriedRun(s, '2026-12-04'), null);
  assert.equal(untriedRun(s, '2026-12-01'), null);                                 // no pick before it
  assert.equal(STALE_DAYS, 3);
});

test('digest: yesterday\'s pick whole, its post too, and how many days with a pick in a row left it untried', async () => {
  ensureToday(at(1));
  setPick({ slug: 'best-time-to-buy-and-sell-stock', topic: 'arrays', why: 'Arrays pay most.', post: goodPost() }, at(2));
  const seen = digest(NOW).yesterday!;
  assert.equal(seen.pick.slug, 'best-time-to-buy-and-sell-stock');
  assert.deepEqual(seen.pick.post, readStore().days.find((d) => d.date === '2026-12-02')!.post);
  assert.equal(seen.pick.post!.sections.length, 2);
  assert.equal(seen.done, false);
  assert.equal(seen.untriedDays, 2);
});

test('setPick: OpenClaw\'s pick replaces the rule\'s, validated; outside the pool it brings the whole problem', () => {
  ensureToday(NOW);
  const pick = setPick({ slug: 'two-sum', topic: 'hashing', why: 'Hashing is next.', post: goodPost() }, NOW);
  assert.equal(pick.by, 'openclaw');
  assert.equal(pick.title, 'Two Sum');
  assert.deepEqual(pick.passed, ['best-time-to-buy-and-sell-stock']);
  assert.equal(viewOf(NOW).pick!.post!.sections.length, 2);

  assert.throws(() => setPick({ slug: 'lru-cache', topic: 'design', why: 'x', post: null }, NOW), /not in the pool/);
  assert.throws(() => setPick({ slug: 'premium-arrays', topic: 'arrays', why: 'x', post: null }, NOW), /Premium/);
  assert.throws(() => setPick({ slug: 'two-sum', topic: 'graphs', why: 'x', post: null }, NOW), /does not train "graphs"/);
  assert.throws(() => setPick({ slug: 'two-sum', topic: 'nope', why: 'x', post: null }, NOW), /topic ids/);
  const withCommand = goodPost();
  (withCommand.sections[0]!.story as unknown[]).push({ kind: 'command', text: 'npm test' });
  assert.throws(() => setPick({ slug: 'two-sum', topic: 'hashing', why: 'x', post: withCommand }, NOW), /only text, listing and table/);
  const badTable = goodPost();
  badTable.sections[1]!.story = [{ kind: 'table', head: ['A', 'B'], rows: [['only one']] }];
  assert.throws(() => setPick({ slug: 'two-sum', topic: 'hashing', why: 'x', post: badTable }, NOW), /has 1 cells/);

  const lru = { slug: 'lru-cache', number: 146, title: 'LRU Cache', difficulty: 'medium', topics: ['design', 'linked-list'] };
  const outside = setPick({ slug: 'lru-cache', topic: 'design', why: 'Anthropic asks practical builds.', post: null, problem: lru }, NOW);
  assert.equal(outside.number, 146);
  assert.deepEqual(readStore().extra.map((p) => [p.slug, p.lists.length, p.paid]), [['lru-cache', 0, false]]);
  assert.deepEqual(outside.passed, ['best-time-to-buy-and-sell-stock', 'two-sum']);
  assert.equal(viewOf(NOW).pool, FIXTURES.filter((p) => !p.paid).length + 1);

  report({ outcome: 'alone', minutes: 30, note: '' }, NOW);
  assert.throws(() => setPick({ slug: 'two-sum', topic: 'hashing', why: 'x', post: null }, NOW), (e: unknown) => e instanceof LeetCodeError && e.status === 409 && /already tried today's problem \(LRU Cache\)/.test(e.message));
});

test('repick: the next candidate not already picked today, refused once he has tried it', () => {
  const first = ensureToday(NOW)!;
  const second = repick(NOW);
  assert.notEqual(second.slug, first.slug);
  assert.equal(second.slug, 'product-of-array-except-self');                   // arrays' next, the nearest difficulty left
  const third = repick(NOW);
  assert.equal(third.slug, 'trapping-rain-water');
  assert.deepEqual(third.passed, [first.slug, second.slug]);
  const fourth = repick(NOW);                                                   // arrays used up today: the next topic
  assert.equal(fourth.topic, 'hashing');
  report({ outcome: 'hint', minutes: null, note: '' }, NOW);
  assert.throws(() => repick(NOW), (e: unknown) => e instanceof LeetCodeError && e.status === 409);
});

test('report: moves the scores; a second report the same day replaces the first without counting twice', () => {
  setPick({ slug: 'two-sum', topic: 'hashing', why: 'x', post: null }, NOW);
  report({ outcome: 'alone', minutes: 10, note: 'easy one' }, NOW);
  const afterAlone = readStore();
  assert.ok(afterAlone.skills.hashing!.score > 3);
  assert.equal(afterAlone.attempts.length, 1);
  report({ outcome: 'failed', minutes: 40, note: 'mis-pressed' }, at(3, 10));
  const s = readStore();
  const fresh = applyAttempt(Object.fromEntries(TOPICS.map((t) => [t.id, { score: 3, tried: 0, alone: 0, last: null }])),
    attempt({ outcome: 'failed', minutes: 40 }), NOW).skills;
  assert.equal(s.skills.hashing!.score, fresh.hashing!.score);
  assert.equal(s.skills.arrays!.score, fresh.arrays!.score);
  assert.deepEqual([s.skills.hashing!.tried, s.skills.hashing!.alone], [1, 0]);
  assert.equal(s.attempts.length, 1);
  assert.equal(s.attempts[0]!.outcome, 'failed');
  assert.equal(s.changes.filter((c) => c.by === 'report').length, 2);           // hashing and arrays, once each
  const view = viewOf(NOW);
  assert.equal(view.attempt!.note, 'mis-pressed');
  assert.equal(view.streak, 1);
  assert.throws(() => report({ outcome: 'maybe' }, NOW), /outcome/);
});

test('setScore and setUsername', () => {
  setScore('graphs', 6.04, 'Did ten graph problems at school.', 'you', NOW);
  assert.equal(readStore().skills.graphs!.score, 6);
  assert.deepEqual(viewOf(NOW).changes[0], { at: NOW.toISOString(), topic: 'graphs', from: 3, to: 6, why: 'Did ten graph problems at school.', by: 'you', slug: null });
  assert.throws(() => setScore('graphs', 11, 'x', 'you', NOW), /1 to 10/);
  assert.throws(() => setScore('nope', 5, 'x', 'you', NOW), /no topic "nope"/);
  assert.throws(() => setScore('graphs', 5, '', 'openclaw', NOW), /Say why/);
  assert.equal(setUsername('https://leetcode.com/u/some_user/'), 'some_user');
  assert.equal(readStore().username, 'some_user');
  assert.throws(() => setUsername('not a name!'), /username/);
});

test('recordAccount: unreported accepted submissions become attempts once; today\'s pick waits for his report', () => {
  setUsername('someone');
  ensureToday(at(2));                                                           // yesterday: best-time
  setPick({ slug: 'two-sum', topic: 'hashing', why: 'x', post: null }, NOW);    // today: two-sum
  const iso = (day: number, hour: number) => at(day, hour).toISOString();
  const subs = [
    { slug: 'two-sum', title: 'Two Sum', at: iso(3, 8), status: 'Accepted', lang: 'python3' },
    { slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time', at: iso(2, 21), status: 'Accepted', lang: 'python3' },
    { slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time', at: iso(2, 20), status: 'Wrong Answer', lang: 'python3' },
    { slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time', at: iso(2, 19), status: 'Time Limit Exceeded', lang: 'python3' },
    { slug: 'group-anagrams', title: 'Group Anagrams', at: iso(1, 12), status: 'Accepted', lang: 'python3' },
    { slug: 'not-in-the-pool', title: 'Elsewhere', at: iso(1, 13), status: 'Accepted', lang: 'python3' },
  ];
  const made = recordAccount(subs, null, NOW);
  assert.deepEqual(made.map((a) => [a.slug, a.date, a.outcome, a.reported, a.wrong]), [
    ['group-anagrams', '2026-12-01', 'alone', false, 0],
    ['best-time-to-buy-and-sell-stock', '2026-12-02', 'alone', false, 2],
  ]);
  assert.equal(recordAccount(subs, null, at(3, 10)).length, 0);                // once each
  const view = viewOf(NOW);
  assert.equal(view.attempt, null);
  assert.equal(view.accepted!.slug, 'two-sum');                                 // shown, waiting for his report
  assert.equal(view.streak, 2);                                                 // Dec 1 and 2, ending yesterday
  assert.equal(view.solved, 2);
  assert.ok(readStore().changes.some((c) => c.by === 'account' && c.slug === 'group-anagrams' && /not reported/.test(c.why)));
  assert.equal(readStore().account.submissions.length, 6);
  // His report on today's pick takes the place of the accepted one; the next day it is not taken again.
  report({ outcome: 'alone', minutes: 14, note: '' }, NOW);
  assert.equal(viewOf(NOW).accepted, null);
  assert.equal(recordAccount(subs, null, at(4)).length, 0);
  // A failure is kept in plain words and keeps what was read before.
  recordAccount(null, 'LeetCode did not answer within 10 seconds.', at(4));
  assert.equal(viewOf(at(4)).account.error, 'LeetCode did not answer within 10 seconds.');
  assert.equal(readStore().account.submissions.length, 6);
});

test('the record keeps the last 90 days and 400 changes', () => {
  for (let i = 0; i < 95; i++) ensureToday(new Date(2026, 0, 1 + i, 9));
  assert.equal(readStore().days.length, 90);
  for (let i = 0; i < 205; i++) setScore('graphs', i % 2 ? 4 : 5, 'flip', 'you', NOW);
  for (let i = 0; i < 200; i++) setScore('trees', i % 2 ? 4 : 5, 'flip', 'you', NOW);
  assert.equal(readStore().changes.length, 400);
});
