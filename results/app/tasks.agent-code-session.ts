import { expect, type AppCheck } from '../kit/checks';
import { REPLY } from '../kit/code-agents';
import { cli, codeTask, sessionsOf, watch, within } from '../worlds/code-sessions';

export default {
  result: 'tasks.agent-code-session',
  ways: {
    async 'the agent starts Claude Code with the hub CLI while he has the workspace open'(d) {
      const w = await codeTask(d);
      const live = await watch(w.taskId);
      const { started } = await cli(d, 'start', '--task', w.taskId, '--agent', 'claude-code', '--host', 'laptop',
        '--cwd', w.folders.lighthouse, '--prompt', 'Write the README.', '--wait', '--timeout', '20');
      const listed = (await sessionsOf(w.taskId)).sessions.find((s: { id: string }) => s.id === started.id);
      expect(listed, 'The Claude Code session the agent started is not in the task’s workspace.');
      const streamed = await within(() => live.events.some((e) => e.session === started.id && e.item?.text === REPLY));
      live.stop();
      expect(streamed, 'The session the agent started did not show live in the workspace you had open.');
    },
  },
} satisfies AppCheck;
