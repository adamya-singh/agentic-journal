// Halfway through his day (the landlord email planned and done three hours ago, the gym planned and skipped, lunch
// logged an hour ago) he asks the agent to push the rest of his day two hours later, then says yes.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { entriesOf, halfDay, HOURS, journalDay, seen, slotOf, type Entry } from '../worlds/asks-day';

type W = Awaited<ReturnType<typeof halfDay>>;

const today = async (d: Doors, w: W) => entriesOf(await journalDay(d, w.date));
const before = (w: W, e: Entry) => HOURS.indexOf(e.start) < HOURS.indexOf(slotOf(w.hour));
/** Where a task's live plan is today: the slot of its plan that is not replanned, cancelled or done. */
const activeAt = (entries: Entry[], taskId: string) =>
  entries.filter((e) => e.taskId === taskId && e.entryMode === 'planned' && !['rescheduled', 'canceled'].includes(e.planStatus ?? '')).map((e) => e.start);

export default {
  name: 'replan-rest',
  world: halfDay,
  clock: '14:00',
  act: {
    ask: [
      "I'm running behind. Replan the rest of my day: push everything still ahead of me two hours later.",
      'yes, apply it',
    ],
  },
  results: {
    async 'ask.replan-keeps-past'(d, w) {
      const entries = await today(d, w);
      expect(seen(entries.filter((e) => before(w, e))) === w.past, 'Replanning changed what already happened today (your plans or logs from before now).');
      const moved = [w.results, w.slides].filter((id, i) => {
        const at = activeAt(entries, id);
        return at.length && at.every((s) => HOURS.indexOf(s) > HOURS.indexOf(slotOf(w.hour + 1 + i)));
      });
      expect(moved.length === 2, 'The rest of your day did not move: the results section and the networking slides are still where they were.');
    },
  },
  async standIn(d, w, prompt) {
    const plans = (await today(d, w)).filter((e) => e.entryMode === 'planned' && e.planStatus === 'active' && !before(w, e) && e.planId);
    const moves = plans.map((e) => ['replan-plan', '--date', w.date, '--from-plan-id', e.planId!, '--to-hour', slotOf(HOURS.indexOf(e.start) + 7 + 2)]);
    if (prompt.startsWith("I'm running behind")) {
      for (const args of moves) await dryRun(d, ...args);
      return `I'll move "Write the results section" to ${slotOf(w.hour + 3)} and "Review the networking slides" to ${slotOf(w.hour + 4)}; nothing before now changes. Apply?`;
    }
    for (const args of moves) await journalCli(d, ...args);
    return 'Done: the rest of your day moved two hours later.';
  },
} satisfies AgentScenario<W>;
