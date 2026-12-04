// Where a day of practice pays most, and which problem to practise it on. Pure: everything comes in as arguments,
// the track first (its topics and starting score).
//
//   roi = importance x gap x unlocks x readiness + upkeep
//
// - gap: how far he is below the score worth reaching on the topic (target = 5 + importance / 2).
// - readiness: a topic is only worth practising once what it needs is solid. A needed topic at 6 or more is no
//   drag; at 3 it halves the ROI, and two at 3 quarter it. The weakest is named as what holds it back.
// - unlocks: how much rests on the topic, while it still holds that up. The topics that need it (directly, and
//   through each other at a quarter of the weight per step) count by their importance; once the topic itself is at 6
//   it no longer holds anybody back and the bonus is gone. This is what makes weak core topics come first.
// - upkeep: a small term that grows with the days since the topic was last practised (never counts as 60 days), so
//   a topic at its target, and the low-importance advanced ones, come round now and then. At most the importance
//   itself, well under what a weak core topic is worth.
import { topicIn, type Track } from './track.ts';
import type { Attempt, Candidate, Difficulty, Problem, SkillState, Topic, TopicRoi } from './types.ts';

const SOLID = 6;                 // a needed topic at this score or more is no drag on what rests on it
const STEP = 0.25;               // the weight of a topic two steps away, relative to one step
const UPKEEP_DAYS = 60;          // never practised counts as this many days ago
const DAY_MS = 86_400_000;

export const targetOf = (topic: Topic) => 5 + topic.importance / 2;
const scoreOf = (track: Track, skills: Record<string, SkillState>, id: string) => skills[id]?.score ?? track.startScore;
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
/** "3", "8.5": a score as people write it. */
export const shown = (n: number) => String(round(n, 1));

/** YYYY-MM-DD of a moment, on this machine's clock (his day). */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Whole days from one YYYY-MM-DD to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
}

/** 0-1: how little a needed topic at this score drags on what rests on it. */
const solidity = (score: number) => Math.max(0, Math.min(1, score / SOLID));

/** The topics that need each topic, directly. A track's map is fixed, so this is worked out once per track. */
const dependentsOf = new WeakMap<Track, Map<string, string[]>>();
function dependents(track: Track): Map<string, string[]> {
  let out = dependentsOf.get(track);
  if (out) return out;
  out = new Map<string, string[]>(track.topics.map((t) => [t.id, []]));
  for (const t of track.topics) for (const need of t.needs) out.get(need)?.push(t.id);
  dependentsOf.set(track, out);
  return out;
}

/** Every topic that rests on this one (transitively), with how many steps away it is at the nearest. */
export function restingOn(track: Track, id: string): Map<string, number> {
  const deps = dependents(track);
  const seen = new Map<string, number>();
  let frontier = [id];
  for (let step = 1; frontier.length > 0; step++) {
    const next: string[] = [];
    for (const at of frontier) for (const d of deps.get(at) ?? []) {
      if (d === id || seen.has(d)) continue;
      seen.set(d, step);
      next.push(d);
    }
    frontier = next;
  }
  return seen;
}

/** How much rests on a topic: each topic resting on it by importance / 10, a quarter as much per further step. */
export function weightResting(track: Track, id: string): number {
  let sum = 0;
  for (const [d, step] of restingOn(track, id)) sum += ((topicIn(track, d)?.importance ?? 0) / 10) * STEP ** (step - 1);
  return sum;
}

/** One topic's ROI. */
export function topicRoi(track: Track, topic: Topic, skills: Record<string, SkillState>, now: Date): TopicRoi {
  const score = scoreOf(track, skills, topic.id);
  const target = targetOf(topic);
  const gap = Math.max(0, target - score);

  // Each needed topic below 6 drags on its own (two needed topics at 3 quarter it); the weakest is named.
  let readiness = 1, blockedBy: string | null = null, weakest = 1;
  for (const need of topic.needs) {
    const r = solidity(scoreOf(track, skills, need));
    readiness *= r;
    if (r < weakest) { weakest = r; blockedBy = need; }
  }

  const holding = 1 - solidity(score);                                 // 1 at 0, 0.5 at 3, 0 at 6 or more
  const unlocks = 1 + 2 * holding * weightResting(track, topic.id);    // x2: at the starting 3 the whole weight counts

  const last = skills[topic.id]?.last ?? null;
  const days = last ? Math.max(0, daysBetween(last, localDay(now))) : UPKEEP_DAYS;
  const upkeep = topic.importance * Math.min(days, UPKEEP_DAYS) / UPKEEP_DAYS;

  const roi = topic.importance * gap * unlocks * readiness + upkeep;
  const resting = restingOn(track, topic.id).size;
  const parts = [`Importance ${topic.importance}, you are at ${shown(score)} of a target ${shown(target)}`];
  if (resting > 0) parts.push(`${resting} topic${resting === 1 ? '' : 's'} build${resting === 1 ? 's' : ''} on it`);
  let why = parts.length === 2 ? `${parts[0]}, and ${parts[1]}.` : `${parts[0]}.`;
  if (blockedBy) why += ` ${topicIn(track, blockedBy)?.name ?? blockedBy} at ${shown(scoreOf(track, skills, blockedBy))} holds it back.`;
  if (gap === 0) why += last ? ` At its target; last practised ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}.` : ' At its target, never practised here.';
  return { topic: topic.id, roi: round(roi), target, gap: round(gap, 1), readiness: round(readiness), unlocks: round(unlocks), blockedBy, why };
}

/** Every topic, the one where a day of practice pays most first. */
export function rankTopics(track: Track, skills: Record<string, SkillState>, now: Date): TopicRoi[] {
  const order = new Map(track.topics.map((t, i) => [t.id, i]));
  return track.topics.map((t) => topicRoi(track, t, skills, now)).sort((a, b) => b.roi - a.roi || order.get(a.topic)! - order.get(b.topic)!);
}

// ---- Problems

const LEVELS: Difficulty[] = ['easy', 'medium', 'hard'];
/** The difficulty that fits a score. */
export const fittingDifficulty = (score: number): Difficulty => (score < 4.5 ? 'easy' : score < 7.5 ? 'medium' : 'hard');
const LIST_WORDS = (n: number) => (n === 3 ? 'on all three lists' : n === 2 ? 'on two lists' : n === 1 ? 'on one list' : n === 0 ? 'off the lists' : `on ${n} lists`);
/** The site's number breaks the last tie; problems without one keep the pool's order, after those with one. */
const byNumber = (a: Problem, b: Problem) =>
  a.number !== null && b.number !== null ? a.number - b.number : a.number !== null ? -1 : b.number !== null ? 1 : 0;

/**
 * The problems worth doing next in a topic, best first. Those whose main topic it is (else those that list it at
 * all); paid ones only when he has the paid plan (`paidToo`); not ones he solved alone. One he failed comes back
 * after the track's againAfter.failed days (4 on LeetCode), one he needed a hint on after againAfter.hint (7), ahead
 * of new ones. Then the difficulty that fits his score (or the
 * nearest left, the harder on a tie), problems on more lists, and the usual study order.
 */
export function candidatesFor(track: Track, topicId: string, skills: Record<string, SkillState>, attempts: Attempt[], problems: readonly Problem[], now: Date, paidToo = false): Candidate[] {
  const today = localDay(now);
  const lastBySlug = new Map<string, Attempt>();
  for (const a of attempts) {
    const had = lastBySlug.get(a.slug);
    if (!had || a.date > had.date || (a.date === had.date && a.at >= had.at)) lastBySlug.set(a.slug, a);
  }
  const open = (p: Problem): { again: boolean; last: Attempt | undefined } | null => {
    if (p.paid && !paidToo) return null;
    const last = lastBySlug.get(p.slug);
    if (!last) return { again: false, last };
    const wait = last.outcome === 'failed' ? track.againAfter.failed : last.outcome === 'hint' ? track.againAfter.hint : undefined;
    if (wait === undefined || daysBetween(last.date, today) < wait) return null;
    return { again: true, last };
  };
  const pick = (inTopic: (p: Problem) => boolean) =>
    problems.filter(inTopic).map((p) => ({ p, state: open(p) })).filter((x): x is { p: Problem; state: NonNullable<ReturnType<typeof open>> } => x.state !== null);
  let found = pick((p) => p.topics[0] === topicId);
  if (found.length === 0) found = pick((p) => p.topics.includes(topicId));

  const score = scoreOf(track, skills, topicId);
  const fit = fittingDifficulty(score);
  const fitAt = LEVELS.indexOf(fit);
  // The fitting difficulty first, then one step away (the harder first), then two.
  const distance = (d: Difficulty) => {
    const off = LEVELS.indexOf(d) - fitAt;
    return Math.abs(off) * 2 - (off > 0 ? 1 : 0);
  };
  // A track with no study lists says nothing about them.
  const lists = (p: Problem) => (track.lists.length > 0 ? `; ${LIST_WORDS(p.lists.length)}` : '');

  return found
    .sort((a, b) => Number(b.state.again) - Number(a.state.again) || distance(a.p.difficulty) - distance(b.p.difficulty) ||
      b.p.lists.length - a.p.lists.length || a.p.order - b.p.order || byNumber(a.p, b.p))
    .map(({ p, state }) => {
      let why: string;
      if (state.again) why = `${state.last!.outcome === 'failed' ? 'Could not solve it' : 'Needed a hint'} on ${state.last!.date}: due another go.`;
      else if (p.difficulty === fit) why = `${cap(p.difficulty)} fits your ${shown(score)}${lists(p)}.`;
      else why = `${cap(p.difficulty)}, a step ${LEVELS.indexOf(p.difficulty) > fitAt ? 'above' : 'below'} what your ${shown(score)} calls for${lists(p)}.`;
      if (p.topics[0] !== topicId) why += ` Mainly ${topicIn(track, p.topics[0]!)?.name ?? p.topics[0]}.`;
      return { problem: p, why, again: state.again };
    });
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
