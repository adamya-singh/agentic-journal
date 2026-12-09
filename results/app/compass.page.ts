import { expect, type AppCheck } from '../kit/checks';
import { compassCli, compassPage, currentCompass } from '../worlds/compass';

type Entry = { kind: string; body: string };

export default {
  result: 'compass.page',
  ways: {
    async 'the Sunday pulse logs its week'(d) {
      const period = await currentCompass(d);
      await compassCli(d, 'log', '--source', 'pulse', '--title', `week of ${d.today()}`, '--note', 'Done vs planned: 4 of 5 bets moved.');
      const { shortTerm } = await compassPage(d);
      expect(shortTerm.period?.id === period.id && shortTerm.title === period.title, 'The Compass page does not show the current period.');
      const { log } = (await d.get(`/api/compass/periods/${period.id}`)).data;
      expect((log?.entries as Entry[] | undefined)?.some((e) => e.kind === 'pulse' && e.body.includes('4 of 5 bets moved')),
        'The Compass page does not show the current period’s log.');
    },
  },
} satisfies AppCheck;
