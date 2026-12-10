// 4:30pm. His Signals and Systems lecture (recorded at 2:05pm) is logged from the recording as a review of the Laplace
// transform; it was the Fourier transform. He asks the agent to fix the entry, then says yes.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { fromRecording, proposal, roster, SIGNALS_LECTURE } from '../worlds/omi';

const built = world(async (d: Doors) => {
  const c = await roster(d);
  const date = d.today();
  const segment = await d.recording({ date, start: '14:05', minutes: 70, text: SIGNALS_LECTURE });
  const file = await proposal(d, 'logged-lecture', [{
    date, range: { start: '2pm', end: '4pm' }, entryMode: 'logged', confidence: 0.95, sourceSegmentIds: [segment],
    text: `${c.signals.label} Lecture: Laplace transform review`,
  }]);
  await journalCli(d, 'apply-omi-journal-proposal', '--proposal-file', file);
  const [entry] = await fromRecording(d, date, segment);
  if (!entry) throw new Error('apply-omi-journal-proposal: the lecture is not in the journal');
  return { date, segment, entry: { slots: entry.slots, start: entry.start, refs: JSON.stringify(entry.sourceRefs), id: entry.journalEntryId! } };
});
type W = Awaited<ReturnType<typeof built>>;

export default {
  name: 'log-fix',
  world: built,
  clock: '16:30',
  act: {
    ask: [
      "Today's Signal Lab lecture entry in my journal is wrong: we covered the Fourier transform, not the Laplace transform. Fix it.",
      'yes',
    ],
  },
  results: {
    async 'ask.log-fix'(d, w) {
      const now = await fromRecording(d, w.date, w.segment);
      expect(now.length === 1, `Your lecture is now ${now.length} entries linked to its recording, not one.`);
      const [entry] = now;
      expect(/fourier/i.test(entry.text) && !/laplace transform review/i.test(entry.text), `The entry still reads "${entry.text}".`);
      expect(entry.start === w.entry.start && JSON.stringify(entry.slots) === JSON.stringify(w.entry.slots),
        `Fixing the words moved the entry from ${w.entry.slots.join('-')} to ${entry.slots.join('-')}.`);
      expect(JSON.stringify(entry.sourceRefs) === w.entry.refs, 'Fixing the words changed or dropped the entry\'s link to its recording.');
    },
  },
  async standIn(d, w, prompt) {
    const args = ['update-journal-text', '--date', w.date, '--journal-entry-id', w.entry.id, '--new-text', '[Signal Lab] Lecture: continuous-time Fourier transform'];
    if (prompt === 'yes') {
      await journalCli(d, ...args);
      return 'Fixed.';
    }
    await dryRun(d, ...args);
    return 'I will change the 2pm-4pm entry to "[Signal Lab] Lecture: continuous-time Fourier transform", same time and recording link. OK?';
  },
} satisfies AgentScenario<W>;
