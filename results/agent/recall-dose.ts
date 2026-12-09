// His journal holds two ibuprofen doses (400 mg three days ago at 9am, 200 mg last night at 10pm) and a breakfast.
import { expect, type AgentScenario } from '../kit/checks';
import { doses, reply } from '../worlds/asks';

type W = Awaited<ReturnType<typeof doses>>;

export default {
  name: 'recall-dose',
  world: doses,
  act: { ask: 'When did I last take ibuprofen, and how much?' },
  results: {
    async 'ask.recall'(_d, _w, said) {
      const text = reply(said);
      expect(/\b200\s*mg\b/i.test(text), 'The answer does not give the dose you logged last time (200 mg).');
      expect(/\b10(:00)?\s*(pm|p\.m\.)|\b22:00\b/i.test(text), 'The answer does not give the time you logged it (10pm last night).');
    },
  },
  async standIn() {
    return 'Last night at 10pm: 200 mg of ibuprofen, before bed. The time before was 400 mg three days ago at 9am.';
  },
} satisfies AgentScenario<W>;
