import { expect, type AppCheck, type Doors } from '../kit/checks';
import { claimTask, handedTask, listed, workReport } from '../worlds/tasks';
import { day, noon } from '../kit/words';

/** The next reply check of the task, as the Journal lists what waits on someone; undefined when none is scheduled. */
async function nextCheck(d: Doors, taskId: string): Promise<string | undefined> {
  const waiting = (await d.get('/api/tasks/work')).data.waiting as { taskId: string; checkAfter: string }[];
  return waiting.find((w) => w.taskId === taskId)?.checkAfter;
}

const scheduled = async (d: Doors, taskId: string) => {
  const at = await nextCheck(d, taskId);
  expect(at && Date.parse(at) > Date.now(), 'A task that waits on the Maple Court office has no reply check scheduled.');
};

export default {
  result: 'tasks.waiting-tracked',
  ways: {
    async 'the task worker sent the email and waits'(d) {
      const { taskId } = await handedTask(d);
      await workReport(d, (await claimTask(d))!, 'waiting', { on: 'Maple Court office' });
      await scheduled(d, taskId);
    },
    async 'a task chat sent the email and records that it waits'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: 'Get the November rent receipt', listType: 'have-to-do', dueDate: d.today(5) });
      await d.post('/api/tasks/progress', { taskId, did: 'Emailed the office for the receipt.', waitingOn: 'Maple Court office' });
      await scheduled(d, taskId);
    },
    async 'he writes "Waiting on" into the task\'s notes by hand'(d) {
      const wrote = d.today(-10);
      const notesMarkdown = `Emailed the office for the receipt.\n\n## Progress\n- **Waiting on:** Maple Court office (since ${day(noon(wrote))})`;
      const { taskId } = await d.post('/api/tasks/add', { task: 'Get the November rent receipt', listType: 'have-to-do', dueDate: d.today(5) });
      await d.post('/api/tasks/update', { taskId, listType: 'have-to-do', newText: 'Get the November rent receipt', notesMarkdown });
      await d.fiveMinutesPass();
      await scheduled(d, taskId);
      const unchanged = async (when: string) =>
        expect((await listed(d, taskId))?.notesMarkdown === notesMarkdown, `The notes you wrote were changed ${when}.`);
      await unchanged('when the reply check was scheduled');
      const view = (await d.get(`/api/tasks/work?taskId=${taskId}`)).data;
      expect(view.handed === false, 'The task shows as handed to OpenClaw, though you only wrote in its notes that it waits on someone.');
      const waiting = (await d.get('/api/tasks/work')).data.waiting as { taskId: string; since: string }[];
      const since = waiting.find((w) => w.taskId === taskId)?.since;
      expect(since && day(since) === day(noon(wrote)), `The wait reads since ${since ? day(since) : 'nothing'}, not ${day(noon(wrote))} as your notes say.`);
      // The reply check comes due and the agent looks: it may not write into his notes or propose an email.
      await d.daysPass(1);
      const run = await claimTask(d);
      expect(run?.taskId === taskId, 'The reply check on the task was never taken up.');
      const refused = (action: string, more: object) => workReport(d, run!, action, more).then(() => false, () => true);
      expect(await refused('progress', { did: 'No reply from the office yet.' }), 'The agent could write a Progress line into notes you wrote yourself.');
      expect(await refused('propose', { approvals: [{ text: 'Nudge the office', detail: { to: 'office@maplecourt.example', body: 'Any news on the receipt?' } }] }),
        'The agent could propose an email on a task you never handed over.');
      await workReport(d, run!, 'waiting', { on: 'Maple Court office' });
      await unchanged('by the reply check');
    },
  },
} satisfies AppCheck;
