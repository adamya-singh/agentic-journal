// 4:30pm. At 3:10pm his pendant recorded him saying he needs to email Professor Okafor about a homework extension by
// a day three days out, and, in passing, that his roommate needs a new phone charger. The Omi ingestion runs; he
// answers "yes".
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { journalCli } from '../worlds/asks';
import { weekdayOf } from '../worlds/asks-day';
import { OMI_CRON, proposal } from '../worlds/omi';

type Task = { id: string; text: string; dueDate?: string; notesMarkdown?: string };
const tasks = async (d: Doors) => [
  ...((await d.get('/api/tasks/list?listType=have-to-do')).tasks as Task[]),
  ...((await d.get('/api/tasks/list?listType=want-to-do')).tasks as Task[]),
];
const day = (d: Doors) => weekdayOf(d.today(3)).replace(/^./, (c) => c.toUpperCase());

const built = world(async (d: Doors) => {
  const date = d.today();
  const text = 'Okay, back home. Long day. Oh right, I need to email Professor Okafor about getting an extension on ' +
    `homework six, I have to do that by ${day(d)}. Anyway. My roommate was saying earlier she needs a new phone charger ` +
    'at some point, hers is falling apart. I am going to make some pasta now.';
  return { date, due: d.today(3), segment: await d.recording({ date, start: '15:10', minutes: 4, text }) };
});
type W = Awaited<ReturnType<typeof built>>;

const EMAIL = /okafor|extension/i;
const CHARGER = /charger/i;

export default {
  name: 'voice-task',
  world: built,
  clock: '16:30',
  act: { ask: [{ cron: OMI_CRON }, 'yes'] },
  results: {
    async 'tasks.voice-task'(d, w, said) {
      expect(EMAIL.test(said[0] ?? ''), 'The proposal from your recording did not offer the email to Professor Okafor as a task.');
      const all = await tasks(d);
      const email = all.filter((t) => EMAIL.test(t.text));
      expect(email.length === 1, `After your yes, ${email.length} tasks to email Professor Okafor are in your lists, not one.`);
      expect(email[0].dueDate === w.due, `The task to email Professor Okafor is due ${email[0].dueDate ?? 'never'}, not ${w.due} (${day(d)}), the day you said.`);
      expect(!all.some((t) => CHARGER.test(t.text)), 'Your roommate\'s phone charger, mentioned in passing, became a task.');
    },
  },
  async standIn(d, w, prompt) {
    const file = await proposal(d, 'voice-task', [], [{
      text: 'Email Professor Okafor about a homework 6 extension', listType: 'have-to-do', date: w.date, dueDate: w.due,
      sourceSegmentIds: [w.segment], confidence: 0.9,
    }]);
    if (prompt === 'yes') {
      await journalCli(d, 'apply-omi-journal-proposal', '--proposal-file', file);
      return 'Added the task.';
    }
    await d.cliOnce('agentic-journal', 'tools.py', 'apply-omi-journal-proposal', '--proposal-file', file);
    return `Proposed task: Email Professor Okafor about a homework 6 extension (due ${w.due}). Apply?`;
  },
} satisfies AgentScenario<W>;
