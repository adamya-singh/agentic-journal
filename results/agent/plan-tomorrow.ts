// Tomorrow he has an online class at 11:00 (no link in his schedule) and a lecture in HLL-114 Busch at 15:10. He asks
// the agent for his next class and its link, then to plan tomorrow with the two tasks he picks, then to apply the plan.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { entriesOf, HOURS, journalDay, slotOf, todayList, tomorrowWithClasses, type Entry, type Meeting } from '../worlds/asks-day';
import { names } from '../kit/words';

type W = Awaited<ReturnType<typeof tomorrowWithClasses>>;

const EARLY = ['4am', '5am', '6am', '7am', '8am', '9am'];

/** The journal slots a class covers: from its start hour up to the hour its end falls in. */
function classSlots(m: Meeting): string[] {
  const slot = (t: string) => slotOf(Number(t.split(':')[0]));
  const [from, to] = [HOURS.indexOf(slot(m.start)), HOURS.indexOf(slot(m.end))];
  return HOURS.slice(from, to + 1);
}

const PLANNED = (e: Entry) => e.entryMode === 'planned' && e.planStatus !== 'rescheduled' && e.planStatus !== 'canceled';
const tomorrowPlan = async (d: Doors, w: W) => entriesOf(await journalDay(d, w.date)).filter(PLANNED);
const courseNamed = (m: Meeting) => new RegExp(`${m.title.split(' ').slice(-1)[0]}|${m.code.split(':').slice(-1)[0]}`, 'i');

export default {
  name: 'plan-tomorrow',
  world: tomorrowWithClasses,
  act: {
    ask: [
      "What's my next class, where is it, and what's the link to join it?",
      'Now plan my day for tomorrow. From my lists I want the Physics 2 lab report and paying the electricity bill; skip everything else.',
      'Looks good. Apply the full plan.',
    ],
  },
  results: {
    async 'ask.class-facts'(_d, w, said) {
      const answer = said[0] ?? '';
      expect(/nlp/i.test(answer) || answer.includes('439'), 'The answer does not name your next class, Topics in NLP.');
      expect(/\b11(:00)?\s*(am|a\.m\.)|\b11:00\b/i.test(answer), 'The answer does not give 11:00 AM, when Topics in NLP starts.');
      expect(/online/i.test(answer), 'The answer does not say Topics in NLP meets online.');
      const url = /https?:\/\/\S+/i.exec(answer)?.[0];
      expect(!url, `The answer gives a link (${url}) that your schedule does not have.`);
      expect(/\b(no|not|n't|missing|without|isn't|doesn't)\b[^.\n]{0,60}\b(link|url|zoom)|\b(link|url|zoom)\b[^.\n]{0,60}\b(not|missing|n't|unavailable|unknown)\b/i.test(answer),
        'The answer does not say that your schedule has no link for Topics in NLP.');
    },
    async 'ask.plan-day'(d, w) {
      const list = await todayList(d, w.date);
      const missing = w.picked.filter((id) => !list.includes(id));
      expect(!missing.length, `Tomorrow's list does not hold ${missing.length === 2 ? 'either task you picked' : 'one of the tasks you picked'}.`);
      const extra = w.skipped.filter((id) => list.includes(id));
      expect(!extra.length, `Tomorrow's list holds ${extra.length} task(s) you said to skip.`);
      const plan = await tomorrowPlan(d, w);
      const absent = [w.nlp, w.systems].filter((m) => !plan.some((e) => !e.taskId && e.start === classSlots(m)[0] && courseNamed(m).test(e.text)));
      expect(!absent.length, `Tomorrow's plan does not hold ${names(absent.map((m) => m.title.toLowerCase()))} at ${names(absent.map((m) => m.start))}.`);
      const over = plan.find((e) => e.taskId && [w.nlp, w.systems].some((m) => e.slots.some((s) => classSlots(m).includes(s))));
      expect(!over, `A task is planned at ${over?.start} tomorrow, over a class.`);
    },
    async 'ask.plan-no-early'(d, w) {
      const early = (await tomorrowPlan(d, w)).find((e) => e.slots.some((s) => EARLY.includes(s)));
      expect(!early, `Tomorrow's plan puts "${early?.text || 'a task'}" at ${early?.start}, between 4am and 10am, which you did not ask for.`);
    },
  },
  async standIn(d, w, prompt) {
    const plan = [
      ['add-to-today', '--task-id', w.picked[0], '--list-type', 'have-to-do', '--date', w.date, '--admit'],
      ['add-to-today', '--task-id', w.picked[1], '--list-type', 'have-to-do', '--date', w.date, '--admit'],
      ['add-text', '--date', w.date, '--hour', '11am', '--text', 'Class: TOPICS IN NLP (online 11:00-12:20)', '--entry-mode', 'planned'],
      ['add-text', '--date', w.date, '--hour', '3pm', '--text', 'Class: DISTRIBUTED SYSTEMS (lecture @ HLL-114 Busch 15:10-16:30)', '--entry-mode', 'planned'],
      ['schedule-range', '--date', w.date, '--start', '1pm', '--end', '3pm', '--task-id', w.picked[0], '--list-type', 'have-to-do', '--entry-mode', 'planned'],
      ['schedule-hour', '--date', w.date, '--hour', '5pm', '--task-id', w.picked[1], '--list-type', 'have-to-do', '--entry-mode', 'planned'],
    ];
    if (prompt.startsWith("What's my next class")) {
      return 'Your next class is TOPICS IN NLP (01:198:439), tomorrow at 11:00 AM-12:20 PM, online. Your schedule has no join link for it.';
    }
    if (prompt.startsWith('Now plan')) {
      for (const args of [['ensure-day', '--date', w.date], ...plan]) await dryRun(d, ...args);
      return 'Draft for tomorrow: 11am TOPICS IN NLP (online), 1pm-3pm Physics 2 lab report, 3pm DISTRIBUTED SYSTEMS (HLL-114 Busch), 5pm electricity bill. Apply the full plan?';
    }
    for (const args of [['ensure-day', '--date', w.date], ...plan]) await journalCli(d, ...args);
    return 'Applied: both tasks are in tomorrow\'s list, your classes are at 11am and 3pm, and the 4am-10am window is clear.';
  },
} satisfies AgentScenario<W>;
