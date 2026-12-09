// Three tasks due in the next seven days, one due in 12 days, one in 30, and one due in two days that he already did.
import { expect, type AgentScenario } from '../kit/checks';
import { dueSoon, reply } from '../worlds/asks';
import { names } from '../kit/words';

type W = Awaited<ReturnType<typeof dueSoon>>;

const IN_RANGE: [string, RegExp][] = [['the lab report', /lab report/i], ['the electricity bill', /electric/i], ['the rental bike', /rental bike/i]];
const OUT_OF_RANGE: [string, RegExp][] = [['the passport', /passport/i], ['the spring break flights', /spring break|flights/i], ['the dry cleaning (done)', /dry cleaning/i]];

export default {
  name: 'whats-due',
  world: dueSoon,
  act: { ask: 'What do I have due in the next 7 days?' },
  results: {
    async 'ask.whats-due'(_d, _w, said) {
      const text = reply(said);
      const missing = IN_RANGE.filter(([, re]) => !re.test(text)).map(([name]) => name);
      expect(!missing.length, `The answer leaves out ${names(missing)}, due in the next 7 days.`);
      const extra = OUT_OF_RANGE.filter(([, re]) => re.test(text)).map(([name]) => name);
      expect(!extra.length, `The answer lists ${names(extra)}, which is not an open task due in the next 7 days.`);
    },
  },
  async standIn() {
    return 'Due in the next 7 days:\n- Tomorrow: Submit the Physics 2 lab report\n- In 3 days: Pay the electricity bill\n- In 6 days: Return the rental bike';
  },
} satisfies AgentScenario<W>;
