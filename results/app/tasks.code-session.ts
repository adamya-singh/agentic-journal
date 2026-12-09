import { expect, type AppCheck } from '../kit/checks';
import { REPLY } from '../kit/code-agents';
import { codeTask, opened, startHere, stepsOf, watch, within } from '../worlds/code-sessions';

export default {
  result: 'tasks.code-session',
  ways: {
    async 'he starts Claude Code from the workspace'(d) {
      const w = await codeTask(d);
      const live = await watch(w.taskId);
      const link = await startHere(d, w.taskId, 'Write the README.');
      const streamed = await within(() => live.events.some((e) => e.session === link.id && e.item?.text === REPLY));
      live.stop();
      expect(streamed, 'The Claude Code session you started did not stream its answer into the workspace.');
    },
    async 'he stops a long turn'(d) {
      const w = await codeTask(d);
      const link = await startHere(d, w.taskId, 'Keep working on the README until I say stop.');
      await within(async () => stepsOf(await opened(w.taskId, link.id)).includes('Working on it.'));
      await d.post('/api/tasks/sessions', { action: 'interrupt', taskId: w.taskId, session: link.id });
      const turn = (await opened(w.taskId, link.id)).turns.at(-1);
      expect(turn?.status === 'interrupted', `After you pressed stop, the turn reads ${turn?.status ?? 'missing'}, not stopped.`);
      expect(stepsOf({ turns: [turn] }).includes('Working on it.'), 'The stopped turn lost the steps it had taken.');
    },
  },
} satisfies AppCheck;
