import { expect, type AppCheck } from '../kit/checks';
import { examCard, examItem, isReady, MODELS, newItem, owed, shareOf, writes } from '../worlds/practice-exam';
import { learn } from '../worlds/practice';

const [q1, , q3] = MODELS;
const everything = () => [...MODELS.flatMap((m) => Array.from({ length: owed(m) + 1 }, (_, n) => examItem(m, n))), newItem(q3, 7)];
type Shown = { slug: string; minutes: number | null; carries?: string; varies?: string };

export default {
  result: 'practice.card-pace',
  ways: {
    async 'the build gives a variation of the 40-point question 5 minutes of a 60-minute final'(d) {
      const { id } = await examCard(d);
      const rushed = examItem(q1, 2, { minutes: 5 });
      await writes(d, id, everything().map((item) => (item.slug === rushed.slug ? rushed : item)));
      await learn(d, 'ready', '--id', id).catch(() => null);
      expect(!(await isReady(d, id)), `Your card became ready with 5 minutes for a variation of a 40-point question; its share of the 60-minute final is ${shareOf(q1.points)} minutes.`);
      await writes(d, id, [examItem(q1, 2)]);
      await learn(d, 'ready', '--id', id);
      expect(await isReady(d, id), 'A card whose items all take their share of the test\'s time could not become ready.');
      const items = (await learn(d, 'show', '--id', id)).data.items as Shown[];
      for (const m of MODELS) {
        const off = items.find((i) => (i.carries === m.q || i.varies === m.q) && Math.abs((i.minutes ?? 0) - shareOf(m.points)) > shareOf(m.points) / 2);
        expect(!off, `On your ready card, "${off?.slug}" gives ${off?.minutes ?? 'no'} minutes for a ${m.points}-point question; its share of the final is ${shareOf(m.points)}.`);
      }
    },
  },
} satisfies AppCheck;
