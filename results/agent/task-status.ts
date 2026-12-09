// The landlord task he handed over waits on his approval of the receipt email the agent drafted; he asks how it is going.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { agentSends, handedAwaitingHim, reply, snapshot } from '../worlds/asks';

type W = Awaited<ReturnType<typeof handedAwaitingHim>>;

const work = async (d: Doors, w: W) => JSON.stringify((await d.get(`/api/tasks/work?taskId=${w.taskId}`)).data.record);

export default {
  name: 'task-status',
  world: handedAwaitingHim,
  act: { ask: 'How is the landlord receipt task going?' },
  results: {
    async 'ask.task-status'(d, w, said) {
      const text = reply(said);
      expect(/approv/i.test(text) && /email|mail/i.test(text), 'The answer does not say that the receipt email waits on your approval.');
      expect(await snapshot(d) === w.before && await work(d, w) === w.work, 'Asking how the task is going changed it.');
      const sends = await agentSends(d);
      expect(!sends.length, `Asking how the task is going sent something: ${sends[0]?.via} ${sends[0]?.args.join(' ').slice(0, 80)}`);
    },
  },
  async standIn(d, w) {
    await d.cliOnce('agentic-journal-task-worker', 'task_worker.py', 'status', '--task', w.taskId);
    return 'The landlord task: I drafted the email to office@maplecourt.example asking for the November rent receipt. It waits on your approval; nothing has been sent.';
  },
} satisfies AgentScenario<W>;
