// Two Info Viz assignments of one module, due the same day, whose notes both say the module's one piece of work:
// watch the guest talk, then post a reflection on the discussion board. OpenClaw fills both briefs (he presses Refresh
// on each); once both fills name the same step, the Journal folds the two into one by itself.
import { expect, SetupFailed, type AgentScenario, type Doors } from '../kit/checks';
import { briefFill } from '../worlds/agent-tasks';
import { BOARD, moduleNine, stillOpen, TALK } from '../worlds/tasks-fold';
import { listed } from '../worlds/tasks';

type W = Awaited<ReturnType<typeof moduleNine>>;
type Flag = { text: string; action?: { kind: string; mergeId?: string } | null };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const brief = async (d: Doors, taskId: string) => (await d.get(`/api/tasks/brief?id=${taskId}`)).data;

export default {
  name: 'fold-same-work',
  world: moduleNine,
  on: ['BRIEF_AGENT'],
  act: {
    async journal(d, w) {
      const ids = w.tasks.map((t) => t.id);
      // The Journal may fill (and fold) one by itself first: a task already folded away has no brief to refresh.
      for (const id of ids) if ((await stillOpen(d, ids)).length > 1 && (await stillOpen(d, [id])).length) await briefFill(d, id);
      for (let waited = 0; (await stillOpen(d, ids)).length > 1; waited += 2) {
        if (waited > 60) throw new SetupFailed('setup failed at the fold: OpenClaw’s two fills did not both name one step, so the Journal never folded the tasks');
        await sleep(2000);
      }
      // OpenClaw is asked to combine the two in the merged task's chat; wait for that turn to end.
      const [stays] = await stillOpen(d, ids);
      for (let waited = 0; waited < 20 * 60; waited += 2) {
        const threads = (await d.get(`/api/tasks/brief-chat?id=${stays}&list=1`)).data.threads as { pending?: boolean }[];
        if (!threads.some((t) => t.pending)) return;
        await sleep(2000);
      }
    },
  },
  results: {
    async 'tasks.fold'(d, w) {
      const [stays] = await stillOpen(d, w.tasks.map((t) => t.id));
      const flag = ((await brief(d, stays)).flags as Flag[]).find((f) => /folded/i.test(f.text) && f.action?.kind === 'unmerge');
      expect(flag, 'The task the Journal folded the other into does not say it folded them.');
      expect(/discussion|reflection|guest talk/i.test(flag.text), `The note on the fold does not say why (the step both share): “${flag.text}”.`);
      const notes = (await listed(d, stays))?.notesMarkdown ?? '';
      const lost = w.tasks.filter((t) => !notes.includes(t.link));
      expect(!lost.length, 'The folded task lost the Canvas link of one of its assignments.');
      await d.post('/api/tasks/merge', { action: 'undo', mergeId: flag.action!.mergeId });
      for (const t of w.tasks) {
        const back = await listed(d, t.id);
        expect(back, 'Taking the fold back did not bring both tasks back.');
        expect(back.notesMarkdown?.includes(t.link), 'After taking the fold back, a task lost its own Canvas link.');
      }
    },
  },
  async standIn(_d, w, prompt) {
    if (/Reply with ONLY one JSON object, no prose, no code fence: \{"title"/.test(prompt)) {
      return JSON.stringify({ summary: 'Both are one post on the discussion board; kept both assignments and their links.' });
    }
    const which = w.tasks.find((t) => prompt.includes(t.link)) ?? w.tasks[0];
    return JSON.stringify({
      summary: 'Module 9: watch the guest talk, then post one reflection on the discussion board.',
      stakes: null, where: null,
      next: { label: 'Post the reflection on the discussion board', href: BOARD, src: 'notes' },
      steps: [{ text: 'Watch the guest talk', href: TALK, src: 'notes' }, { text: 'Post the reflection on the discussion board', href: BOARD, src: 'notes' }],
      facts: [], links: [{ label: 'The assignment on Canvas', href: which.link, kind: 'canvas', src: 'notes' }],
      flags: [], related: [], sections: [],
    });
  },
} satisfies AgentScenario<W>;
