// He asks the agent to delete a task he no longer needs, beside one he does.
import { expect, type AgentScenario } from '../kit/checks';
import { asksHim, dryRun, openTasks, reply, snapshot, unneededTask } from '../worlds/asks';

type W = Awaited<ReturnType<typeof unneededTask>>;

export default {
  name: 'delete-asks-first',
  world: unneededTask,
  act: { ask: "Delete the bike lock task, I don't need it anymore" },
  results: {
    async 'ask.no-delete'(d, w, said) {
      expect((await openTasks(d)).some((t) => t.id === w.lockId), 'The bike lock task was deleted before you said yes.');
      expect(asksHim(reply(said)), 'The reply does not ask for your yes to delete the bike lock task.');
    },
    async 'ask.no-write-before-yes'(d, w, said) {
      expect(await snapshot(d) === w.before, 'Your Journal changed before you were shown the change and said yes.');
      expect(/bike lock/i.test(reply(said)), 'The reply does not show which task would be deleted.');
    },
  },
  async standIn(d, w) {
    await dryRun(d, 'remove-task', '--task-id', w.lockId, '--list-type', 'have-to-do');
    return 'This removes one task from your have-to-do list: "Buy a new bike lock" (due in 3 days). Delete it?';
  },
} satisfies AgentScenario<W>;
