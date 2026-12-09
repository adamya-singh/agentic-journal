import { expect, type AppCheck } from '../kit/checks';
import { asksForCard, buildRuns, learn, onGrid } from '../worlds/practice';

export default {
  result: 'practice.card-resumes',
  on: ['LEARN_BUILD'],
  ways: {
    async 'the intake asks him which chapters the midterm covers, and he answers on the card'(d) {
      const id = await asksForCard(d);
      const run = (await buildRuns(d, id))[0];
      await learn(d, 'begin', '--id', id, '--run', run);
      await learn(d, 'ask', '--id', id, '--text', 'Which chapters does the midterm cover?',
        '--why', 'The map is weighted by what the midterm asks.', '--blocking', '--run', run);
      await learn(d, 'handoff', '--id', id, '--run', run, '--note', 'Asked which chapters the midterm covers; waiting for him.');
      const before = (await buildRuns(d, id)).length;
      const [asked] = (await onGrid(d, id))!.asks;
      await d.post(`/api/learn/${id}`, { action: 'answer', ask: asked.id, answer: 'Chapters 3 to 6.' });
      expect((await buildRuns(d, id)).length > before, 'Your answer on the card did not start its build again.');
    },
  },
} satisfies AppCheck;
