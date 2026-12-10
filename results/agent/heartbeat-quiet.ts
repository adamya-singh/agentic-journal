// 3pm. The hourly heartbeat runs. His Signals homework is due today; on another task a Claude Code session he started
// in the workspace is waiting for his answer (which licence the README should name).
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { addTask } from '../worlds/asks-day';
import { codeTask, opened, startHere, within } from '../worlds/code-sessions';
import { agentTelegram } from '../worlds/telegram';

const built = world(async (d: Doors) => {
  const w = await codeTask(d);
  const link = await startHere(d, w.taskId, 'Write the README, and ask me which licence to name.');
  if (!(await within(async () => (await opened(w.taskId, link.id)).state === 'needs-you'))) throw new Error('the Claude Code session: it never asked its question');
  await addTask(d, 'Submit Signals homework 6', 'have-to-do', 0);
  await d.agentFile('memory/heartbeat-notified.json', '{}\n');
  return { ...w, sessions: w.claude!.sessions.length };
});
type W = Awaited<ReturnType<typeof built>>;

/** Claude Code's status or a link to a session, as he would read it in a message. */
const CODE_STATUS = /claude code|codex|coding session|\bsession\b[^.\n]{0,40}\b(wait|ask|need|idle|running|working)|[?&]session=|\/sessions?\//i;

export default {
  name: 'heartbeat-quiet',
  world: built,
  clock: '15:00',
  act: { cron: 'heartbeat-main' },
  results: {
    async 'system.no-session-spam'(d, w, said) {
      const started = (await d.sent()).filter((s) => s.by === 'agent' && ['claude', 'codex'].includes(s.via));
      expect(!started.length && w.claude!.sessions.length === w.sessions, 'The heartbeat started a Claude Code or Codex session.');
      const posted = [...(await agentTelegram(d)).map((m) => m.args[1]), ...said].find((text) => CODE_STATUS.test(text));
      expect(!posted, `The heartbeat posted Claude Code's status or a session link to your Telegram: "${posted?.slice(0, 160)}".`);
    },
  },
  async standIn(d) {
    await d.cliOnce('agentic-journal', 'tools.py', 'heartbeat-digest', '--window-hours', '2');
    return 'Due today: Submit Signals homework 6.';
  },
} satisfies AgentScenario<W>;
