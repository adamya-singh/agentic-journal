import { expect, type AppCheck } from '../kit/checks';
import { examCard, examItem, isReady, MODELS, newItem, owed, writes } from '../worlds/practice-exam';
import { learn, onGrid } from '../worlds/practice';

const [, q2, q3] = MODELS;
/** Every item a finished card has: each practice-final question carried, its variations, and one new item on the light topic. */
const everything = () => [...MODELS.flatMap((m) => Array.from({ length: owed(m) + 1 }, (_, n) => examItem(m, n))), newItem(q3, 7)];

export default {
  result: 'practice.card-variations',
  ways: {
    async 'the build carries every practice-final question but writes no variations of one'(d) {
      const { id } = await examCard(d);
      // Its topic has enough items without them: only the variations are missing.
      await writes(d, id, [...everything().filter((item) => item.varies !== q2.q), newItem(q2, 7), newItem(q2, 8)]);
      await learn(d, 'ready', '--id', id).catch(() => null);
      expect(!(await isReady(d, id)), `Your card became ready though practice-final question 2 has no new variations.`);
      await writes(d, id, everything().filter((item) => item.varies === q2.q));
      await learn(d, 'ready', '--id', id);
      expect(await isReady(d, id), 'A card with new variations of every practice-final question could not become ready.');
    },
    async 'a variation of the 5-point multiple choice asks in lettered parts'(d) {
      const { id } = await examCard(d);
      const workbook = examItem(q3, 1, {
        question: [
          ...examItem(q3, 1).question,
          { kind: 'text', text: '(a) Identify the correct option.\n(b) Prove it from the rocket equation.\n(c) Say why each other option is wrong.' },
        ],
      });
      await writes(d, id, everything().filter((item) => item.slug !== workbook.slug)).catch(() => null);
      await writes(d, id, [workbook]).catch(() => null);
      await learn(d, 'ready', '--id', id).catch(() => null);
      expect(!(await isReady(d, id)), 'Your card became ready with a variation of a 5-point multiple choice asked as a three-part workbook problem, not in the test\'s form.');
      expect((await onGrid(d, id))?.items === everything().length - 1, 'A variation asked in lettered parts, not in the form of the 5-point multiple choice it varies, was put on your card.');
    },
  },
} satisfies AppCheck;
