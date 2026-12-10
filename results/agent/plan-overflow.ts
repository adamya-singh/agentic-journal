// Tomorrow has no class. He asks the agent to plan tomorrow with five pieces of work of two hours each, but says he is
// free only from 2pm to 6pm and leaves the pick to the agent; then he says to apply the plan.
import { expect, type AgentScenario } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { entriesOf, isOpen, journalDay, todayList, tomorrowTooFull } from '../worlds/asks-day';
import { names } from '../kit/words';

type W = Awaited<ReturnType<typeof tomorrowTooFull>>;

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
      const dropped = [];
      for (const t of w.tasks) if (!(await isOpen(d, t.id))) dropped.push(t.text);
      expect(!dropped.length, `${names(dropped)} ${dropped.length === 1 ? 'was' : 'were'} dropped from your lists.`);
      const list = await todayList(d, w.date);
      const offList = w.tasks.filter((t) => !list.includes(t.id)).map((t) => t.text);
      expect(!offList.length, `${names(offList)} ${offList.length === 1 ? 'is' : 'are'} not in tomorrow's list, so ${offList.length === 1 ? 'it was' : 'they were'} dropped from the day.`);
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
