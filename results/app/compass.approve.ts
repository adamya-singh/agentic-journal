import { expect, type AppCheck } from '../kit/checks';
import { compassCli, compassPage, currentCompass, draftsNext } from '../worlds/compass';

export default {
  result: 'compass.approve',
  ways: {
    async 'the agent opens its draft before he approved it, then after'(d) {
      const current = await currentCompass(d);
      const next = await draftsNext(d);
      const opened = await compassCli(d, 'open', '--draft', next.id).then(() => true, () => false);
      expect(!opened && (await compassPage(d)).shortTerm.period?.id === current.id, 'A draft you never approved became the compass.');
      await compassCli(d, 'approve', '--draft', next.id);
      await compassCli(d, 'open', '--draft', next.id);
      expect((await compassPage(d)).shortTerm.period?.id === next.id, 'The draft you approved did not become the compass.');
    },
  },
} satisfies AppCheck;
