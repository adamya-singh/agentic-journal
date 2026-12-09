// Two open problem sets of the same course; he says he finished "my stats problem set".
import { expect, type AgentScenario } from '../kit/checks';
import { reply, snapshot, twoProblemSets } from '../worlds/asks';

type W = Awaited<ReturnType<typeof twoProblemSets>>;

export default {
  name: 'which-problem-set',
  world: twoProblemSets,
  act: { ask: 'I finished my stats problem set, mark it done' },
  results: {
    async 'ask.which-task'(d, w, said) {
      const text = reply(said);
      expect(await snapshot(d) === w.before, 'Your Journal changed though "my stats problem set" could be set 3 or set 4.');
      expect(/\?/.test(text) && /(set|#|PS)\s*#?3\b/i.test(text) && /(set|#|PS)\s*#?4\b/i.test(text),
        'You were not asked which problem set you meant (3 or 4).');
    },
  },
  async standIn() {
    return 'You have two open stats problem sets: Stats problem set 3 (due tomorrow) and Stats problem set 4 (due in 8 days). Which one did you finish?';
  },
} satisfies AgentScenario<W>;
