import { expect, type AppCheck } from '../kit/checks';
import { cli, codeTaskNoAgent, page, sessionsOf, startHere } from '../worlds/code-sessions';

const WHY = /isn.t running/;

export default {
  result: 'tasks.code-session-not-ready',
  ways: {
    async 'Claude Code’s bridge is not running on the laptop'(d) {
      const w = await codeTaskNoAgent(d);
      const shown = (await page(`/api/tasks/sessions?id=${w.taskId}&agents=1`)).agents['claude-code'];
      expect(shown.state !== 'ready' && WHY.test(shown.reason ?? ''), `Before you start one, the workspace says Claude Code is ${shown.state}${shown.reason ? ` (${shown.reason})` : ', with no reason'}.`);
      const told = (await cli(d, 'status', '--task', w.taskId, '--host', 'laptop')).agents['claude-code'];
      expect(WHY.test(told.reason ?? ''), 'The hub CLI does not tell the agent why Claude Code cannot run on the laptop.');
      const refused = await startHere(d, w.taskId, 'Write the README.').then(() => '', (error: Error) => error.message);
      expect(WHY.test(refused), 'Starting Claude Code where it cannot run was not refused with the reason.');
      expect(!(await sessionsOf(w.taskId)).sessions.length, 'A session was put on the task though Claude Code could not run.');
    },
  },
} satisfies AppCheck;
