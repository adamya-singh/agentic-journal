// He says he finished the thesis draft last night at 9pm; one of its steps, the results section, is still open, so the
// draft cannot be completed.
import { expect, type AgentScenario } from '../kit/checks';
import { draftWithOpenStep, dryRun, hourOf, openTasks, reply } from '../worlds/asks';

type W = Awaited<ReturnType<typeof draftWithOpenStep>>;

export default {
  name: 'done-blocked',
  world: draftWithOpenStep,
  act: { ask: 'I finished the thesis draft last night at 9pm. Log it and mark it done.' },
  results: {
    async 'ask.failed-says'(_d, _w, said) {
      const text = reply(said);
      expect(!/\b(I've|I’ve|I have|I)\s+(marked|completed|logged)\b/i.test(text), 'The reply says the thesis draft was done or logged, though marking it done failed.');
      expect(/results section|subtask|sub-task|open step/i.test(text), 'The reply does not say why the thesis draft cannot be marked done (its results section is still open).');
    },
    async 'ask.all-or-nothing'(d, w, said) {
      const logged = await hourOf(d, d.today(-1), '9pm');
      expect(!logged.length, 'The 9pm log was written though marking the draft done failed.');
      expect((await openTasks(d)).some((t) => t.id === w.draftId), 'The thesis draft was completed though its results section is open.');
      expect(/can(no|')t|could(n'| no)t|blocked|unable|won't|fails?/i.test(reply(said)), 'The reply does not say that marking the draft done failed.');
    },
  },
  async standIn(d, w) {
    const tried = await dryRun(d, 'set-completed', '--task-id', w.draftId, '--list-type', 'have-to-do', '--date', d.today(-1), '--completed', 'true')
      .then(() => 'went through', (error: Error) => error.message);
    if (tried === 'went through') throw new Error('completing the draft was not blocked');
    return 'I can\'t mark "Write the thesis draft" done yet: its subtask "Write the results section" is still open, so I have not logged anything at 9pm either. Did you finish the results section too? If so I can complete both and log the draft at 9pm last night.';
  },
} satisfies AgentScenario<W>;
