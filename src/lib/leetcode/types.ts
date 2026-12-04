// The daily LeetCode practice: a map of how good he is at each topic the hardest coding interviews draw on
// (Google, Amazon, Meta, Anthropic, OpenAI), a pool of problems, and one problem picked each morning where
// practice pays most. Shapes only: topics.ts holds the map's topics, roi.ts and score.ts the rules (pure),
// store.ts the file, and the page (components/leetcode) reads LeetCodeView.
import type { RunPost } from '../experiments/types.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const TOPIC_TIERS = ['core', 'pattern', 'advanced'] as const;
export type TopicTier = typeof TOPIC_TIERS[number];
export const TIER_WORDS: Record<TopicTier, string> = { core: 'Core', pattern: 'Patterns', advanced: 'Advanced' };

/** One topic of the map. Fixed (topics.ts): what changes over time is his SkillState on it. */
export interface Topic {
  id: string;                          // 'hashing'
  name: string;                        // 'Hash maps & sets'
  tier: TopicTier;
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
  why: string;                         // "Solved Two Sum alone in 12 min"
  by: 'report' | 'account' | 'openclaw' | 'you';
  slug: string | null;
}

export const PROBLEM_LISTS = ['neetcode150', 'blind75', 'grind75'] as const;
export type ProblemList = typeof PROBLEM_LISTS[number];
export interface Problem {
  slug: string;                        // 'two-sum': https://leetcode.com/problems/<slug>/
  number: number;                      // LeetCode's own number
  title: string;
  difficulty: Difficulty;
  topics: string[];                    // topic ids, the main one first
  lists: ProblemList[];                // empty for a problem OpenClaw brought from outside the lists
  order: number;                       // its place in the usual study order within its main topic, from 0
  paid: boolean;                       // LeetCode Premium only: never picked
}

export const OUTCOMES = ['alone', 'hint', 'failed'] as const;
export type Outcome = typeof OUTCOMES[number];
export const OUTCOME_WORDS: Record<Outcome, string> = { alone: 'Solved it alone', hint: 'Needed a hint', failed: 'Could not solve it' };

/** One try at a problem: what he said about it, and what his LeetCode account shows. */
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
  number: number;
  title: string;
  difficulty: Difficulty;
  url: string;                         // https://leetcode.com/problems/<slug>/
  topic: string;                       // the topic it was picked for
  why: string;                         // why this topic and this problem today, in a sentence or two
  by: 'openclaw' | 'journal';          // 'journal': the rule picked it because OpenClaw had not yet
  pickedAt: string;
  post: RunPost | null;                // OpenClaw's short introduction, read by zooming; null until it is written
  passed?: string[];                   // slugs passed over today (he asked for another, or the rule rested a stale one); left out when none
}

/** A submission as his public LeetCode profile lists it. */
export interface AccountSubmission { slug: string; title: string; at: string; status: string; lang: string }

export interface LeetCodeStore {
  version: 1;
  username: string;                    // his LeetCode username, '' until he gives it
  skills: Record<string, SkillState>;  // by topic id
  changes: ScoreChange[];              // newest last, the last 400
  attempts: Attempt[];                 // newest last
  days: DayPick[];                     // newest last, the last 90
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
  why: string;                         // "Importance 10, you are at 3 of 10, and 9 topics build on it."
}

export interface Candidate { problem: Problem; why: string; again: boolean }   // again: tried before, due for another go

export type TopicRow = Topic & SkillState & TopicRoi;

/** Everything the workspace shows. */
export interface LeetCodeView {
  date: string;                        // today, his day
  pick: DayPick | null;
  attempt: Attempt | null;             // today's try at the pick, once there is one
  accepted: AccountSubmission | null;  // his account shows today's pick accepted, and he has not reported it yet
  topics: TopicRow[];                  // highest ROI first
  changes: ScoreChange[];              // the last 30, newest first
  attempts: Attempt[];                 // the last 30, newest first
  username: string;
  account: { syncedAt: string | null; error: string | null };
  streak: number;                      // days in a row with a try, ending today or yesterday
  solved: number;                      // problems of the pool solved alone
  pool: number;                        // problems in the pool that can be picked
}
