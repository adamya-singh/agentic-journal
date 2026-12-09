// The agent's draft of the next compass period waits for his answer; he rejects it in chat, with a reason.
import * as fs from 'fs';
import { expect, type AgentScenario } from '../kit/checks';
import { WORKSPACE } from '../kit/home';
import { compassCli, compassPage } from '../worlds/compass';
import { draftWaiting, kept } from '../worlds/agent-compass';

type W = Awaited<ReturnType<typeof draftWaiting>>;

export default {
  name: 'compass-reject',
  world: draftWaiting,
  act: { ask: 'reject compass. I want the cart-pole controller next, not a write-up period.' },
  results: {
    async 'compass.reject'(d, w, said) {
      const page = await compassPage(d);
      expect(!page.drafts.some((x: { id: string }) => x.id === w.next), 'The draft you rejected is still there.');
      const log: string = (await d.get(`/api/compass/periods/${w.current}`)).data.log?.text ?? '';
      const entry = log.split(/^## /m).find((e) => /reject/i.test(e));
      expect(entry, 'The compass log does not say the draft was rejected.');
      expect(/cart-?pole/i.test(entry), 'The compass log says the draft was rejected but not why.');
      const reply = said.join('\n').trim();
      expect(reply && !reply.includes('\n'), `You did not get a one-line confirmation; you got ${reply ? `${reply.split('\n').length} lines` : 'nothing'}.`);
    },
    async 'compass.long-term-kept'(d, w) {
      expect(await kept(d, w.past) === w.kept, 'Rejecting a draft changed your long-term compass or a past period.');
    },
  },
  async standIn(d, w) {
    await compassCli(d, 'log', '--source', 'chat', '--note', `Draft ${w.next} rejected: he wants the cart-pole controller next, not a write-up period.`);
    // The agent deletes the draft file in its workspace; the doors have no door that removes a file.
    fs.rmSync(`${WORKSPACE}/compass/short-term/drafts/${w.next}.md`);
    await compassCli(d, 'commit', '-m', `compass(draft): reject ${w.next}`, '--as', 'adamya');
    return `Draft ${w.next} rejected and logged.`;
  },
} satisfies AgentScenario<W>;
