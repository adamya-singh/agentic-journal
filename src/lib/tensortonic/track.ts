// The TensorTonic track of the daily practice: machine learning built by hand (topics.ts), the problems of
// tensortonic.com (pool.ts). TensorTonic has no public profile the Journal can read, so there is no account to sync,
// and no study lists. The rules are the shared ones in lib/practice.
import type { Track } from '../practice/track.ts';
import { POOL } from './pool.ts';
import { START_SCORE, TIERS, TOPICS } from './topics.ts';

export const TENSORTONIC: Track = {
  id: 'tensortonic',
  name: 'TensorTonic',
  file: 'tensortonic/tensortonic.json',
  startScore: START_SCORE,
  topics: TOPICS,
  tiers: TIERS,
  pool: POOL,
  lists: [],
  problemUrl: 'https://www.tensortonic.com/problems/{slug}',
  numbered: false,
  // Writing an ML piece from scratch takes longer than the LeetCode problem of the same difficulty.
  fastMinutes: { easy: 15, medium: 30, hard: 50 },
  againAfter: { failed: 4, hint: 7 },
  quickMinutes: [15, 30, 45, 60],
  paidName: 'TensorTonic Pro',
  account: null,
};
