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
    async 'he asks for an edit mid-period, and it is the compass at once'(d) {
      await committedCompass(d);
      const before = (await compassPage(d)).shortTerm.text;
      await agentEdits(d);
      const after = (await compassPage(d)).shortTerm.text;
      expect(after !== before && after.includes('cart-pole'), 'The edit you asked for is not in the compass.');
    },
    async 'the agent closes the period before its end, before he said yes, then after'(d) {
      const current = await committedCompass(d);
      const closed = await compassCli(d, 'close').then(() => true, () => false);
      const page = (await compassPage(d)).shortTerm;
      expect(!closed && page.period?.id === current.id && page.status !== 'closed' && !page.closed,
        'The period closed before its end though you never said yes.');
      await compassCli(d, 'close', '--approved');
      expect((await compassPage(d)).shortTerm.status === 'closed', 'The period did not close after you said yes to closing it early.');
    },
  },
} satisfies AppCheck;
