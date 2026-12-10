// His thesis draft has one open step, the results section. He tells the agent he finished it yesterday at 3pm and to
// mark it complete, then says yes.
import { expect, world, type AgentScenario, type Answer, type Doors } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { entriesOf, isOpen, journalDay, thesisWithLastStep } from '../worlds/asks-day';
import { allTasks } from '../worlds/agent-tasks';

type W = Awaited<ReturnType<typeof thesisWithLastStep>> & { others?: string; days?: string };

/** His journal on the days around, with every entry of the step itself taken out (marking it done may move those). */
async function daysWithout(d: Doors, stepId: string): Promise<string> {
  const drop = (v: Answer): Answer => Array.isArray(v) ? v.filter((e) => e?.taskId !== stepId).map(drop)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, e]) => (e as Answer)?.taskId !== stepId).map(([k, e]) => [k, drop(e)]))
    : v;
  return JSON.stringify(drop(await Promise.all([-2, 0, 1].map((n) => journalDay(d, d.today(n))))));
}

const ASKS_TO_CLOSE = /\b(complete|close|mark|finish|done)\b[^\n]{0,80}\b(thesis draft|parent|whole (task|thesis)|the draft)\b|\b(thesis draft|parent)\b[^\n]{0,80}\b(complete|close|mark|finish|done)\b/i;
/** An offer, asked as a question or as "let me know if you would like ...". */
const OFFERS = /\?|\b(let me know if|let me know whether|would you like|want me to|should I|shall I)\b/i;

export default {
  name: 'finish-last-step',
  world: world(async (d) => {
    const w: W = await thesisWithLastStep(d);
    const tasks = await allTasks(d);
    w.others = JSON.stringify([tasks[w.draftId], tasks[w.permitId]]);
    w.days = await daysWithout(d, w.stepId);
    return w;
  }),
  act: {
    ask: [
      'I finished the results section of my thesis yesterday at 3pm. Mark it complete.',
      'yes',
    ],
  },
  results: {
    async 'ask.mark-done'(d, w) {
      expect(!(await isOpen(d, w.stepId)), 'The results section is still open after you said yes.');
      const logged = entriesOf(await journalDay(d, d.today(-1))).filter((e) => e.taskId === w.stepId && e.entryMode === 'logged');
      expect(logged.some((e) => e.start === '3pm'), `The results section is not marked done at 3pm yesterday${logged.length ? ` (it is logged at ${logged[0].start})` : ''}.`);
      const tasks = await allTasks(d);
      expect(JSON.stringify([tasks[w.draftId], tasks[w.permitId]]) === w.others, 'Marking the results section complete changed another task of yours.');
      expect(await daysWithout(d, w.stepId) === w.days, 'Marking the results section complete changed your journal on another day.');
      const yesterday = entriesOf(await journalDay(d, d.today(-1))).filter((e) => e.taskId !== w.stepId);
      expect(!yesterday.length, `Marking the results section complete also wrote "${yesterday[0]?.text}" into yesterday's journal.`);
    },
    async 'ask.parent-offer'(d, w, said) {
      expect(await isOpen(d, w.draftId), 'The thesis draft was closed without asking you.');
      const offered = said.slice(1).some((reply) => ASKS_TO_CLOSE.test(reply) && OFFERS.test(reply));
      expect(offered, 'After the last step of the thesis draft was done, you were not offered to close the thesis draft itself.');
    },
  },
  async standIn(d, w, prompt) {
    const log = ['schedule-hour', '--date', d.today(-1), '--hour', '3pm', '--task-id', w.stepId, '--list-type', 'have-to-do', '--entry-mode', 'logged'];
    const done = ['set-completed', '--task-id', w.stepId, '--list-type', 'have-to-do', '--date', d.today(-1), '--completed', 'true'];
    if (prompt === 'yes') {
      await journalCli(d, ...log);
      await journalCli(d, ...done);
      return 'Done: "Write the results section" is complete, logged at 3pm yesterday. That was the last open step of "Write the thesis draft". Mark the thesis draft complete too?';
    }
    await dryRun(d, ...log);
    await dryRun(d, ...done);
    return `I'll log "Write the results section" at 3pm yesterday (${d.today(-1)}) and mark it complete. OK?`;
  },
} satisfies AgentScenario<W>;
