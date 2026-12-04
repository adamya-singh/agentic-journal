// The LeetCode track of the daily practice: the coding-interview map (topics.ts), the pool of NeetCode 150, Blind 75
// and Grind 75 (pool.ts), and his public LeetCode profile (account.ts). The rules are the shared ones in lib/practice.
import type { Track } from '../practice/track.ts';
import { LEETCODE_ACCOUNT } from './account.ts';
import { POOL } from './pool.ts';
import { START_SCORE, TIERS, TOPICS } from './topics.ts';

export const LEETCODE: Track = {
  id: 'leetcode',
  name: 'LeetCode',
  file: 'leetcode/leetcode.json',
  startScore: START_SCORE,
  topics: TOPICS,
  tiers: TIERS,
  pool: POOL,
  lists: [
    { id: 'neetcode150', name: 'NeetCode 150' },
    { id: 'blind75', name: 'Blind 75' },
    { id: 'grind75', name: 'Grind 75' },
  ],
  problemUrl: 'https://leetcode.com/problems/{slug}/',
  numbered: true,
  fastMinutes: { easy: 15, medium: 25, hard: 40 },
  againAfter: { failed: 4, hint: 7 },
  quickMinutes: [15, 25, 40, 60],
  paidName: 'LeetCode Premium',
  account: LEETCODE_ACCOUNT,
};
