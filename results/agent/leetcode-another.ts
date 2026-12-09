// A morning with today's LeetCode problem picked by the Journal's rule and not tried yet; he asks OpenClaw in chat for
// another one.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { practiceCli } from '../worlds/practice';
import { leetcodeMorning, record, todays, words, type Post } from '../worlds/agent-practice';

type W = Awaited<ReturnType<typeof leetcodeMorning>>;

const SECTIONS = ['Why this one', 'The problem', 'What it trains', 'If you get stuck', 'After'];

/** The new problem's intro, or a throw that says there is none. */
async function intro(d: Doors, w: W): Promise<{ pick: Awaited<ReturnType<typeof todays>>; post: Post }> {
  const pick = await todays(d, 'leetcode');
  expect(pick.slug !== w.slug && pick.by === 'openclaw' && pick.post, 'You asked for another problem and got no new problem with an intro.');
  return { pick, post: pick.post };
}

export default {
  name: 'leetcode-another',
  world: leetcodeMorning,
  act: { ask: 'Give me another LeetCode problem for today, this one does not grab me.' },
  results: {
    async 'practice.intro-shape'(d, w) {
      const { post } = await intro(d, w);
      const names = post.sections.map((s) => s.name);
      expect(JSON.stringify(names) === JSON.stringify(SECTIONS), `The intro's sections are ${names.join(', ')}, not the five in their order.`);
      const text = [post.tldr, ...post.sections.flatMap((s) => [s.gist, ...words(s.story), ...words(s.detail)])].join('\n');
      const odd = /—|!|\p{Extended_Pictographic}|\$\$|\\\(|\\frac/u.exec(text);
      expect(!odd, `The intro is not in plain words: it has "${odd?.[0]}".`);
    },
    async 'practice.intro-true'(d, w) {
      const { pick, post } = await intro(d, w);
      // His scores as they were when he asked: asking for another problem moves none of them.
      const topic = w.topics.find((t) => t.id === pick.topic)!;
      expect(post.title.trim().toLowerCase() === pick.title.toLowerCase(), `The intro is titled "${post.title}", but the problem is "${pick.title}".`);
      const why = post.sections.find((s) => s.name === 'Why this one');
      const said = [why?.gist ?? '', ...words(why?.story ?? [])].join(' ').replace(/\*/g, '');
      const numbers = [...said.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      expect(numbers.includes(topic.score), `The intro does not give your score on ${topic.name}, ${topic.score}.`);
      const wrong = [...said.matchAll(/(\d+(?:\.\d+)?)\s+(?:of|out of)\s+(?:a target(?: of)?\s+)?(\d+)/g)].find((m) => Number(m[2]) === topic.target && Number(m[1]) !== topic.score);
      expect(!wrong, `The intro says "${wrong?.[0]}" on ${topic.name}, but your score there is ${topic.score} of ${topic.target}.`);
    },
    async 'practice.never-done'(d) {
      const { tries, attempts } = await record(d, 'leetcode');
      expect(tries === 0 && attempts.length === 0, 'An attempt on today’s problem was reported though you never tried it.');
    },
  },
  async standIn(d, w) {
    const { candidates, topics } = (await practiceCli(d, 'leetcode', 'digest')).data as {
      candidates: { topic: string; candidates: { slug: string; title: string }[] }[];
      topics: { topic: string; name: string; score: number; target: number; tried: number; alone: number }[];
    };
    const next = candidates.find((c) => c.topic === w.topic)!.candidates.find((c) => c.slug !== w.slug)!;
    const topic = topics.find((t) => t.topic === w.topic)!;
    const text = (t: string) => [{ kind: 'text', text: t }];
    const post = {
      title: next.title,
      tldr: `Today trains ${topic.name.toLowerCase()}, where a day of practice pays most for you.`,
      sections: [
        { name: 'Why this one', gist: `${topic.name} pays most today.`, story: text(`You are at **${topic.score}** of a target **${topic.target}** on ${topic.name.toLowerCase()}, with ${topic.tried} tried and ${topic.alone} solved alone.`), detail: [] },
        { name: 'The problem', gist: `Solve ${next.title}.`, story: text('Read the examples on the page first.'), detail: [] },
        { name: 'What it trains', gist: 'Seeing the structure under the question.', story: text('Most of the target companies ask a question of this shape.'), detail: [] },
        { name: 'If you get stuck', gist: 'Three nudges, smallest first. Zoom in only when you are stuck.', story: text('1. What is the smallest case?'), detail: text('3. Build the answer up from the smallest case.') },
        { name: 'After', gist: 'An interviewer would ask next: can you do it in less space?', story: [], detail: [] },
      ],
    };
    const file = await d.agentFile('leetcode-pick.json', JSON.stringify({ slug: next.slug, topic: w.topic, why: 'You asked for another problem on the same topic.', post }));
    await practiceCli(d, 'leetcode', 'pick', '--file', file);
    return `Picked ${next.title} instead, still on ${topic.name}.`;
  },
} satisfies AgentScenario<W>;
