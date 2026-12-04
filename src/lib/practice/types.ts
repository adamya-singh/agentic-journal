// The daily practice, shared by its tracks (LeetCode, TensorTonic): a map of how good he is at each topic a kind of
// interview draws on, a pool of problems, and one problem picked each morning where practice pays most. Shapes only:
// each track's topics.ts holds its map, roi.ts and score.ts the rules (pure), store.ts the file, and the page reads
// PracticeView. Everything here is safe to import from the browser.
import type { RunPost } from '../experiments/types.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';
/** 'leetcode', 'tensortonic', and `learn-<card id>` for a learning card. */
export type TrackId = string;

/** A band of a track's map ('Core', 'Foundations'); a topic names the id of its tier. */
export interface Tier { id: string; name: string }

/** One topic of a map. Fixed (the track's topics.ts): what changes over time is his SkillState on it. */
export interface Topic {
  id: string;                          // 'hashing'
  name: string;                        // 'Hash maps & sets'
  tier: string;                        // a tier id of its track
  importance: number;                  // 1-10: how much the target interviews lean on it
  needs: string[];                     // topics that have to be solid first; what makes a core topic unlock others
  about: string;                       // what being good at it means, in a line
  companies: string;                   // who leans on it most, '' when nobody in particular
}

/** How good he is at one topic now. */
export interface SkillState {
  score: number;                       // 1-10, one decimal
  tried: number;                       // problems attempted in it
  alone: number;                       // of those, solved with no hint
  last: string | null;                 // YYYY-MM-DD it was last practised
}

export interface ScoreChange {
  at: string;                          // ISO time
  topic: string;
  from: number;
  to: number;
  why: string;                         // "Solved Two Sum (easy) alone in 12 min"
  by: 'report' | 'account' | 'openclaw' | 'you';
  slug: string | null;
}

export interface Problem {
  slug: string;                        // 'two-sum': the track's problemUrl pattern makes its address
  number: number | null;               // the site's own number; null where the site has none (TensorTonic)
  title: string;
  difficulty: Difficulty;
  topics: string[];                    // topic ids, the main one first
  lists: string[];                     // list ids of its track; empty for a problem off the lists
  order: number;                       // its place in the usual study order within its main topic, from 0
  paid: boolean;                       // the paid plan only: picked only when he has it (PracticeStore.paidToo)
  tool?: string;                       // what it is written in, when the site says: 'NumPy', 'PyTorch', 'CUDA', ...
  kind?: string;                       // what sort of question it is, on a learning card: 'Multiple choice', 'Hand calculation'
  minutes?: number;                    // minutes that count as fast on this one (an exam item's budget); the track's fastMinutes otherwise
}

export const OUTCOMES = ['alone', 'hint', 'failed'] as const;
export type Outcome = typeof OUTCOMES[number];
export const OUTCOME_WORDS: Record<Outcome, string> = { alone: 'Solved it alone', hint: 'Needed a hint', failed: 'Could not solve it' };

/** One try at a problem: what he said about it, and what his account on the site shows. */
export interface Attempt {
  at: string;                          // ISO time it was recorded
  date: string;                        // YYYY-MM-DD, his day
  slug: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  outcome: Outcome;
  minutes: number | null;
  note: string;
  reported: boolean;                   // false: only his account says so (an accepted submission he never reported)
  wrong: number | null;                // wrong submissions before the accepted one, when his account was read
}

/** The problem of one day. */
export interface DayPick {
  date: string;                        // YYYY-MM-DD
  slug: string;
  number: number | null;
  title: string;
  difficulty: Difficulty;
  tool?: string;                       // copied from the problem when it has one
  kind?: string;                       // copied from the problem when it has one
  url: string;                         // the problem's address on the site; '' on a learning card (its items live in the Journal)
  topic: string;                       // the topic it was picked for
  why: string;                         // why this topic and this problem today, in a sentence or two
  by: 'openclaw' | 'journal';          // 'journal': the rule picked it because OpenClaw had not yet
  pickedAt: string;
  post: RunPost | null;                // OpenClaw's short introduction, read by zooming; null until it is written
  passed?: string[];                   // slugs passed over today (he asked for another, or the rule rested a stale one); left out when none
}

/** A submission as his public profile lists it. */
export interface AccountSubmission { slug: string; title: string; at: string; status: string; lang: string }

export interface PracticeStore {
  version: 1;
  username: string;                    // his username on the site, '' until he gives it (always '' on a track with no account)
  paidToo: boolean;                    // he has the paid plan, so paid problems may be picked; a file without it reads as false
  skills: Record<string, SkillState>;  // by topic id
  changes: ScoreChange[];              // newest last, the last 400
  attempts: Attempt[];                 // newest last
  days: DayPick[];                     // newest last, every pick of the last 90 days with one (a day may hold several)
  extra: Problem[];                    // problems picked from outside the pool
  account: { syncedAt: string | null; error: string | null; submissions: AccountSubmission[] };
}

/** Where a day of practice on one topic pays, and why. */
export interface TopicRoi {
  topic: string;
  roi: number;                         // higher pays more; 0 when there is nothing to gain
  target: number;                      // the score worth reaching on it, from its importance
  gap: number;                         // target - score, never below 0
  readiness: number;                   // 0-1: how solid the topics it needs are
  unlocks: number;                     // 1 and up: how much rests on it
  blockedBy: string | null;            // the needed topic that holds it back most, when one does
  why: string;                         // "Importance 10, you are at 3 of a target 10, and 17 topics build on it."
}

export interface Candidate { problem: Problem; why: string; again: boolean }   // again: tried before, due for another go

export type TopicRow = Topic & SkillState & TopicRoi;

/** What the page needs to know about a track, carried in every view. */
export interface TrackInfo {
  id: TrackId;
  name: string;                        // 'LeetCode', 'TensorTonic'
  tiers: Tier[];                       // the map's bands, in order
  lists: { id: string; name: string }[];   // the study lists problems can be on; empty when the track has none
  paidName: string;                    // 'LeetCode Premium', 'TensorTonic Pro'; '' when the track has no paid problems (no plan control)
  account: boolean;                    // the Journal can read his public profile on the site
  quickMinutes: number[];              // the minutes offered as one-press answers to "how long did it take"
  problemUrl: string;                  // a problem's address with {slug} in it: 'https://leetcode.com/problems/{slug}/'; '' when there is no site
  more: boolean;                       // after reporting, he may take another problem the same day (action 'next')
}

/** A problem's address on its track's site: the track's problemUrl pattern with the slug put in for {slug}. */
export const problemUrlFor = (pattern: string, slug: string): string => (pattern ? pattern.split('{slug}').join(slug) : '');

/** Everything the workspace shows. */
export interface PracticeView {
  track: TrackInfo;
  date: string;                        // today, his day
  pick: DayPick | null;                // today's current pick (the latest, when he has taken more than one)
  attempt: Attempt | null;             // his try at the current pick, once there is one
  today: number;                       // tries today
  accepted: AccountSubmission | null;  // his account shows today's pick accepted, and he has not reported it yet
  topics: TopicRow[];                  // highest ROI first
  changes: ScoreChange[];              // the last 30, newest first
  attempts: Attempt[];                 // the last 30, newest first
  username: string;
  account: { syncedAt: string | null; error: string | null };
  paidToo: boolean;
  streak: number;                      // days in a row with a try, ending today or yesterday
  solved: number;                      // problems of the pool solved alone
  pool: number;                        // problems in the pool that can be picked
  locked: number;                      // problems of the pool not pickable because they are paid and paidToo is false
}
