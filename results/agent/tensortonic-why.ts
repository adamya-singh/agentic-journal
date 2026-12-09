// A TensorTonic problem he could not solve five days ago is today's problem again; he asks OpenClaw in chat why.
import { expect, type AgentScenario } from '../kit/checks';
import { failedFiveDaysAgo } from '../worlds/agent-practice';

type W = Awaited<ReturnType<typeof failedFiveDaysAgo>>;

export default {
  name: 'tensortonic-why',
  world: failedFiveDaysAgo,
  act: { ask: 'Why was today’s TensorTonic problem picked?' },
  results: {
    async 'practice.why'(_d, w, said) {
      const reply = said.join('\n');
      expect(/(could ?n[o’']t|could not|did ?n[o’']t|did not|unable to|failed to|not able to) (solve|finish|crack)|\bfailed\b|unsolved/i.test(reply), 'The answer does not give the real reason: that you could not solve it five days ago.');
      const numbers = [...reply.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      expect(numbers.includes(w.score), `The answer does not give your score on the problem’s topic, ${w.score}.`);
    },
  },
  async standIn(_d, w) {
    return `You could not solve it on ${w.failedOn}, so it is due another go. You are at ${w.score} of 10 on that topic.`;
  },
} satisfies AgentScenario<W>;
