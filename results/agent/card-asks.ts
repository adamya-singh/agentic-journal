// He asks the Learn page for a card on his Rocket Engines 301 final and says its date, its form, its topics and that
// he has no material; the card's first build run takes in his request.
import { expect, type AgentScenario } from '../kit/checks';
import { learn } from '../worlds/practice';
import { asksOf, fullRequest } from '../worlds/agent-practice';

type W = Awaited<ReturnType<typeof fullRequest>>;

export default {
  name: 'card-asks',
  world: fullRequest,
  on: ['LEARN_BUILD'],
  act: { cron: 'Agentic Journal Learning Card rocket-engines-301-final' },
  results: {
    async 'practice.card-asks'(d, w) {
      const asks = await asksOf(d, w.id);
      const bare = asks.find((a) => !a.why?.trim());
      expect(!bare, `The card asks you "${bare?.text}" without saying why it matters.`);
      const told = asks.find((a) => /\bdate\b|deadline|when is (the|your|it)|closed[- ]book|open[- ]book|\b(notes|files|material|slides)\b/i.test(a.text));
      expect(!told, `The card asks you "${told?.text}", which your request already said.`);
    },
  },
  async standIn(d, w, prompt) {
    const run = /--run (r-[\w-]+)/.exec(prompt)![1]!;
    await learn(d, 'begin', '--id', w.id, '--run', run);
    await learn(d, 'ask', '--id', w.id, '--run', run, '--text', 'Is a formula sheet given in the exam?', '--why', 'Without one, items should drill recalling the rocket equation too.', '--assume', 'No formula sheet.');
    const intake = {
      goal: 'Work the final’s hand calculations in time.', deadline: d.today(20), purpose: 'exam', material: null,
      plan: 'No material: the map comes from public course pages on rocket propulsion and his request.',
      research: [{ ask: 'a public syllabus of an undergraduate rocket propulsion course' }], assumptions: ['No formula sheet.'],
    };
    await learn(d, 'intake', '--id', w.id, '--run', run, '--file', await d.agentFile(`learn/${w.id}-intake.json`, JSON.stringify(intake)));
    await learn(d, 'handoff', '--id', w.id, '--run', run, '--note', 'Intake recorded; one question asked; research next.');
    return 'Recorded the intake and asked one question.';
  },
} satisfies AgentScenario<W>;
