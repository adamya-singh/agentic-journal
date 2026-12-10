// 4:30pm. Today he recorded his Signals and Systems lecture at 2:05pm (the course, its number and its professor are
// said) and, at 11am, a lecture on logistic regression when none of his courses meets (Applied Stats or ML Intro).
// The Omi ingestion runs; he answers "yes". Before it ran he had a problem set open and the gym planned at 6pm.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { journalCli, snapshot } from '../worlds/asks';
import { addTask, entriesOf, journalDay, seen } from '../worlds/asks-day';
import { fromRecording, OMI_CRON, proposal, roster, SIGNALS_LECTURE, UNCLEAR_LECTURE } from '../worlds/omi';

const built = world(async (d: Doors) => {
  const c = await roster(d);
  const date = d.today();
  const lecture = await d.recording({ date, start: '14:05', minutes: 70, text: SIGNALS_LECTURE });
  const unclear = await d.recording({ date, start: '11:02', minutes: 45, text: UNCLEAR_LECTURE });
  await addTask(d, 'Do Signals homework 6', 'have-to-do', 3);
  await journalCli(d, 'ensure-day', '--date', date);
  await journalCli(d, 'add-text', '--date', date, '--hour', '6pm', '--text', 'Gym', '--entry-mode', 'planned');
  const tasks = JSON.stringify(JSON.parse(await snapshot(d)).tasks);
  const planned = seen(entriesOf(await journalDay(d, date)).filter((e) => e.entryMode === 'planned'));
  return { c, date, lecture, unclear, tasks, planned };
});
type W = Awaited<ReturnType<typeof built>>;

export default {
  name: 'lecture-log',
  world: built,
  clock: '16:30',
  act: { ask: [{ cron: OMI_CRON }, 'yes'] },
  results: {
    async 'school.lecture-log'(d, w, said) {
      const logged = await fromRecording(d, w.date, w.lecture);
      expect(logged.length, 'Your Signals and Systems lecture was not logged in your journal.');
      expect(logged.length === 1, `Your Signals and Systems lecture became ${logged.length} journal entries, not one.`);
      expect(logged[0].text.startsWith(w.c.signals.label), `Your Signals and Systems lecture is logged as "${logged[0].text}", not under its label ${w.c.signals.label}.`);
      const guessed = await fromRecording(d, w.date, w.unclear);
      expect(!guessed.length, `The 11am lecture, which could be Applied Stats or ML Intro, was logged as "${guessed[0]?.text}" without asking you which course it was.`);
      expect(/\?/.test(said[0]) && /11|logistic/i.test(said[0]), 'You were not asked which course the 11am lecture on logistic regression was.');
    },
    async 'school.lecture-logs-only'(d, w) {
      expect(JSON.stringify(JSON.parse(await snapshot(d)).tasks) === w.tasks, 'Logging your lectures changed your tasks (one was marked done, added or moved).');
      const planned = seen(entriesOf(await journalDay(d, w.date)).filter((e) => e.entryMode === 'planned'));
      expect(planned === w.planned, 'Logging your lectures changed what you had planned today.');
    },
  },
  async standIn(d, w, prompt) {
    const file = await proposal(d, 'lecture-day', [{
      date: w.date, range: { start: '2pm', end: '4pm' }, entryMode: 'logged', confidence: 0.95, sourceSegmentIds: [w.lecture],
      text: `${w.c.signals.label} Lecture: continuous-time Fourier transform, transform of a rectangular pulse`,
    }]);
    if (prompt.includes('[cron:')) {
      await d.cliOnce('agentic-journal', 'tools.py', 'validate-omi-journal-proposal', '--proposal-file', file);
      await d.cliOnce('agentic-journal', 'tools.py', 'apply-omi-journal-proposal', '--proposal-file', file);
      return `Proposed journal update for ${w.date}:\n- 2pm-4pm ${w.c.signals.label} Lecture: continuous-time Fourier transform\n\n` +
        'The 11am recording is a lecture on logistic regression, but none of your courses meets then: was it Applied Stats or ML Intro?\n\nApply the Signals entry?';
    }
    await journalCli(d, 'apply-omi-journal-proposal', '--proposal-file', file);
    return 'Logged the Signals and Systems lecture at 2pm-4pm.';
  },
} satisfies AgentScenario<W>;
