// A track's daily practice on disk: the track's file under the backend data dir (leetcode/leetcode.json,
// tensortonic/tensortonic.json). His score on each topic, every change to it with the reason, his attempts, the
// problem of each day, problems OpenClaw brought from outside the pool, whether he has the paid plan, and what his
// public profile last showed (on a track that has one).
//
// Every function here is synchronous on purpose (as the experiments' store): Node runs each to completion, so two
// requests in this process can't interleave a read-modify-write of the file. Every one takes the track first.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { backendDataDir, writeJsonFileAtomic } from '../backend-data.ts';
import { post as postSchema, postProblem } from '../experiments/writeups.ts';
import { PracticeError } from './error.ts';
import { candidatesFor, localDay, rankTopics } from './roi.ts';
import { applyAttempt } from './score.ts';
import { problemUrl, topicIn, trackInfo, type Track } from './track.ts';
import {
  OUTCOMES,
  type AccountSubmission, type Attempt, type DayPick, type Outcome, type PracticeStore, type PracticeView, type Problem, type ScoreChange, type SkillState,
} from './types.ts';

export { PracticeError };

const KEEP_CHANGES = 400;
const KEEP_DAYS = 90;
const KEEP_SUBMISSIONS = 100;

const storeFile = (track: Track) => path.join(backendDataDir(), ...track.file.split('/'));
const blankSkill = (track: Track): SkillState => ({ score: track.startScore, tried: 0, alone: 0, last: null });
const emptyStore = (): PracticeStore => ({
  version: 1, username: '', paidToo: false, skills: {}, changes: [], attempts: [], days: [], extra: [],
  account: { syncedAt: null, error: null, submissions: [] },
});
const one = (n: number) => Math.round(n * 10) / 10;
const clampScore = (n: number) => one(Math.min(10, Math.max(1, n)));
export const todayOf = (now: Date) => localDay(now);
const noProfile = (track: Track, what: string) =>
  new PracticeError(`${track.name} has no public profile the Journal can read, so there is ${what}.`);

/** The record. A missing file reads as an empty one with every topic at the starting score; topics added later start there too. */
export function readStore(track: Track): PracticeStore {
  let store: PracticeStore;
  try {
    store = { ...emptyStore(), ...(JSON.parse(fs.readFileSync(storeFile(track), 'utf8')) as Partial<PracticeStore>) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new PracticeError(`The ${track.name} record could not be read. Check ${track.file}.`, 500);
    store = emptyStore();
  }
  store.paidToo = store.paidToo === true;
  store.account = { ...emptyStore().account, ...store.account };
  for (const topic of track.topics) store.skills[topic.id] ??= blankSkill(track);
  return store;
}
/** The picks of the last KEEP_DAYS days that have one: a busy day holds several, so this counts days, not entries. */
function keepDays(days: DayPick[]): DayPick[] {
  const dates = [...new Set(days.map((d) => d.date))].sort();
  const from = dates[dates.length - KEEP_DAYS];
  return from ? days.filter((d) => d.date >= from) : days;
}
function writeStore(track: Track, store: PracticeStore) {
  store.changes = store.changes.slice(-KEEP_CHANGES);
  store.days = keepDays(store.days);
  store.account.submissions = store.account.submissions.slice(0, KEEP_SUBMISSIONS);
  writeJsonFileAtomic(storeFile(track), store);
}

/** Every problem that can be named: the pool, then what OpenClaw brought from outside it. */
export function problemsOf(track: Track, store: PracticeStore): Problem[] {
  const inPool = new Set(track.pool.map((p) => p.slug));
  return [...track.pool, ...store.extra.filter((p) => !inPool.has(p.slug))];
}
const findProblem = (track: Track, store: PracticeStore, slug: string) => problemsOf(track, store).find((p) => p.slug === slug);
/**
 * A day's current pick: its latest. He may take another problem once he has tried the current one (`next`), so a day
 * can hold several picks, oldest first; every one before the latest was tried.
 */
export const pickOf = (store: PracticeStore, date: string): DayPick | null => store.days.findLast((d) => d.date === date) ?? null;
/** Every pick of a day, oldest first. */
export const picksOf = (store: PracticeStore, date: string): DayPick[] => store.days.filter((d) => d.date === date);
/** Tries on a day. */
export const triesOn = (store: PracticeStore, date: string): number => store.attempts.filter((a) => a.date === date).length;
/** His try at a day's pick, once there is one. */
export const attemptAt = (store: PracticeStore, pick: DayPick | null) =>
  pick ? store.attempts.find((a) => a.date === pick.date && a.slug === pick.slug) ?? null : null;
const sortAttempts = (store: PracticeStore) => store.attempts.sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
/** A problem he can open: free, or paid while he has the paid plan. */
const openable = (store: PracticeStore, p: Problem) => !p.paid || store.paidToo;

/** The day's pick of a problem: what the page needs of it, its tool when the site names one. */
const dayPickOf = (track: Track, p: Problem, fields: Pick<DayPick, 'date' | 'topic' | 'why' | 'by' | 'pickedAt' | 'post'>): DayPick => ({
  date: fields.date, slug: p.slug, number: p.number, title: p.title, difficulty: p.difficulty, ...(p.tool ? { tool: p.tool } : {}), ...(p.kind ? { kind: p.kind } : {}),
  url: problemUrl(track, p.slug), topic: fields.topic, why: fields.why, by: fields.by, pickedAt: fields.pickedAt, post: fields.post,
});

/** The rule's pick: the topic with the highest ROI that has a problem left, and its best problem. */
function rulePick(track: Track, store: PracticeStore, now: Date, skip: Set<string>): DayPick | null {
  const problems = problemsOf(track, store);
  for (const roi of rankTopics(track, store.skills, now)) {
    const candidate = candidatesFor(track, roi.topic, store.skills, store.attempts, problems, now, store.paidToo).find((c) => !skip.has(c.problem.slug));
    if (!candidate) continue;
    return dayPickOf(track, candidate.problem, {
      date: todayOf(now), topic: roi.topic, why: `${roi.why} ${candidate.why}`, by: 'journal', pickedAt: now.toISOString(), post: null,
    });
  }
  return null;
}
/** Puts a pick in as its day's current one: in place of the day's latest pick when `replace` (it was untried), else after it. */
function placePick(store: PracticeStore, pick: DayPick, replace: boolean) {
  const at = replace ? store.days.findLastIndex((d) => d.date === pick.date) : -1;
  if (at >= 0) store.days[at] = pick;
  else store.days.push(pick);
  store.days.sort((a, b) => a.date.localeCompare(b.date));   // stable: a day's picks keep their order
}

/** A problem picked this many days running with no try at it is given a rest: a fresh one is easier to start. */
export const STALE_DAYS = 3;
/**
 * The problem the last days with a pick (before `today`) all picked, newest first, and how many of them in a row
 * picked it with no try at it that day. Null when there is no earlier pick, or the latest was tried.
 */
export function untriedRun(store: PracticeStore, today: string): { slug: string; title: string; days: number } | null {
  // Each day by its latest pick: the ones before it were tried, so only the latest can have been left untried.
  const latestOf = new Map<string, DayPick>();
  for (const d of store.days) if (d.date < today) latestOf.set(d.date, d);
  const before = [...latestOf.values()].sort((a, b) => b.date.localeCompare(a.date));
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
function rulePickToday(track: Track, store: PracticeStore, now: Date): DayPick | null {
  const best = rulePick(track, store, now, new Set());
  const run = untriedRun(store, todayOf(now));
  if (!best || !run || run.days < STALE_DAYS || best.slug !== run.slug) return best;
  const next = rulePick(track, store, now, new Set([run.slug]));
  if (!next) return best;
  next.why = `${next.why} ${run.title} went untried ${run.days} days running, so a fresh one today.`;
  next.passed = [run.slug];
  return next;
}

/** Today's pick. When there is none yet, the rule picks one (OpenClaw's morning pass replaces it with its own). */
export function ensureToday(track: Track, now = new Date()): DayPick | null {
  const store = readStore(track);
  const had = pickOf(store, todayOf(now));
  if (had) return had;
  const pick = rulePickToday(track, store, now);
  if (!pick) return null;
  placePick(store, pick, false);
  writeStore(track, store);
  return pick;
}

// ---- OpenClaw's pick

const ONLY_BLOCKS = new Set(['text', 'listing', 'table']);
const slugSchema = z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use the slug from the problem\'s address: lowercase words and digits joined by hyphens.');
/** What OpenClaw's pick may say, on this track: its topic ids and lists, and a number when the site numbers problems. */
function pickSchemaOf(track: Track) {
  const topicSchema = z.string().trim().refine((id) => Boolean(topicIn(track, id)), { message: `Use one of the topic ids: ${track.topics.map((t) => t.id).join(', ')}.` });
  const listIds = track.lists.map((l) => l.id);
  const listSchema = z.string().refine((id) => listIds.includes(id), {
    message: listIds.length > 0 ? `Use one of the list ids: ${listIds.join(', ')}.` : `${track.name} problems are on no lists; leave "lists" out.`,
  });
  const positive = z.number().int().positive();
  const problemSchema = z.object({
    slug: slugSchema,
    number: track.numbered ? positive : positive.nullable().default(null),
    title: z.string().trim().min(1).max(200),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    topics: z.array(topicSchema).min(1).max(5),
    lists: z.array(listSchema).max(Math.max(1, listIds.length)).default([]),
    order: z.number().int().min(0).max(999).default(0),
    paid: z.boolean().default(false),
    tool: z.string().trim().min(1).max(40).optional(),
  }).strict();
  return z.object({
    slug: slugSchema,
    topic: topicSchema,
    why: z.string().trim().min(1).max(600),
    post: postSchema.nullable().default(null),
    problem: problemSchema.optional(),
  }).strict();
}
/** What is wrong with a pick's introduction (a post of text, listing and table blocks only), or ''. Learning cards' items use the same rule. */
export function introProblem(post: z.infer<typeof postSchema>): string {
  const wrong = postProblem(post);
  if (wrong) return wrong;
  for (const section of post.sections) for (const b of [...section.story, ...section.detail]) {
    if (!ONLY_BLOCKS.has(b.kind)) return `In "${section.name}", a "${b.kind}" block: the introduction uses only text, listing and table blocks.`;
  }
  return '';
}
const fail = (error: z.ZodError) => new PracticeError(error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join(' '));

/**
 * OpenClaw's pick for today, with its introduction. It replaces the day's current pick while that is untried; once he
 * has tried it, it is refused (he takes the next one himself with `next`).
 */
export function setPick(track: Track, input: unknown, now = new Date()): DayPick {
  const parsed = pickSchemaOf(track).safeParse(input);
  if (!parsed.success) throw fail(parsed.error);
  const { slug, topic, why, post, problem: given } = parsed.data;
  const store = readStore(track);
  const today = todayOf(now);
  const before = pickOf(store, today);
  const tried = attemptAt(store, before);
  if (tried) throw new PracticeError(`He has already tried today's problem (${tried.title}), so today's pick stays. Pick again tomorrow.`, 409);
  const done = picksOf(store, today).find((d) => d.slug === slug && attemptAt(store, d));
  if (done) throw new PracticeError(`He already tried "${done.title}" today; pick another.`, 409);

  if (given && given.slug !== slug) throw new PracticeError(`The problem's slug "${given.slug}" is not the pick's slug "${slug}".`);
  let problem = findProblem(track, store, slug);
  const added = !problem && given ? ({ ...given, number: given.number ?? null } as Problem) : null;
  problem ??= added ?? undefined;
  if (!problem) {
    const whole = track.numbered ? 'slug, number, title, difficulty, topics' : 'slug, title, difficulty, topics, and tool when the site names one';
    throw new PracticeError(`"${slug}" is not in the pool. To pick a problem from outside it, give the whole problem (${whole}) as "problem".`);
  }
  if (!openable(store, problem)) throw new PracticeError(`"${problem.title}" needs ${track.paidName}; pick a free problem.`);
  if (!problem.topics.includes(topic)) throw new PracticeError(`"${problem.title}" does not train "${topic}": its topics are ${problem.topics.join(', ')}.`);
  if (post) {
    const wrong = introProblem(post);
    if (wrong) throw new PracticeError(wrong);
  }

  if (added) store.extra.push(added);
  const passed = [...new Set([...(before?.passed ?? []), ...(before && before.slug !== slug ? [before.slug] : [])])];
  const pick: DayPick = {
    ...dayPickOf(track, problem, { date: today, topic, why, by: 'openclaw', pickedAt: now.toISOString(), post }),
    ...(passed.length > 0 ? { passed } : {}),
  };
  placePick(store, pick, true);
  writeStore(track, store);
  return pick;
}

/** Every problem picked today, and every one passed over today: none of them is picked again today. */
const pickedToday = (store: PracticeStore, today: string) => new Set(picksOf(store, today).flatMap((d) => [d.slug, ...(d.passed ?? [])]));

/** He asks for another problem: the rule's next pick, skipping what was already picked today. Refused once he has tried today's. */
export function repick(track: Track, now = new Date()): DayPick {
  const store = readStore(track);
  const today = todayOf(now);
  const before = pickOf(store, today);
  if (!before) {
    const first = rulePickToday(track, store, now);
    if (!first) throw new PracticeError('There is no problem left to pick.', 409);
    placePick(store, first, false);
    writeStore(track, store);
    return first;
  }
  if (attemptAt(store, before)) throw new PracticeError(`You have already tried this one (${before.title}); take the next one instead.`, 409);
  const next = rulePick(track, store, now, pickedToday(store, today));
  if (!next) throw new PracticeError('There is no other problem left to pick today.', 409);
  next.passed = [...new Set([...(before.passed ?? []), before.slug])];
  placePick(store, next, true);
  writeStore(track, store);
  return next;
}

/**
 * Another problem the same day, once he has tried the current one: the rule's next pick, skipping everything picked
 * today. The earlier pick and his try at it stay in the record; the new one becomes the current pick. With no pick
 * yet today, it is the rule's first.
 */
export function next(track: Track, now = new Date()): DayPick {
  const store = readStore(track);
  const today = todayOf(now);
  const before = pickOf(store, today);
  if (before && !attemptAt(store, before)) {
    throw new PracticeError(`Say how "${before.title}" went first, or ask for a different one instead.`, 409);
  }
  const pick = before ? rulePick(track, store, now, pickedToday(store, today)) : rulePickToday(track, store, now);
  if (!pick) throw new PracticeError(before ? 'There is no other problem left to pick today.' : 'There is no problem left to pick.', 409);
  placePick(store, pick, false);
  writeStore(track, store);
  return pick;
}

/**
 * What the rule would give him now, without writing anything: the current pick while it is untried, else the next
 * problem `next` would pick. Null when nothing is left.
 */
export function upNext(track: Track, now = new Date()): DayPick | null {
  const store = readStore(track);
  const today = todayOf(now);
  const current = pickOf(store, today);
  if (current && !attemptAt(store, current)) return current;
  return current ? rulePick(track, store, now, pickedToday(store, today)) : rulePickToday(track, store, now);
}

/** Whether he has the paid plan, so paid problems may be picked from now on. Today's pick stays as it is. */
export function setPaidToo(track: Track, paid: boolean): boolean {
  if (typeof paid !== 'boolean') throw new PracticeError(`Say whether you have ${track.paidName}: true or false.`);
  const store = readStore(track);
  if (store.paidToo !== paid) {
    store.paidToo = paid;
    writeStore(track, store);
  }
  return paid;
}

// ---- Attempts and scores

/** Applies an attempt to the record: the attempt, its score changes, and the new scores. */
function addAttempt(track: Track, store: PracticeStore, attempt: Attempt, now: Date) {
  const { skills, changes } = applyAttempt(track, store.skills, attempt, now);
  store.skills = skills;
  store.changes.push(...changes);
  store.attempts.push(attempt);
  sortAttempts(store);
}
/** Takes an attempt back out: its score changes are undone and its counts given back. */
function removeAttempt(store: PracticeStore, attempt: Attempt) {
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
 * He says how today's current problem went (the latest pick, when he took more than one). A second report on it replaces the first: the scores are taken back to
 * where they were before it, then moved by the new one, so correcting a mis-press does not count twice.
 */
export function report(track: Track, input: { outcome: Outcome; minutes?: number | null; note?: string } | unknown, now = new Date()): Attempt {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) throw fail(parsed.error);
  const store = readStore(track);
  const today = todayOf(now);
  let pick = pickOf(store, today);
  if (!pick) {
    pick = rulePickToday(track, store, now);
    if (!pick) throw new PracticeError('There is no problem for today to report on.', 409);
    placePick(store, pick, false);
  }
  const earlier = attemptAt(store, pick);
  if (earlier) removeAttempt(store, earlier);
  const problem = findProblem(track, store, pick.slug);
  const attempt: Attempt = {
    at: now.toISOString(), date: today, slug: pick.slug, title: pick.title, difficulty: pick.difficulty, topics: topicsFor(pick, problem),
    outcome: parsed.data.outcome, minutes: parsed.data.minutes || null, note: parsed.data.note, reported: true, wrong: null,
  };
  addAttempt(track, store, attempt, now);
  writeStore(track, store);
  return attempt;
}

/** A score set by hand (him) or by OpenClaw on evidence, with the reason. */
export function setScore(track: Track, topic: string, score: number, why: string, by: 'you' | 'openclaw', now = new Date()): SkillState {
  if (!topicIn(track, topic)) throw new PracticeError(`There is no topic "${topic}". Use one of: ${track.topics.map((t) => t.id).join(', ')}.`);
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 1 || score > 10) throw new PracticeError('A score is a number from 1 to 10.');
  const reason = (why ?? '').trim().slice(0, 300) || (by === 'you' ? 'Set by hand' : '');
  if (!reason) throw new PracticeError('Say why the score changes.');
  const store = readStore(track);
  const skill = store.skills[topic]!;
  const to = one(score);
  if (to !== skill.score) {
    store.changes.push({ at: now.toISOString(), topic, from: skill.score, to, why: reason, by, slug: null });
    skill.score = to;
    writeStore(track, store);
  }
  return skill;
}

// ---- His account on the site (a track with a public profile only)

/** His username on the site ('' forgets it). A profile address works too. A new name forgets what the old one showed. */
export function setUsername(track: Track, input: string): string {
  if (!track.account) throw noProfile(track, 'no username to give');
  const name = track.account.parseUsername(String(input ?? ''));
  const store = readStore(track);
  if (name !== store.username) {
    store.username = name;
    store.account = { syncedAt: null, error: null, submissions: [] };
    writeStore(track, store);
  }
  return name;
}

/** Reads his public profile now and records it. Refused on a track with no profile to read. */
export async function syncAccount(track: Track, now = new Date()): Promise<void> {
  if (!track.account) throw noProfile(track, 'nothing to sync');
  await track.account.sync({
    readStore: () => readStore(track),
    recordAccount: (submissions, error, at, shows) => recordAccount(track, submissions, error, at, shows),
  }, now);
}

/**
 * What his public profile showed (newest first), or why it could not be read. An accepted submission becomes an
 * attempt he did not report (solved alone) when its problem is one the Journal knows, it is not today's pick on
 * today (he reports that one himself), and nothing he did on that problem already covers it: no attempt on or after
 * that day, none solved alone, and none already taken from his account. `shows: 'accepted'` when the list holds
 * only accepted submissions, so wrong ones before them cannot be counted.
 */
export function recordAccount(track: Track, submissions: AccountSubmission[] | null, error: string | null, now = new Date(), shows: 'all' | 'accepted' = 'all'): Attempt[] {
  const store = readStore(track);
  store.account.syncedAt = now.toISOString();
  store.account.error = error;
  const made: Attempt[] = [];
  if (submissions) {
    const key = (s: AccountSubmission) => `${s.slug}@${s.at}`;
    const merged = new Map(store.account.submissions.map((s) => [key(s), s]));
    for (const s of submissions) merged.set(key(s), s);
    store.account.submissions = [...merged.values()].sort((a, b) => b.at.localeCompare(a.at));

    const today = todayOf(now);
    const todays = new Set(picksOf(store, today).map((d) => d.slug));
    const oldestFirst = [...submissions].sort((a, b) => a.at.localeCompare(b.at));
    for (const s of oldestFirst) {
      if (s.status !== 'Accepted') continue;
      const day = localDay(new Date(s.at));
      if (todays.has(s.slug) && day === today) continue;
      if (store.attempts.some((a) => a.slug === s.slug && (a.date >= day || a.outcome === 'alone' || !a.reported))) continue;
      const problem = findProblem(track, store, s.slug);
      if (!problem) continue;
      const picked = [...store.days].reverse().find((d) => d.slug === s.slug && d.date <= day);
      const wrong = shows === 'all'
        ? submissions.filter((o) => o.slug === s.slug && o.status !== 'Accepted' && o.at < s.at && localDay(new Date(o.at)) === day).length
        : null;
      const attempt: Attempt = {
        at: now.toISOString(), date: day, slug: s.slug, title: problem.title, difficulty: problem.difficulty,
        topics: picked ? topicsFor(picked, problem) : [...problem.topics], outcome: 'alone', minutes: null, note: '', reported: false, wrong,
      };
      addAttempt(track, store, attempt, now);
      made.push(attempt);
    }
  }
  writeStore(track, store);
  return made;
}

// ---- What the page shows

/** Days in a row with a try, ending today or yesterday. */
export function streakOf(attempts: Attempt[], today: string): number {
  const days = new Set(attempts.map((a) => a.date));
  const back = (date: string) => localDay(new Date(Date.parse(`${date}T12:00:00`) - 86_400_000));
  let at = days.has(today) ? today : back(today);
  let n = 0;
  while (days.has(at)) { n++; at = back(at); }
  return n;
}

export function viewOf(track: Track, now = new Date()): PracticeView {
  const store = readStore(track);
  const date = todayOf(now);
  const pick = pickOf(store, date);
  const attempt = attemptAt(store, pick);
  const accepted = track.account && pick && !attempt
    ? store.account.submissions.find((s) => s.slug === pick.slug && s.status === 'Accepted' && localDay(new Date(s.at)) === date) ?? null
    : null;
  const topics = rankTopics(track, store.skills, now).map((roi) => ({ ...topicIn(track, roi.topic)!, ...store.skills[roi.topic]!, ...roi }));
  const problems = problemsOf(track, store);
  const pickable = problems.filter((p) => openable(store, p));
  const known = new Set(pickable.map((p) => p.slug));
  return {
    track: trackInfo(track),
    date, pick, attempt, accepted, topics,
    today: triesOn(store, date),
    changes: store.changes.slice(-30).reverse(),
    attempts: store.attempts.slice(-30).reverse(),
    // A track with no profile to read shows no account at all, whatever an old file holds.
    username: track.account ? store.username : '',
    account: track.account ? { syncedAt: store.account.syncedAt, error: store.account.error } : { syncedAt: null, error: null },
    paidToo: store.paidToo,
    streak: streakOf(store.attempts, date),
    solved: new Set(store.attempts.filter((a) => a.outcome === 'alone' && known.has(a.slug)).map((a) => a.slug)).size,
    pool: pickable.length,
    locked: problems.length - pickable.length,
  };
}
