// His compass puts the new-grad interviews first and robotics and the console hack in Not now. Six tasks have no
// deadline: graph practice for the onsites, bouldering with a friend, two Not-now projects and two small chores. The
// Journal ranks the far side (its one-time pass, as `far-side.ts rank-all` runs it), asking OpenClaw.
import { expect, type AgentScenario } from '../kit/checks';
import { farOrder, farTasks } from '../worlds/tasks-far';

type W = Awaited<ReturnType<typeof farTasks>>;

/** How the stand-in scores a task: graph practice first, then rest, chores, and Not-now projects last. */
const SCORE: [RegExp, number][] = [[/leetcode/i, 90], [/boulder/i, 60], [/drawer/i, 25], [/spice/i, 20], [/servo|ps4/i, 8]];

export default {
  name: 'far-order',
  world: farTasks,
  on: ['FAR_RANK'],
  act: { journal: (d) => d.journal('far-side.ts', 'rank-all') },
  results: {
    async 'tasks.far-order'(d, w) {
      const order = await farOrder(d);
      const place = (id: string) => order.indexOf(id);
      expect(place(w.focus) === 0, 'The graph practice for your onsites, which your compass puts first, is not nearest the sun.');
      const below = [...w.chores, ...w.notNow].filter((id) => place(id) >= 0 && place(id) < place(w.rest));
      expect(place(w.rest) >= 0 && !below.length, `Bouldering with Arjun (rest) is ranked below ${below.length} task(s) that are small chores or not now.`);
    },
  },
  async standIn(_d, _w, prompt) {
    const tasks = prompt.split('\n').filter((l) => l.startsWith('{"id"')).map((l) => JSON.parse(l) as { id: string; task: string });
    const score = (task: string) => SCORE.find(([re]) => re.test(task))?.[1] ?? 30;
    if (prompt.includes('"order"')) {
      return JSON.stringify({ order: [...tasks].sort((a, b) => score(b.task) - score(a.task)).map((t) => t.id) });
    }
    const slice = /^- "([\w-]+)":/m.exec(prompt)?.[1] ?? 'life';
    return JSON.stringify(Object.fromEntries(tasks.map((t) => [t.id, { s: score(t.task), slice, why: 'Scored by the stand-in.' }])));
  },
} satisfies AgentScenario<W>;
