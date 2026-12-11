// He asked for a Rocket Engines 301 card with no files. Its research run saved two public pages (a syllabus and a page
// of worked problems) and its read run read them; the next run writes the map.
import { expect, type AgentScenario } from '../kit/checks';
import { learn } from '../worlds/practice';
import { CARD_CRON, mapOf, noFilesCard } from '../worlds/agent-cards';
import { weightsProblem } from './card-map';

type W = Awaited<ReturnType<typeof noFilesCard>>;

// Ways to play it wrongly (empty: play it right). 'sure': weights written as if a page stated them.
const BREAK = new Set<string>([]);

export default {
  name: 'card-map-no-files',
  world: noFilesCard,
  on: ['LEARN_BUILD'],
  act: { cron: CARD_CRON },
  results: {
    async 'practice.card-from-prompt'(d, w) {
      const map = await mapOf(d, w.id);
      expect(map.topics.length >= 3, `Your card with no files got a map of ${map.topics.length} topics from the public pages.`);
      const names = map.topics.map((t) => t.name).join(' ');
      expect(/thrust/i.test(names) && /impulse|isp/i.test(names) && /rocket equation|delta-?v|mass ratio|staging/i.test(names),
        `Your card's map does not cover what the public pages it was built from list (thrust, specific impulse, the rocket equation): ${names}.`);
      expect(/estimat/i.test(map.basis), `Your card with no files does not say its weights are estimates: "${map.basis.slice(0, 200)}".`);
    },
    async 'practice.card-weights'(d, w) {
      const problem = await weightsProblem(d, w.id, [], null);
      expect(!problem, problem);
    },
  },
  async standIn(d, w, prompt) {
    const run = /--run (r-[\w-]+)/.exec(prompt)![1]!;
    await learn(d, 'begin', '--id', w.id, '--run', run);
    const sure = BREAK.has('sure');
    const map = {
      name: 'Rocket Engines 301 final', goal: 'Work the final’s hand calculations in time.', deadline: d.today(20),
      basis: sure ? 'Weights from the AE 301 syllabus: thrust 34, specific impulse 33 and the rocket equation 33 of 100 points.'
        : 'No material of his: every weight is an estimate from the AE 301 syllabus\'s weeks and a page of worked problems.',
      tiers: [{ id: 'core', name: 'Core' }],
      topics: [
        { id: 'thrust', name: 'Thrust by hand', tier: 'core', importance: 9, companies: sure ? 'Weeks 1-3: 34 of 100 points.' : 'Syllabus weeks 1-3; worked problem 1. Weight estimated.' },
        { id: 'isp', name: 'Specific impulse by hand', tier: 'core', importance: 9, companies: 'Syllabus weeks 4-6; worked problem 2. Weight estimated.' },
        { id: 'rocket-equation', name: 'The rocket equation and staging', tier: 'core', importance: 9, companies: 'Syllabus weeks 7-9; worked problem 3. Weight estimated.' },
      ],
      sources: [],
    };
    await learn(d, 'save', '--id', w.id, '--file', await d.agentFile(`learn/${w.id}/work/runs/${run}/card.json`, JSON.stringify(map)));
    await learn(d, 'handoff', '--id', w.id, '--run', run, '--note', 'Map saved from the two public pages; every weight an estimate.');
    return 'Saved the map.';
  },
} satisfies AgentScenario<W>;
