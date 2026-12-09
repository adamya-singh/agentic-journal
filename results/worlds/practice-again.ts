// A practice problem he tried some days ago and did not solve alone, so today the Journal's own rule gives it to him
// again: the clock goes back, he reports that day's problem, and the clock comes back to today.
import { SetupFailed, type Doors } from '../kit/checks';
import { workspace } from './practice';

type Track = 'leetcode' | 'tensortonic';

/** Today's problem as his workspace shows it, after he reported `outcome` on the day's problem `daysAgo` days ago. */
export async function triedBefore(d: Doors, track: Track, outcome: 'failed' | 'hint', daysAgo: number) {
  await d.daysPass(-daysAgo);
  const then = (await workspace(d, track)).pick;
  await d.post(`/api/${track}`, { action: 'report', outcome, minutes: 35 });
  await d.daysPass(daysAgo);
  const pick = (await workspace(d, track)).pick;
  if (pick.slug !== then.slug) throw new SetupFailed(`setup failed: the ${track} problem he tried ${daysAgo} days ago is not today's problem again`);
  return { pick, triedOn: d.today(-daysAgo) };
}
