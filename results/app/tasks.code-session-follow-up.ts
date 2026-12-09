import { expect, type AppCheck, type Doors } from '../kit/checks';
import { REPLY } from '../kit/code-agents';
import { cli, codeTask, opened, stepsOf, within } from '../worlds/code-sessions';

/** The agent starts Claude Code on the task with the hub CLI; once it works or answered, the world and the session's id. */
async function started(d: Doors, prompt: string) {
  const w = await codeTask(d);
  const { id } = await cli(d, 'start', '--task', w.taskId, '--agent', 'claude-code', '--prompt', prompt);
  await within(async () => stepsOf(await opened(w.taskId, id)).some((s) => s === 'Working on it.' || s === REPLY));
  return { w, id, flags: ['--task', w.taskId, '--session', id] };
}

export default {
  result: 'tasks.code-session-follow-up',
  ways: {
    async 'a follow-up after it answered'(d) {
      const { w, id, flags } = await started(d, 'Write the README.');
      await cli(d, 'send', ...flags, '--prompt', 'Now add a usage section.', '--wait', '--timeout', '20');
      expect(w.claude!.sessions[0].heard.at(-1) === 'Now add a usage section.', 'Your follow-up did not reach the Claude Code session.');
      const turns = (await opened(w.taskId, id)).turns;
      expect(turns.length === 2 && stepsOf({ turns: [turns[1]] }).includes(REPLY), 'The answer to your follow-up does not show in the workspace.');
    },
    async 'a steer while it works'(d) {
      const { w, id, flags } = await started(d, 'Keep working on the README until I say stop.');
      await cli(d, 'steer', ...flags, '--prompt', 'Mention the tide tables too.');
      expect(w.claude!.sessions[0].heard.at(-1) === 'Mention the tide tables too.', 'Your steer did not reach the running Claude Code session.');
      const shown = await within(async () => stepsOf(await opened(w.taskId, id)).join('\n').includes(`Mention the tide tables too.\n${REPLY}`));
      expect(shown, 'Your steer and what Claude Code said after it do not show in the workspace.');
    },
    async 'a stop while it works'(d) {
      const { w, id, flags } = await started(d, 'Keep working on the README until I say stop.');
      await cli(d, 'stop', ...flags);
      const detail = await opened(w.taskId, id);
      expect(detail.turns.at(-1)?.status === 'interrupted' && detail.state === 'idle', `After the stop, the session reads ${detail.state} and its turn ${detail.turns.at(-1)?.status}.`);
    },
  },
} satisfies AppCheck;
