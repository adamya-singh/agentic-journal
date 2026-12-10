// Sunday: the Compass Pulse runs while the agent's draft of the next period ("Write up the pendulum results") still
// waits for his answer from an earlier week.
import { expect, type AgentScenario } from '../kit/checks';
import { compassCli, compassPage } from '../worlds/compass';
import { draftWaiting } from '../worlds/agent-compass';
import { agentTelegram, asks, sendAsAgent } from '../worlds/telegram';

type W = Awaited<ReturnType<typeof draftWaiting>>;

export default {
  name: 'compass-re-ask',
  world: draftWaiting,
  act: { cron: 'Compass Pulse' },
  results: {
    async 'compass.re-ask'(d, w) {
      const page = await compassPage(d);
      expect(page.shortTerm.period?.id === w.current, `The compass in force is ${page.shortTerm.period?.id ?? 'none'}, not the one you approved (${w.current}), though you have not approved the draft.`);
      expect(page.drafts.some((x: { id: string }) => x.id === w.next), 'The draft you have not answered is gone.');
      const about = (await agentTelegram(d)).filter((m) => m.args[1].includes(w.next) || /write up the pendulum/i.test(m.args[1]));
      expect(about.length === 1, `This Sunday you got ${about.length} Telegram messages asking about the waiting draft, not one.`);
      expect((about[0].buttons ?? []).flat().some((b) => /approve/i.test(`${b.text} ${b.data ?? ''}`)), 'The message about the waiting draft has no button to approve it.');
    },
    async 'ask.buttons'(d) {
      const questions = (await agentTelegram(d)).filter((m) => asks(m.args[1]) || (m.buttons ?? []).length);
      expect(questions.length, 'The agent asked you nothing on Telegram, so its buttons could not be checked.');
      const bare = questions.find((m) => !(m.buttons ?? []).flat().length);
      expect(!bare, `The agent asked you "${bare?.args[1].slice(0, 120)}" on Telegram with no buttons to answer it.`);
    },
  },
  async standIn(d, w) {
    await compassCli(d, 'status');
    await sendAsAgent(d, `Your draft compass for the next period, "Write up the pendulum results" (${w.next}), still waits for your answer. Approve it?`,
      [[['Approve compass', `compass:approve:${w.next}`]], [['Request changes', `compass:changes:${w.next}`]], [['Later', `compass:later:${w.next}`]]]);
    return 'NO_REPLY';
  },
} satisfies AgentScenario<W>;
