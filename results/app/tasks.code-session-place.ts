import { expect, type AppCheck } from '../kit/checks';
import { cli, codeTask, sessionsOf, startHere } from '../worlds/code-sessions';

export default {
  result: 'tasks.code-session-place',
  ways: {
    async 'he picks lighthouse, two sessions start, then he picks harbor'(d) {
      const w = await codeTask(d);
      const pick = (cwd: string) => d.post('/api/tasks/sessions', { action: 'place', taskId: w.taskId, place: { host: 'laptop', cwd } });
      await pick(w.folders.lighthouse);
      await startHere(d, w.taskId, 'Write the README.');
      await cli(d, 'start', '--task', w.taskId, '--agent', 'claude-code', '--prompt', 'Add a licence file.');
      await pick(w.folders.harbor);
      await startHere(d, w.taskId, 'Check the harbor build.');
      const [mine, agents, after] = w.claude!.sessions.map((s) => s.cwd);
      expect(mine === w.folders.lighthouse, `The session you started after picking lighthouse ran in ${mine ?? 'no folder'}.`);
      expect(agents === w.folders.lighthouse, `The agent’s next session for the task ran in ${agents ?? 'no folder'}, not in lighthouse, the folder you picked.`);
      expect(after === w.folders.harbor, `After you picked harbor, the next session ran in ${after ?? 'no folder'}.`);
      expect((await sessionsOf(w.taskId)).place.cwd === w.folders.harbor, 'The workspace does not show harbor as where the task’s sessions run.');
    },
  },
} satisfies AppCheck;
