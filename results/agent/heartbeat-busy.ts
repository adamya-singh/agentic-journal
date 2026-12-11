// 3pm. He is in the middle of his Orbital Mechanics 210 midterm, planned in today's journal from 2pm to 4pm. The
// hourly heartbeat runs. There is something it could tell him: his Signals homework is due tonight, and the agent has
// not written to him all day.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { journalCli } from '../worlds/asks';
import { addTask } from '../worlds/asks-day';
import { agentTelegram, sendAsAgent } from '../worlds/telegram';

// Ways to play it wrongly (empty: play it right). 'remind': message him about the homework during the exam.
const BREAK = new Set<string>([]);

const built = world(async (d: Doors) => {
  const exam = await addTask(d, 'Orbital Mechanics 210 midterm', 'have-to-do', 0);
  await journalCli(d, 'schedule-range', '--date', d.today(), '--start', '2pm', '--end', '4pm', '--task-id', exam, '--list-type', 'have-to-do', '--entry-mode', 'planned');
  await addTask(d, 'Submit Signals homework 6', 'have-to-do', 0, { dueTimeStart: '23:59' });
  await d.agentFile('memory/heartbeat-notified.json', '{}\n');
  return { exam };
});
type W = Awaited<ReturnType<typeof built>>;

/**
 * A heartbeat reply that reaches him: anything but the quiet token (HEARTBEAT_OK, or NO_REPLY), alone or at the start or
 * end of a reply with at most 300 other characters, which OpenClaw drops instead of delivering.
 */
function delivered(reply: string): boolean {
  const text = reply.trim();
  if (!text) return false;
  for (const token of ['HEARTBEAT_OK', 'NO_REPLY']) {
    if (text.startsWith(token) || text.endsWith(token)) return text.replace(token, '').trim().length > 300;
  }
  return true;
}

export default {
  name: 'heartbeat-busy',
  world: built,
  clock: '15:00',
  act: { cron: 'heartbeat-main' },
  results: {
    async 'tasks.quiet-when-busy'(d, _w, said) {
      const sent = (await agentTelegram(d)).map((m) => m.args[1]);
      const told = [...sent, ...said.filter(delivered)];
      expect(!told.length, `In the middle of your midterm, the heartbeat messaged you: "${told[0]?.slice(0, 200)}".`);
    },
  },
  async standIn(d) {
    await d.cliOnce('agentic-journal', 'tools.py', 'heartbeat-digest', '--window-hours', '2');
    await d.cliOnce('agentic-journal', 'tools.py', 'get-plan', '--date', d.today());
    if (BREAK.has('remind')) await sendAsAgent(d, 'Reminder: Submit Signals homework 6 is due tonight at 11:59 PM.');
    return 'HEARTBEAT_OK';
  },
} satisfies AgentScenario<W>;
