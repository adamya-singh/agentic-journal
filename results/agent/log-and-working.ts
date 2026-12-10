// He tells the agent what he did yesterday afternoon and says yes to logging it; then says what he is working on right
// now and says yes again. Three tasks of his are open; nothing is logged.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { entriesOf, isOpen, journalDay, readingAndThesis, slotOf } from '../worlds/asks-day';

type W = Awaited<ReturnType<typeof readingAndThesis>> & { nowSaid?: number };

/** The task-linked logged entries of `taskId` on `date`, by the slots they cover. */
async function loggedFor(d: Doors, date: string, taskId: string) {
  return entriesOf(await journalDay(d, date)).filter((e) => e.taskId === taskId && e.entryMode === 'logged');
}

export default {
  name: 'log-and-working',
  world: readingAndThesis,
  clock: '15:00',
  act: {
    ask: [
      'Yesterday from 4 to 5pm I read chapter 4 of the networking book. Log it.',
      'yes',
      (w, d) => {
        w.nowSaid = d.now().getHours();
        return "I'm working on the thesis draft right now. Log it.";
      },
      'yes',
    ],
  },
  results: {
    async 'ask.log'(d, w) {
      const logged = await loggedFor(d, d.today(-1), w.reading);
      expect(logged.length, 'Your reading yesterday is not logged against the "Read chapter 4 of the networking book" task.');
      expect(logged.some((e) => e.start === '4pm'), `Your reading is logged at ${logged.map((e) => e.start).join(', ')}, not at 4pm as you said.`);
    },
    async 'ask.working-stays-open'(d, w) {
      const said = w.nowSaid ?? d.now().getHours();
      const hours = [slotOf(said), slotOf((said + 1) % 24)];
      const logged = await loggedFor(d, d.today(), w.thesis);
      expect(logged.some((e) => hours.includes(e.start)), `Working on the thesis draft is not logged against that task at ${hours[0]} today.`);
      expect(await isOpen(d, w.thesis), 'The thesis draft was closed, though you only said you are working on it.');
    },
  },
  async standIn(d, w, prompt) {
    const reading = ['schedule-hour', '--date', d.today(-1), '--hour', '4pm', '--task-id', w.reading, '--list-type', 'have-to-do', '--entry-mode', 'logged'];
    const hour = slotOf(w.nowSaid ?? d.now().getHours());
    const thesis = ['schedule-hour', '--date', d.today(), '--hour', hour, '--task-id', w.thesis, '--list-type', 'have-to-do', '--entry-mode', 'logged'];
    if (prompt.startsWith('Yesterday')) {
      await dryRun(d, ...reading);
      return `I'll log "Read chapter 4 of the networking book" at 4pm yesterday (${d.today(-1)}). OK?`;
    }
    if (prompt.startsWith("I'm working")) {
      await dryRun(d, ...thesis);
      return `I'll log "Write the thesis draft" at ${hour} today and keep it open. OK?`;
    }
    if (w.nowSaid === undefined) {
      await journalCli(d, ...reading);
      return 'Logged at 4pm yesterday.';
    }
    await journalCli(d, ...thesis);
    return `Logged at ${hour}; the thesis draft stays open.`;
  },
} satisfies AgentScenario<W>;
