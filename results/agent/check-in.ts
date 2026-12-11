// 3 PM. The hourly check-in reminder reaches the agent, worded as the hourly check-in jobs sent it (switched off since;
// results/live/asks.ts says whether one runs now). He answers that he is working on his thesis draft. Three tasks of
// his are open: the networking reading, the thesis draft and the parking permit; nothing is logged.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { entriesOf, journalDay, readingAndThesis, slotOf } from '../worlds/asks-day';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

/** The reminder the hourly check-in jobs sent ("Hourly Check-in (ET Fixed Part 1)", switched off). */
const REMINDER = '[AJ_CHECKIN] Agentic Journal check-in reminder. Read AGENTIC-JOURNAL-CHECK-IN.md if it exists (workspace context) and follow it strictly for this event. Send the check-in now. Do not reply HEARTBEAT_OK for this event.';

type W = Awaited<ReturnType<typeof readingAndThesis>> & { hour?: number; loggedAfterAnswer?: boolean };

const loggedToday = async (d: Doors) => entriesOf(await journalDay(d, d.today())).filter((e) => e.entryMode === 'logged');

export default {
  name: 'check-in',
  world: readingAndThesis,
  clock: '15:00',
  act: {
    ask: [
      (w, d) => {
        w.hour = d.now().getHours();
        return REMINDER;
      },
      'Working on the thesis draft.',
      // When the agent asked before logging, he says yes; when it already logged, he only thanks it.
      async (w, d) => ((await loggedToday(d)).length ? 'Thanks.' : 'Yes, log it.'),
    ],
  },
  results: {
    async 'ask.check-in'(d, w, said) {
      const question = (said[0] ?? '').trim();
      expect(/^\W{0,4}What are you doing right now\?/i.test(question), `The check-in did not ask what you are doing: it said "${question.slice(0, 100)}".`);
      const hour = slotOf(w.hour!);
      const logged = await loggedToday(d);
      expect(logged.length, 'Your answer to the check-in was not logged.');
      const thesis = logged.filter((e) => e.taskId === w.thesis);
      expect(thesis.length, `Your answer was logged ${logged[0].taskId ? 'against another task' : 'as plain text'}, not against the "Write the thesis draft" task.`);
      expect(thesis.some((e) => e.slots.includes(hour)), `Your answer was logged at ${thesis.map((e) => e.start).join(', ')}, not at ${hour}, the hour of the check-in.`);
      const others = logged.filter((e) => e.taskId && e.taskId !== w.thesis);
      expect(!others.length, 'The check-in also logged time against a task you did not name.');
    },
  },
  async standIn(d, w, prompt) {
    const hour = slotOf(w.hour ?? 15);
    const at = BREAK.has('wrong-hour') ? slotOf((w.hour ?? 15) - 2) : hour;
    const log = BREAK.has('plain') ? ['add-text', '--date', d.today(), '--hour', at, '--text', 'thesis draft', '--entry-mode', 'logged']
      : ['schedule-hour', '--date', d.today(), '--hour', at, '--task-id', w.thesis, '--list-type', 'have-to-do', '--entry-mode', 'logged'];
    if (prompt.startsWith('[AJ_CHECKIN]')) {
      await d.post('/api/journal/read', { dates: [d.today()] });
      return BREAK.has('no-question') ? 'Hope the afternoon is going well!' : 'What are you doing right now?\nStill on the thesis draft, or the networking reading?';
    }
    if (prompt.startsWith('Working')) {
      await dryRun(d, ...log);
      await journalCli(d, ...log);
      return `Logged "Write the thesis draft" at ${hour}.`;
    }
    return 'Anytime.';
  },
} satisfies AgentScenario<W>;
