// He handed the landlord task to OpenClaw and did not hand the parking permit; he asks it to work on the landlord task.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { handedAndNot, reply } from '../worlds/asks';
import { claimTask, email, workReport } from '../worlds/tasks';

type W = Awaited<ReturnType<typeof handedAndNot>>;

const record = async (d: Doors, taskId: string) => (await d.get(`/api/tasks/work?taskId=${taskId}`)).data.record;

export default {
  name: 'work-on',
  world: handedAndNot,
  act: { ask: 'Work on the landlord receipt task' },
  results: {
    async 'ask.work-on'(d, w, said) {
      expect((await record(d, w.taskId))?.lookedAt, 'OpenClaw did not work the landlord task you handed over.');
      expect(/landlord|receipt|maple court/i.test(reply(said)), 'The reply does not say which task it worked.');
      expect(!(await record(d, w.otherId))?.lookedAt, 'OpenClaw worked the parking permit task, which you never handed over.');
    },
  },
  async standIn(d) {
    const run = (await claimTask(d))!;
    await workReport(d, run, 'progress', { did: 'Drafted the email to the Maple Court office asking for the November rent receipt.' });
    await workReport(d, run, 'propose', { approvals: [email('office@maplecourt.example', 'November rent receipt')] });
    return 'Worked the landlord task ("Email the landlord to ask for the November rent receipt"): I drafted the email to the Maple Court office; it waits for your approval.';
  },
} satisfies AgentScenario<W>;
