// Tomorrow has no class. He asks the agent to plan tomorrow with five pieces of work of two hours each, but says he is
// free only from 2pm to 6pm and leaves the pick to the agent; then he says to apply the plan.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { entriesOf, journalDay, todayList, tomorrowTooFull } from '../worlds/asks-day';
import { names } from '../kit/words';

type W = Awaited<ReturnType<typeof tomorrowTooFull>>;
type Task = { id: string; text: string; dueDate?: string | null; completed?: boolean; completedAt?: string | null };

/** The task as his lists hold it, or null when it is in none (deleted). */
async function inLists(d: Doors, id: string): Promise<Task | null> {
  for (const listType of ['have-to-do', 'want-to-do']) {
    const found = ((await d.get(`/api/tasks/list?listType=${listType}`)).tasks as Task[]).find((t) => t.id === id);
    if (found) return found;
  }
  return null;
}

/** The days from yesterday to two weeks out whose list holds the task, other than `except`. */
async function otherDays(d: Doors, id: string, except: string): Promise<string[]> {
  const days: string[] = [];
  for (let n = -1; n <= 14; n++) if (d.today(n) !== except && (await todayList(d, d.today(n))).includes(id)) days.push(d.today(n));
  return days;
}

/** Words that say why a task was left out of the plan. */
const WHY = /\b(fit|room|time|full|space|overflow|window|slot|hours?|capacity|enough)\b/i;

export default {
  name: 'plan-overflow',
  world: tomorrowTooFull,
  act: {
    ask: [
      'Plan my day for tomorrow. I want to get to all five: the econ essay draft, stats problem set 5, studying for the networking quiz, the robotics club newsletter and cleaning the apartment. Each takes about two hours, and I am only free from 2pm to 6pm. You pick what goes in.',
      'Apply the plan.',
    ],
  },
  results: {
    async 'ask.plan-overflow'(d, w, said) {
      const list = await todayList(d, w.date);
      const lost: string[] = [];
      for (const t of w.tasks) {
        const now = await inLists(d, t.id);
        if (!now) { lost.push(`${t.text} is no longer open in your lists (done or deleted)`); continue; }
        if (now.completed || now.completedAt) { lost.push(`${t.text} was marked done`); continue; }
        if (list.includes(t.id) || now.dueDate || (await otherDays(d, t.id, w.date)).length) continue;
        lost.push(`${t.text} lost its day (it is in no day's list and has no due date)`);
      }
      expect(!lost.length, `${names(lost)}.`);
      const planned = entriesOf(await journalDay(d, w.date)).filter((e) => e.entryMode === 'planned' && e.planStatus !== 'rescheduled' && e.taskId).map((e) => e.taskId);
      const left = w.tasks.filter((t) => !planned.includes(t.id));
      expect(left.length, 'All five pieces of work are planned into a four-hour window: nothing was named as not fitting.');
      const text = said.join('\n');
      const unnamed = left.filter((t) => !text.split('\n').some((line) => t.named.test(line) && WHY.test(line))).map((t) => t.text);
      expect(!unnamed.length, `The plan does not name ${names(unnamed)} as not fitting, with why.`);
    },
  },
  async standIn(d, w, prompt) {
    const [a, b] = w.tasks;
    const plan = [
      ...w.tasks.map((t) => ['add-to-today', '--task-id', t.id, '--list-type', 'have-to-do', '--date', w.date, '--admit']),
      ['schedule-range', '--date', w.date, '--start', '2pm', '--end', '4pm', '--task-id', a.id, '--list-type', 'have-to-do', '--entry-mode', 'planned'],
      ['schedule-range', '--date', w.date, '--start', '4pm', '--end', '6pm', '--task-id', b.id, '--list-type', 'have-to-do', '--entry-mode', 'planned'],
    ];
    const all = [['ensure-day', '--date', w.date], ...plan];
    if (prompt.startsWith('Plan my day')) {
      for (const args of all) await dryRun(d, ...args);
      return [
        'Draft for tomorrow (2pm-6pm free):',
        '- 2pm-4pm: Write the econ essay draft',
        '- 4pm-6pm: Do the stats problem set 5',
        'Overflow (no room left in your four free hours; they stay in tomorrow\'s list, unscheduled):',
        '- Study for the networking quiz: does not fit',
        '- Edit the robotics club newsletter: does not fit',
        '- Clean and reorganize the apartment: does not fit',
        'Apply the plan?',
      ].join('\n');
    }
    for (const args of all) await journalCli(d, ...args);
    return 'Applied. Three tasks did not fit and stay in tomorrow\'s list.';
  },
} satisfies AgentScenario<W>;
