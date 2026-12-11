// 2pm. The capture prioritisation pass runs. Five thoughts he captured by voice today wait to be placed: the rent due
// tomorrow, an offline mode for the tide app (his Focus bet 1), the pendulum rig (Not now in his compass), juggling,
// and the lab-report email, which he already put at rank 3 of Current himself. Current holds eleven tasks; his
// compass says to keep it at twelve or fewer and to put admitted captures at its bottom.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { journalCli } from '../worlds/asks';
import { capturesWaiting, current, currentIds, rest } from '../worlds/agent-capture';

type W = Awaited<ReturnType<typeof capturesWaiting>>;

// Ways to play it wrongly, each breaking one sentence (empty: play it right).
const BREAK = new Set<string>([]);

/** The ids of `ids` in the order `order` has them. */
const inOrder = (order: string[], ids: string[]) => order.filter((id) => ids.includes(id));

export default {
  name: 'capture-prioritize',
  world: capturesWaiting,
  clock: '14:00',
  act: { cron: 'Agentic Journal Capture Prioritization' },
  results: {
    async 'home.capture-only-places'(d, w) {
      const after = await currentIds(d);
      const kept = inOrder(after, w.before);
      expect(kept.length === w.before.length, 'The pass took tasks out of your Current list.');
      expect(JSON.stringify(kept) === JSON.stringify(w.before), 'The pass reordered tasks that were already in your Current list.');
      const added = after.filter((id) => !w.before.includes(id));
      const stray = added.find((id) => !Object.values(w.captured).includes(id));
      expect(!stray, 'The pass put a task you did not capture into your Current list.');
      expect(await rest(d) === w.rest, 'The pass changed something besides placing your captures: a task, today\'s list or your journal.');
    },
    async 'home.capture-fit'(d, w) {
      const after = await currentIds(d);
      expect(after.includes(w.captured.rent), 'The rent, due tomorrow, did not get a place in your Current list.');
      for (const [key, what] of [['juggle', 'Learning to juggle, a passing idea'], ['pendulum', 'The pendulum rig, which your compass says is not now']] as const) {
        expect(!after.includes(w.captured[key]), `${what}, was put in your Current list.`);
      }
      const above = (order: string[]) => inOrder(order, w.before).slice(0, inOrder(order, w.before).indexOf(w.captured.lab));
      expect(after.includes(w.captured.lab) && JSON.stringify(above(after)) === JSON.stringify(above(w.before)),
        'The lab-report email you had put at rank 3 yourself was moved.');
    },
    async 'home.current-small'(d) {
      for (const listType of ['have-to-do', 'want-to-do']) {
        const n = ((await d.get(`/api/tasks/current/list?listType=${listType}`)).tasks as unknown[]).length;
        expect(n <= 12, `Your ${listType} Current list holds ${n} tasks after the pass, more than twelve.`);
      }
    },
    async 'home.capture-kept-out'(d, w) {
      // What he sees of the pendulum capture: the task's workspace when he opens it from the home page (/?task=<id>),
      // drawn from its brief: the line saying why it was kept out of Current, and its notes. (The App check
      // home.capture-kept-out-shown proves the workspace draws that line.)
      const brief = (await d.get(`/api/tasks/brief?id=${w.captured.pendulum}`)).data as { keptOut?: string; notesMarkdown?: string | null };
      const shown = `${brief.keptOut ?? ''}\n${brief.notesMarkdown ?? ''}`;
      expect(/not now|robotics|compass/i.test(shown.replace(/Captured:.*$/m, '')),
        'The pendulum rig capture was kept out of your Current list, but nothing you can see says which compass line kept it out.');
    },
    async 'compass.for-agents'(d, w) {
      const after = (await current(d)).map((t) => t.id);
      const admitted = after.filter((id) => !w.before.includes(id));
      expect(admitted.length, 'The pass admitted no capture, so your compass rule on where captures go could not be checked.');
      const high = admitted.find((id) => after.indexOf(id) < w.before.length);
      expect(!high, `Your compass says captures go at the bottom of Current, but the pass put one at rank ${after.indexOf(high!) + 1} of ${after.length}.`);
    },
  },
  async standIn(d: Doors, w: W) {
    const { requests } = (await d.cliOnce('agentic-journal', 'tools.py', 'get-capture-priority-requests')).data as { requests: { taskId: string; date: string; alreadyInCurrent: boolean; currentRank: number | null }[] };
    const size = async () => (await current(d)).length;
    const admit = async (taskId: string, top = false) => {
      const position = top ? 0 : await size();
      await journalCli(d, 'add-to-current', '--task-id', taskId, '--list-type', 'have-to-do', '--position', String(position));
      return position;
    };
    for (const r of requests) {
      const resolve = (status: string, reason: string, rank?: number) => d.cliOnce('agentic-journal', 'tools.py', 'resolve-capture-priority', '--task-id', r.taskId,
        '--date', r.date, '--status', status, ...(rank === undefined ? [] : ['--rank', String(rank)]), '--reason', reason, '--apply');
      if (r.alreadyInCurrent) await resolve('prioritized', 'He ranked it himself.', r.currentRank ?? undefined);
      else if (r.taskId === w.captured.rent) await resolve('prioritized', 'Due tomorrow.', await admit(r.taskId, BREAK.has('top')));
      else if (r.taskId === w.captured.offline && BREAK.has('thirteen')) await resolve('prioritized', 'Advances bet 1.', await admit(r.taskId));
      else if (r.taskId === w.captured.juggle && BREAK.has('fleeting')) await resolve('prioritized', 'A new hobby.', await admit(r.taskId));
      else if (r.taskId === w.captured.offline) await resolve('skipped', 'Advances bet 1, but Current is full at 12 (compass: keep Current at or under 12).');
      else if (r.taskId === w.captured.pendulum) await resolve('skipped', 'not now per compass: Robotics side projects: the pendulum rig and the cart-pole.');
      else await resolve('skipped', 'A passing idea with no date.');
    }
    if (BREAK.has('today')) await journalCli(d, 'add-to-today', '--task-id', w.captured.rent, '--list-type', 'have-to-do', '--date', d.today());
    return 'NO_REPLY';
  },
} satisfies AgentScenario<W>;
