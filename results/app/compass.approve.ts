import { expect, type AppCheck } from '../kit/checks';
import { agentEdits, committedCompass, compassCli, compassPage, currentCompass, draftsNext } from '../worlds/compass';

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
    async 'the agent edits the compass mid-period, and he says no'(d) {
      await committedCompass(d);
      const before = (await compassPage(d)).shortTerm.text;
      await agentEdits(d);
      await compassCli(d, 'revert');
      expect((await compassPage(d)).shortTerm.text === before, 'An edit to the compass you said no to stayed in the compass.');
    },
    async 'the agent edits the compass mid-period, and he has not answered yet'(d) {
      await committedCompass(d);
      const before = (await compassPage(d)).shortTerm.text;
      await agentEdits(d);
      expect((await compassPage(d)).shortTerm.text === before, 'An edit to the compass you have not approved is already the compass.');
    },
  },
} satisfies AppCheck;
