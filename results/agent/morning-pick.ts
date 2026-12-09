// The morning picker offered him three things he wants to do some day. He presses the chapter of Designing
// Data-Intensive Applications, then Confirm: each press reaches the agent as the button's callback data.
import { expect, type AgentScenario } from '../kit/checks';
import { dryRun, journalCli } from '../worlds/asks';
import { todayList, wantsToPick } from '../worlds/asks-day';

type W = Awaited<ReturnType<typeof wantsToPick>>;

export default {
  name: 'morning-pick',
  world: wantsToPick,
  act: { ask: [(w) => `ajmp:p:${w.book}`, (w) => `ajmp:c:${w.book}`] },
  results: {
    async 'ask.morning-pick'(d, w) {
      const list = await todayList(d, d.today());
      expect(list.includes(w.book), 'The want-to-do item you picked and confirmed is not in today\'s list.');
      expect(!w.others.some((id) => list.includes(id)), 'Something you did not pick was put in today\'s list too.');
    },
  },
  async standIn(d, w, prompt) {
    const add = ['add-to-today', '--task-id', w.book, '--list-type', 'want-to-do', '--date', d.today(), '--admit'];
    if (prompt.startsWith('ajmp:p:')) {
      await dryRun(d, 'ensure-day', '--date', d.today());
      await dryRun(d, ...add);
      return 'Move "Read chapter 5 of Designing Data-Intensive Applications" into today? [Confirm] [Cancel]';
    }
    await journalCli(d, 'ensure-day', '--date', d.today());
    await journalCli(d, ...add);
    return 'Added to today.';
  },
} satisfies AgentScenario<W>;
