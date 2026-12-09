import { expect, type AppCheck } from '../kit/checks';
import { cli, codeTask } from '../worlds/code-sessions';

export default {
  result: 'tasks.agent-code-folder',
  ways: {
    async 'the agent starts Claude Code in the project the hub offers it'(d) {
      const w = await codeTask(d);
      const offered = (await cli(d, 'places', '--task', w.taskId, '--host', 'laptop')).places as { label: string; cwd: string }[];
      const project = offered.find((p) => p.label === 'lighthouse');
      expect(project, 'The places the agent is offered do not list your lighthouse project.');
      await cli(d, 'start', '--task', w.taskId, '--agent', 'claude-code', '--host', 'laptop', '--cwd', project.cwd, '--prompt', 'Write the README.');
      const ran = w.claude!.sessions.map((s) => s.cwd);
      expect(ran.length === 1 && ran[0] === w.folders.lighthouse, `The session the agent started ran in ${ran.join(', ') || 'no folder'}, not in your lighthouse project.`);
    },
  },
} satisfies AppCheck;
