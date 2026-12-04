// The daily LeetCode practice on disk: leetcode/leetcode.json under the backend data dir. His score on each topic,
// every change to it with the reason, his attempts, the problem of each day, problems OpenClaw brought from outside
// the pool, and what his public LeetCode profile last showed.
//
// Every function here is synchronous on purpose (as the experiments' store): Node runs each to completion, so two
// requests in this process can't interleave a read-modify-write of the file.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { backendDataDir, writeJsonFileAtomic } from '../backend-data.ts';
import { post as postSchema, postProblem } from '../experiments/writeups.ts';
import { POOL } from './pool.ts';
import { candidatesFor, localDay, rankTopics } from './roi.ts';
import { applyAttempt } from './score.ts';
import { START_SCORE, TOPICS, topicOf } from './topics.ts';
import {
  OUTCOMES, PROBLEM_LISTS,
  type AccountSubmission, type Attempt, type DayPick, type LeetCodeStore, type LeetCodeView, type Outcome, type Problem, type ScoreChange, type SkillState,
} from './types.ts';

export class LeetCodeError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const KEEP_CHANGES = 400;
const KEEP_DAYS = 90;
const KEEP_SUBMISSIONS = 100;

const storeFile = () => path.join(backendDataDir(), 'leetcode', 'leetcode.json');
const blankSkill = (): SkillState => ({ score: START_SCORE, tried: 0, alone: 0, last: null });
const emptyStore = (): LeetCodeStore => ({
  version: 1, username: '', skills: {}, changes: [], attempts: [], days: [], extra: [],
  account: { syncedAt: null, error: null, submissions: [] },
});
const one = (n: number) => Math.round(n * 10) / 10;
const clampScore = (n: number) => one(Math.min(10, Math.max(1, n)));
export const todayOf = (now: Date) => localDay(now);
export const problemUrl = (slug: string) => `https://leetcode.com/problems/${slug}/`;

/** The record. A missing file reads as an empty one with every topic at the starting score; topics added later start there too. */
export function readStore(): LeetCodeStore {
  let store: LeetCodeStore;
  try {
    store = { ...emptyStore(), ...(JSON.parse(fs.readFileSync(storeFile(), 'utf8')) as Partial<LeetCodeStore>) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new LeetCodeError('The LeetCode record could not be read. Check leetcode/leetcode.json.', 500);
    store = emptyStore();
  }
  store.account = { ...emptyStore().account, ...store.account };
  for (const topic of TOPICS) store.skills[topic.id] ??= blankSkill();
  return store;
}
function writeStore(store: LeetCodeStore) {
  store.changes = store.changes.slice(-KEEP_CHANGES);
  store.days = store.days.slice(-KEEP_DAYS);
  store.account.submissions = store.account.submissions.slice(0, KEEP_SUBMISSIONS);
  writeJsonFileAtomic(storeFile(), store);
}

/** Every problem that can be named: the pool, then what OpenClaw brought from outside it. */
export function problemsOf(store: LeetCodeStore): Problem[] {
  const inPool = new Set(POOL.map((p) => p.slug));
  return [...POOL, ...store.extra.filter((p) => !inPool.has(p.slug))];
}
const findProblem = (store: LeetCodeStore, slug: string) => problemsOf(store).find((p) => p.slug === slug);
const pickOf = (store: LeetCodeStore, date: string) => store.days.find((d) => d.date === date) ?? null;
/** His try at a day's pick, once there is one. */
const attemptAt = (store: LeetCodeStore, pick: DayPick | null) =>
  pick ? store.attempts.find((a) => a.date === pick.date && a.slug === pick.slug) ?? null : null;
const sortAttempts = (store: LeetCodeStore) => store.attempts.sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));

/** The rule's pick: the topic with the highest ROI that has a problem left, and its best problem. */
function rulePick(store: LeetCodeStore, now: Date, skip: Set<string>): DayPick | null {
  const problems = problemsOf(store);
  for (const roi of rankTopics(store.skills, now)) {
    const candidate = candidatesFor(roi.topic, store.skills, store.attempts, problems, now).find((c) => !skip.has(c.problem.slug));
    if (!candidate) continue;
    const p = candidate.problem;
    return {
      date: todayOf(now), slug: p.slug, number: p.number, title: p.title, difficulty: p.difficulty, url: problemUrl(p.slug),
      topic: roi.topic, why: `${roi.why} ${candidate.why}`, by: 'journal', pickedAt: now.toISOString(), post: null,
    };
  }
  return null;
}
function placePick(store: LeetCodeStore, pick: DayPick) {
  store.days = store.days.filter((d) => d.date !== pick.date);
  store.days.push(pick);
  store.days.sort((a, b) => a.date.localeCompare(b.date));
}

/** A problem picked this many days running with no try at it is given a rest: a fresh one is easier to start. */
export const STALE_DAYS = 3;
/**
 * The problem the last days with a pick (before `today`) all picked, newest first, and how many of them in a row
 * picked it with no try at it that day. Null when there is no earlier pick, or the latest was tried.
 */
export function untriedRun(store: LeetCodeStore, today: string): { slug: string; title: string; days: number } | null {
  const before = store.days.filter((d) => d.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const latest = before[0];
  if (!latest) return null;
  let days = 0;
  for (const day of before) {
    if (day.slug !== latest.slug || attemptAt(store, day)) break;
    days++;
  }
  return days > 0 ? { slug: latest.slug, title: latest.title, days } : null;
}
/**
 * The rule's pick for a day with none yet. A problem he left untried on each of the last STALE_DAYS days with a pick
 * sits today out for the next candidate; it is eligible again once another day has come between.
 */
function rulePickToday(store: LeetCodeStore, now: Date): DayPick | null {
  const best = rulePick(store, now, new Set());
  const run = untriedRun(store, todayOf(now));
  if (!best || !run || run.days < STALE_DAYS || best.slug !== run.slug) return best;
  const next = rulePick(store, now, new Set([run.slug]));
  if (!next) return best;
  next.why = `${next.why} ${run.title} went untried ${run.days} days running, so a fresh one today.`;
  next.passed = [run.slug];
  return next;
}

/** Today's pick. When there is none yet, the rule picks one (OpenClaw's morning pass replaces it with its own). */
export function ensureToday(now = new Date()): DayPick | null {
  const store = readStore();
  const had = pickOf(store, todayOf(now));
  if (had) return had;
  const pick = rulePickToday(store, now);
  if (!pick) return null;
  placePick(store, pick);
  writeStore(store);
  return pick;
}

// ---- OpenClaw's pick

const ONLY_BLOCKS = new Set(['text', 'listing', 'table']);
const slugSchema = z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use the slug from the problem\'s address, like two-sum.');
const topicSchema = z.string().trim().refine((id) => Boolean(topicOf(id)), { message: `Use one of the topic ids: ${TOPICS.map((t) => t.id).join(', ')}.` });
const problemSchema = z.object({
  slug: slugSchema,
  number: z.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  topics: z.array(topicSchema).min(1).max(5),
  lists: z.array(z.enum(PROBLEM_LISTS)).max(3).default([]),
  order: z.number().int().min(0).max(999).default(0),
  paid: z.boolean().default(false),
}).strict();
const pickSchema = z.object({
  slug: slugSchema,
  topic: topicSchema,
  why: z.string().trim().min(1).max(600),
  post: postSchema.nullable().default(null),
  problem: problemSchema.optional(),
}).strict();
const fail = (error: z.ZodError) => new LeetCodeError(error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join(' '));

/** OpenClaw's pick for today, with its introduction. Refused once he has tried today's problem. */
export function setPick(input: unknown, now = new Date()): DayPick {
  const parsed = pickSchema.safeParse(input);
  if (!parsed.success) throw fail(parsed.error);
  const { slug, topic, why, post, problem: given } = parsed.data;
  const store = readStore();
  const today = todayOf(now);
  const before = pickOf(store, today);
  const tried = attemptAt(store, before);
  if (tried) throw new LeetCodeError(`He has already tried today's problem (${tried.title}), so today's pick stays. Pick again tomorrow.`, 409);

  if (given && given.slug !== slug) throw new LeetCodeError(`The problem's slug "${given.slug}" is not the pick's slug "${slug}".`);
  let problem = findProblem(store, slug);
  const added = !problem && given ? (given as Problem) : null;
  problem ??= added ?? undefined;
  if (!problem) throw new LeetCodeError(`"${slug}" is not in the pool. To pick a problem from outside it, give the whole problem (slug, number, title, difficulty, topics) as "problem".`);
  if (problem.paid) throw new LeetCodeError(`"${problem.title}" needs LeetCode Premium; pick a free problem.`);
  if (!problem.topics.includes(topic)) throw new LeetCodeError(`"${problem.title}" does not train "${topic}": its topics are ${problem.topics.join(', ')}.`);
  if (post) {
    const wrong = postProblem(post);
    if (wrong) throw new LeetCodeError(wrong);
    for (const section of post.sections) for (const b of [...section.story, ...section.detail]) {
      if (!ONLY_BLOCKS.has(b.kind)) throw new LeetCodeError(`In "${section.name}", a "${b.kind}" block: the introduction uses only text, listing and table blocks.`);
    }
  }

  if (added) store.extra.push(added);
  const passed = [...new Set([...(before?.passed ?? []), ...(before && before.slug !== slug ? [before.slug] : [])])];
  const pick: DayPick = {
    date: today, slug, number: problem.number, title: problem.title, difficulty: problem.difficulty, url: problemUrl(slug),
    topic, why, by: 'openclaw', pickedAt: now.toISOString(), post, ...(passed.length > 0 ? { passed } : {}),
  };
  placePick(store, pick);
  writeStore(store);
  return pick;
}

/** He asks for another problem: the rule's next pick, skipping what was already picked today. Refused once he has tried today's. */
export function repick(now = new Date()): DayPick {
  const store = readStore();
  const today = todayOf(now);
  const before = pickOf(store, today);
  if (!before) {
    const first = rulePickToday(store, now);
    if (!first) throw new LeetCodeError('There is no problem left to pick.', 409);
    placePick(store, first);
    writeStore(store);
    return first;
  }
  if (attemptAt(store, before)) throw new LeetCodeError(`You have already tried today's problem (${before.title}); a new one comes tomorrow.`, 409);
  const skip = new Set([...(before.passed ?? []), before.slug]);
  const next = rulePick(store, now, skip);
  if (!next) throw new LeetCodeError('There is no other problem left to pick today.', 409);
  next.passed = [...skip];
  placePick(store, next);
  writeStore(store);
  return next;
}

// ---- Attempts and scores

/** Applies an attempt to the record: the attempt, its score changes, and the new scores. */
function addAttempt(store: LeetCodeStore, attempt: Attempt, now: Date) {
  const { skills, changes } = applyAttempt(store.skills, attempt, now);
  store.skills = skills;
  store.changes.push(...changes);
  store.attempts.push(attempt);
  sortAttempts(store);
}
/** Takes an attempt back out: its score changes are undone and its counts given back. */
function removeAttempt(store: LeetCodeStore, attempt: Attempt) {
  const own = (c: ScoreChange) => c.at === attempt.at && c.slug === attempt.slug && (c.by === 'report' || c.by === 'account');
  for (const c of store.changes.filter(own).reverse()) {
    const skill = store.skills[c.topic];
    if (skill) skill.score = clampScore(skill.score - (c.to - c.from));
  }
  for (const id of new Set(attempt.topics)) {
    const skill = store.skills[id];
    if (!skill) continue;
    skill.tried = Math.max(0, skill.tried - 1);
    if (attempt.outcome === 'alone') skill.alone = Math.max(0, skill.alone - 1);
  }
  store.changes = store.changes.filter((c) => !own(c));
  store.attempts = store.attempts.filter((a) => a !== attempt);
}
/** The attempt's topics: the one it was picked for first (it takes the whole step), then the problem's others. */
const topicsFor = (pick: DayPick, problem: Problem | undefined) => [...new Set([pick.topic, ...(problem?.topics ?? [])])];

const reportSchema = z.object({
  outcome: z.enum(OUTCOMES),
  minutes: z.number().int().min(0).max(600).nullable().default(null),
  note: z.string().trim().max(2000).default(''),
}).strict();

/**
 * He says how today's problem went. A second report the same day replaces the first: the scores are taken back to
 * where they were before it, then moved by the new one, so correcting a mis-press does not count twice.
 */
export function report(input: { outcome: Outcome; minutes?: number | null; note?: string } | unknown, now = new Date()): Attempt {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) throw fail(parsed.error);
  const store = readStore();
  const today = todayOf(now);
  let pick = pickOf(store, today);
  if (!pick) {
    pick = rulePickToday(store, now);
    if (!pick) throw new LeetCodeError('There is no problem for today to report on.', 409);
    placePick(store, pick);
  }
  const earlier = attemptAt(store, pick);
  if (earlier) removeAttempt(store, earlier);
  const problem = findProblem(store, pick.slug);
  const attempt: Attempt = {
    at: now.toISOString(), date: today, slug: pick.slug, title: pick.title, difficulty: pick.difficulty, topics: topicsFor(pick, problem),
    outcome: parsed.data.outcome, minutes: parsed.data.minutes || null, note: parsed.data.note, reported: true, wrong: null,
  };
  addAttempt(store, attempt, now);
  writeStore(store);
  return attempt;
}

/** A score set by hand (him) or by OpenClaw on evidence, with the reason. */
export function setScore(topic: string, score: number, why: string, by: 'you' | 'openclaw', now = new Date()): SkillState {
  if (!topicOf(topic)) throw new LeetCodeError(`There is no topic "${topic}". Use one of: ${TOPICS.map((t) => t.id).join(', ')}.`);
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 1 || score > 10) throw new LeetCodeError('A score is a number from 1 to 10.');
  const reason = (why ?? '').trim().slice(0, 300) || (by === 'you' ? 'Set by hand' : '');
  if (!reason) throw new LeetCodeError('Say why the score changes.');
  const store = readStore();
  const skill = store.skills[topic]!;
  const to = one(score);
  if (to !== skill.score) {
    store.changes.push({ at: now.toISOString(), topic, from: skill.score, to, why: reason, by, slug: null });
    skill.score = to;
    writeStore(store);
  }
  return skill;
}

/** His LeetCode username ('' forgets it). A profile address works too. A new name forgets what the old one showed. */
export function setUsername(input: string): string {
  let name = String(input ?? '').trim();
  const fromUrl = name.match(/leetcode\.com\/(?:u\/)?([^/?#\s]+)/i);
  if (fromUrl) name = fromUrl[1]!;
  name = name.replace(/^@/, '');
  if (name && !/^[A-Za-z0-9_.-]{1,40}$/.test(name)) throw new LeetCodeError('That does not look like a LeetCode username: letters, digits, "_", "-" and "." only.');
  const store = readStore();
  if (name !== store.username) {
    store.username = name;
    store.account = { syncedAt: null, error: null, submissions: [] };
    writeStore(store);
  }
  return name;
}

/**
 * What his public profile showed (newest first), or why it could not be read. An accepted submission becomes an
 * attempt he did not report (solved alone) when its problem is one the Journal knows, it is not today's pick on
 * today (he reports that one himself), and nothing he did on that problem already covers it: no attempt on or after
 * that day, none solved alone, and none already taken from his account. `shows: 'accepted'` when the list holds
 * only accepted submissions, so wrong ones before them cannot be counted.
 */
export function recordAccount(submissions: AccountSubmission[] | null, error: string | null, now = new Date(), shows: 'all' | 'accepted' = 'all'): Attempt[] {
  const store = readStore();
  store.account.syncedAt = now.toISOString();
  store.account.error = error;
  const made: Attempt[] = [];
  if (submissions) {
    const key = (s: AccountSubmission) => `${s.slug}@${s.at}`;
    const merged = new Map(store.account.submissions.map((s) => [key(s), s]));
    for (const s of submissions) merged.set(key(s), s);
    store.account.submissions = [...merged.values()].sort((a, b) => b.at.localeCompare(a.at));

    const today = todayOf(now);
    const todays = pickOf(store, today);
    const oldestFirst = [...submissions].sort((a, b) => a.at.localeCompare(b.at));
    for (const s of oldestFirst) {
      if (s.status !== 'Accepted') continue;
      const day = localDay(new Date(s.at));
      if (todays && s.slug === todays.slug && day === today) continue;
      if (store.attempts.some((a) => a.slug === s.slug && (a.date >= day || a.outcome === 'alone' || !a.reported))) continue;
      const problem = findProblem(store, s.slug);
      if (!problem) continue;
      const picked = [...store.days].reverse().find((d) => d.slug === s.slug && d.date <= day);
      const wrong = shows === 'all'
        ? submissions.filter((o) => o.slug === s.slug && o.status !== 'Accepted' && o.at < s.at && localDay(new Date(o.at)) === day).length
        : null;
      const attempt: Attempt = {
        at: now.toISOString(), date: day, slug: s.slug, title: problem.title, difficulty: problem.difficulty,
        topics: picked ? topicsFor(picked, problem) : [...problem.topics], outcome: 'alone', minutes: null, note: '', reported: false, wrong,
      };
      addAttempt(store, attempt, now);
      made.push(attempt);
    }
  }
  writeStore(store);
  return made;
}

// ---- What the page shows

/** Days in a row with a try, ending today or yesterday. */
function streakOf(attempts: Attempt[], today: string): number {
  const days = new Set(attempts.map((a) => a.date));
  const back = (date: string) => localDay(new Date(Date.parse(`${date}T12:00:00`) - 86_400_000));
  let at = days.has(today) ? today : back(today);
  let n = 0;
  while (days.has(at)) { n++; at = back(at); }
  return n;
}

export function viewOf(now = new Date()): LeetCodeView {
  const store = readStore();
  const date = todayOf(now);
  const pick = pickOf(store, date);
  const attempt = attemptAt(store, pick);
  const accepted = pick && !attempt
    ? store.account.submissions.find((s) => s.slug === pick.slug && s.status === 'Accepted' && localDay(new Date(s.at)) === date) ?? null
    : null;
  const topics = rankTopics(store.skills, now).map((roi) => ({ ...topicOf(roi.topic)!, ...store.skills[roi.topic]!, ...roi }));
  const pickable = problemsOf(store).filter((p) => !p.paid);
  const known = new Set(pickable.map((p) => p.slug));
  return {
    date, pick, attempt, accepted, topics,
    changes: store.changes.slice(-30).reverse(),
    attempts: store.attempts.slice(-30).reverse(),
    username: store.username,
    account: { syncedAt: store.account.syncedAt, error: store.account.error },
    streak: streakOf(store.attempts, date),
    solved: new Set(store.attempts.filter((a) => a.outcome === 'alone' && known.has(a.slug)).map((a) => a.slug)).size,
    pool: pickable.length,
  };
}
