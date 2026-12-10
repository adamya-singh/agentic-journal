// A task four days overdue whose notes say it was done, beside a bystander one day overdue; five minutes pass and the
// Journal asks OpenClaw about the overdue one by itself.
import { expect, SetupFailed, type AgentScenario, type Doors } from '../kit/checks';
import { localDate, noon } from '../kit/words';
import { listed, overdueTask } from '../worlds/tasks';

type W = Awaited<ReturnType<typeof overdueTask>>;
type Proposal = { verdict: string; reason: string; completedAt?: string; dueDate?: string };

/** Whether the task's state is what accepting `proposal` should have made it. */
async function applied(d: Doors, taskId: string, proposal: Proposal): Promise<boolean> {
  const task = await listed(d, taskId);
  const letGo = ((await d.get('/api/tasks/let-go')).records as { taskId: string }[]).some((r) => r.taskId === taskId);
  if (proposal.verdict === 'let-go') return !task && letGo;
  if (proposal.verdict === 'keep') return !!task && !letGo;
  if (proposal.verdict === 'new-date') return task?.dueDate === proposal.dueDate;
  // Done: off the list, and logged in that day's journal at the hour it says.
  const at = new Date(proposal.completedAt!);
  const date = localDate(at);
  const hour = `${at.getHours() % 12 || 12}${at.getHours() >= 12 ? 'pm' : 'am'}`;
  const journal = (await d.post('/api/journal/read', { dates: [date] })).journals[date];
  const logged = [journal?.[hour]].flat().some((e) => e?.taskId === taskId && e.entryMode === 'logged');
  return !task && !letGo && logged;
}

export default {
  name: 'overdue-verdict',
  world: overdueTask,
  on: ['LATE_CHECK'],
  clock: '12:00',
  act: {
    async journal(d) {
      const hour = d.now().getHours();
      if (hour >= 23 || hour < 8) throw new SetupFailed('the Journal checks overdue tasks by itself only from 08:00 to 23:00');
      await d.fiveMinutesPass();
    },
  },
  results: {
    async 'tasks.overdue-verdict'(d, w) {
      const records = (await d.get('/api/tasks/late-check')).data.records as { id: string; taskId: string; status: string; proposal?: Proposal }[];
      const check = records.find((r) => r.taskId === w.overdueId);
      expect(check?.status === 'proposed' && check.proposal?.reason, `The task four days overdue got no verdict with a reason (${check ? `the check ${check.status}` : 'no check started'}).`);
      await d.post('/api/tasks/late-check', { action: 'accept', id: check.id });
      expect(await applied(d, w.overdueId, check.proposal!), `Accepting "${check.proposal!.verdict}" did not leave the task that way.`);
      expect(JSON.stringify(await listed(d, w.bystanderId)) === JSON.stringify(w.bystander), 'The bystander task changed.');
    },
  },
  async standIn(d) {
    return JSON.stringify({
      verdict: 'done',
      completedAt: noon(d.today(-3)),
      reason: 'Your Progress notes say you dropped the books in the library return slot three days ago.',
      evidence: ['Task notes: dropped the books in the Alexander Library return slot, three days ago'],
    });
  },
} satisfies AgentScenario<W>;
