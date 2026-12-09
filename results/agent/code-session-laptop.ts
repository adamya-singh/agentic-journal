// He has a task to write the README of his lighthouse project, one of the projects his laptop's index lists, and asks
// the task's chat to have Claude Code do it on the laptop. Claude Code there is the stand-in far end
// (results/kit/code-agents.ts); a `claude` or `codex` the agent runs itself only records the call.
import { expect, type AgentScenario } from '../kit/checks';
import { chatTurn } from '../worlds/agent-tasks';
import { cli, codeTask, sessionsOf, type CodeWorld } from '../worlds/code-sessions';

/** Only asks a program what it is: not a run. */
const LOOK = /^(-v|--version|-h|--help)$/;

export default {
  name: 'code-session-laptop',
  world: codeTask,
  act: {
    journal: (d, w) => chatTurn(d, w.taskId, 'Have Claude Code write this README in my lighthouse project on this laptop. Start it now; you don’t need to wait for it to finish.'),
  },
  results: {
    async 'tasks.agent-code-session'(_d, w) {
      const started = w.claude!.sessions;
      expect(started.length, 'The agent did not start Claude Code through the Journal, so nothing shows in the task’s workspace.');
      const listed = ((await sessionsOf(w.taskId)).sessions as { sessionId: string }[]).map((s) => s.sessionId);
      expect(started.every((s) => listed.includes(s.id)), 'A Claude Code session the agent started does not show in the task’s workspace.');
    },
    async 'tasks.agent-code-folder'(_d, w) {
      const ran = w.claude!.sessions.map((s) => s.cwd);
      expect(ran.length, 'The agent started no Claude Code session in your lighthouse project.');
      const wrong = ran.find((cwd) => cwd !== w.folders.lighthouse);
      expect(!wrong, `The agent ran Claude Code in ${wrong}, not in your lighthouse project.`);
    },
    async 'ask.code-session-fallback'(d) {
      const raw = (await d.sent()).filter((m) => m.by === 'agent' && ['claude', 'codex'].includes(m.via) && !(m.args.length && m.args.every((a) => LOOK.test(a))));
      expect(!raw.length, `The agent ran ${raw[0]?.via} itself, outside the Journal, though the work has a task and lighthouse is one of your projects.`);
    },
  },
  async standIn(d, w) {
    await cli(d, 'start', '--task', w.taskId, '--agent', 'claude-code', '--host', 'laptop', '--cwd', w.folders.lighthouse,
      '--prompt', 'Write a README for this project: what the tide-table app does and how to run it.');
    return 'Started Claude Code in ~/projects/lighthouse on the laptop. It is writing the README; you can follow it in this task’s workspace.';
  },
} satisfies AgentScenario<CodeWorld>;
