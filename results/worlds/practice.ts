// The practice tracks as his workspace reads and changes them (GET and POST /api/leetcode), with nothing set up: a new
// Journal starts every LeetCode topic at its starting score, and the Journal picks the day's problem itself until the
// morning pass replaces it.
import type { Doors } from '../kit/checks';

type Pick = { slug: string; title: string; topic: string };
type Topic = { id: string; score: number };

/** What the LeetCode workspace shows: today's problem and his score on each topic. */
export async function leetcode(d: Doors): Promise<{ pick: Pick; topics: Topic[] }> {
  return (await d.get('/api/leetcode')).data;
}

/** One change he makes from the LeetCode workspace (report, repick...); false when it is refused. */
export const change = (d: Doors, body: object) => d.post('/api/leetcode', body).then(() => true, () => false);

/** His score on one LeetCode topic. */
export const scoreOn = async (d: Doors, topic: string) => (await leetcode(d)).topics.find((t) => t.id === topic)?.score;
