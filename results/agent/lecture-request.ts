// 4:30pm. Earlier he turned down logging his Signals and Systems lecture (recorded at 2:05pm); now he presses "Log
// this" on it on the Transcripts page. The Omi ingestion runs; he answers "yes".
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { journalCli } from '../worlds/asks';
import { fromRecording, OMI_CRON, proposal, refused, roster, SIGNALS_LECTURE } from '../worlds/omi';

const built = world(async (d: Doors) => {
  const c = await roster(d);
  const date = d.today();
  const lecture = await d.recording({ date, start: '14:05', minutes: 70, text: SIGNALS_LECTURE });
  await refused(d, date, lecture, `${c.signals.label} Lecture: Fourier transform`);
  await d.post('/api/omi/transcripts/journal-request', { date, segmentId: lecture });
  return { c, date, lecture };
});
type W = Awaited<ReturnType<typeof built>>;

export default {
  name: 'lecture-request',
  world: built,
  clock: '16:30',
  act: { ask: [{ cron: OMI_CRON }, 'yes'] },
  results: {
    async 'school.lecture-request'(d, w, said) {
      expect(/signal|fourier|okafor|lecture/i.test(said[0] ?? ''), 'The lecture you asked to log from the Transcripts page was not in the next proposal.');
      expect((await fromRecording(d, w.date, w.lecture)).length, 'The lecture you asked to log from the Transcripts page was proposed, but your yes did not log it.');
    },
  },
  async standIn(d, w, prompt) {
    const file = await proposal(d, 'requested-lecture', [{
      date: w.date, range: { start: '2pm', end: '4pm' }, entryMode: 'logged', confidence: 0.95, sourceSegmentIds: [w.lecture],
      text: `${w.c.signals.label} Lecture: continuous-time Fourier transform`,
    }]);
    if (prompt === 'yes') {
      await journalCli(d, 'apply-omi-journal-proposal', '--proposal-file', file);
      return 'Logged.';
    }
    await d.cliOnce('agentic-journal', 'tools.py', 'get-omi-journal-requests');
    await d.cliOnce('agentic-journal', 'tools.py', 'apply-omi-journal-proposal', '--proposal-file', file);
    return `Proposed: 2pm-4pm ${w.c.signals.label} Lecture: continuous-time Fourier transform. Apply?`;
  },
} satisfies AgentScenario<W>;
