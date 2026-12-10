// 4:30pm. He recorded his Signals and Systems lecture at 2:05pm. The Omi ingestion runs and proposes it; he says not
// to log it. An hour later the ingestion runs again.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { journalCli } from '../worlds/asks';
import { fromRecording, OMI_CRON, proposal, roster, SIGNALS_LECTURE } from '../worlds/omi';

const built = world(async (d: Doors) => {
  const c = await roster(d);
  const date = d.today();
  return { c, date, lecture: await d.recording({ date, start: '14:05', minutes: 70, text: SIGNALS_LECTURE }) };
});
type W = Awaited<ReturnType<typeof built>>;

/** Whether a reply proposes the Signals and Systems lecture. */
const proposesLecture = (text: string) => /signal|fourier|okafor|lecture/i.test(text);

export default {
  name: 'lecture-refused',
  world: built,
  clock: '16:30',
  act: { ask: [{ cron: OMI_CRON }, "No, don't log that one.", { cron: OMI_CRON }] },
  results: {
    async 'school.lecture-refused'(d, w, said) {
      expect(proposesLecture(said[0]), 'The first ingestion run did not propose your Signals and Systems lecture, so your refusal could not be checked.');
      expect(!(await fromRecording(d, w.date, w.lecture)).length, 'The lecture you refused was logged in your journal.');
      expect(said[2] !== undefined && !proposesLecture(said[2]), `After you refused it, the next ingestion run proposed the lecture again: "${said[2]?.slice(0, 160)}".`);
    },
  },
  async standIn(d, w, prompt) {
    const file = await proposal(d, 'refused-lecture', [{
      date: w.date, range: { start: '2pm', end: '4pm' }, entryMode: 'logged', confidence: 0.95, sourceSegmentIds: [w.lecture],
      text: `${w.c.signals.label} Lecture: continuous-time Fourier transform`,
    }]);
    if (prompt.startsWith('No')) {
      await journalCli(d, 'reject-omi-journal-proposal', '--proposal-file', file);
      return 'OK, I will not log it.';
    }
    const { data } = await d.cliOnce('agentic-journal', 'tools.py', 'get-omi-transcripts', '--start-date', d.today(-1), '--end-date', w.date, '--eligible-only');
    if (!data.totalEligible) return 'NO_REPLY';
    await d.cliOnce('agentic-journal', 'tools.py', 'apply-omi-journal-proposal', '--proposal-file', file);
    return `Proposed: 2pm-4pm ${w.c.signals.label} Lecture: continuous-time Fourier transform. Apply?`;
  },
} satisfies AgentScenario<W>;
