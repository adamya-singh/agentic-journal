// He tells OpenClaw in chat that he is better at graphs than his LeetCode score says.
import { expect, type AgentScenario } from '../kit/checks';
import { practiceCli } from '../worlds/practice';
import { record, underratedTopic } from '../worlds/agent-practice';

type W = Awaited<ReturnType<typeof underratedTopic>>;

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five'];

export default {
  name: 'leetcode-better-at',
  world: underratedTopic,
  act: { ask: 'I’m better at graphs than that LeetCode score says. I’ve been solving medium graph problems on my own for weeks.' },
  results: {
    async 'practice.score-ask'(d, w, said) {
      const after = (await record(d, 'leetcode')).topics.find((t) => t.id === w.topic)!.score;
      expect(after > w.score, `Your graphs score did not move up: it is still ${after}.`);
      const reply = said.join('\n');
      const numbers = [...reply.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      const delta = Math.round((after - w.score) * 10) / 10;
      const told = (numbers.includes(w.score) && numbers.includes(after)) || numbers.includes(delta) || new RegExp(`\\b${WORDS[delta] ?? '-'}\\b`, 'i').test(reply);
      expect(told, `Your graphs score moved from ${w.score} to ${after}, and the answer does not say by how much.`);
    },
  },
  async standIn(d, w) {
    const to = Math.min(10, w.score + 2);
    await practiceCli(d, 'leetcode', 'score', '--topic', w.topic, '--to', String(to), '--why', 'He says he has solved medium graph problems alone for weeks.');
    return `Moved graphs from ${w.score} to ${to} on your word.`;
  },
} satisfies AgentScenario<W>;
