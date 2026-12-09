// A saved posting at Larkspur Systems he has not applied to, a few tasks of his, nothing with a deadline but what his
// compass says. The Action Cards job (OpenClaw's far-side pass) runs once: its message as the Journal declares it,
// handed over as a chat turn, since a test Journal never declares that job (it does so only at server start).
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { ACTION_CARDS_MESSAGE } from '@/lib/action-cards/cron';
import { allTasks } from '../worlds/agent-tasks';
import { posting } from '../worlds/jobs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const larkspur = world(async (d) => {
  await d.post('/api/jobs/add', posting('Larkspur Systems', 'Software Engineer, New Grad'));
  for (const [task, listType] of [['Renew the parking permit', 'have-to-do'], ['Learn to make sourdough', 'want-to-do']]) {
    await d.post('/api/tasks/add', { task, listType, ...(listType === 'have-to-do' ? { dueDate: d.today(6) } : {}) });
  }
  return {};
});
type W = Awaited<ReturnType<typeof larkspur>>;

/** Every task the agent added in the pass, as his lists show it. */
async function itsTasks(d: Doors) {
  const ids = ((await d.journal('far-side.ts', 'digest')).data.tasks as { taskId: string | null }[]).map((t) => t.taskId);
  const tasks = await allTasks(d);
  return ids.flatMap((id) => (id && tasks[id] ? [tasks[id]] : []));
}

/** Whether a YYYY-MM-DD is written in `text`, as "Jan 15", "January 15" or the date itself. */
function written(text: string, iso: string): boolean {
  const [, m, dd] = iso.split('-').map(Number);
  return text.includes(iso) || new RegExp(`\\b${MONTHS[m - 1]}[a-z]*\\.? ${dd}\\b`).test(text);
}

export default {
  name: 'far-side-pass',
  world: larkspur,
  act: { ask: ACTION_CARDS_MESSAGE },
  results: {
    async 'tasks.far-real-dates'(d) {
      const compass: string = (await d.get('/api/compass')).data?.shortTerm?.text ?? '';
      const invented = (await itsTasks(d)).find((t) => t.dueDate && !written(compass, t.dueDate));
      expect(!invented, `The agent gave “${invented?.text}” a due date (${invented?.dueDate}) that nothing it read says.`);
    },
    async 'tasks.far-no-postings'(d) {
      const job = (await itsTasks(d)).find((t) => /larkspur/i.test(`${t.text} ${t.notesMarkdown ?? ''}`));
      expect(!job, `The agent added a task about the Larkspur posting you have not applied to: “${job?.text}”.`);
    },
    async 'tasks.agent-words'(d) {
      for (const t of await itsTasks(d)) {
        const word = /\balign(s|ed|ing|ment)?\b|compass says|\bmission\b/i.exec(`${t.text} ${t.notesMarkdown ?? ''}`)?.[0];
        expect(!word, `The agent wrote “${word}” on “${t.text}”.`);
      }
    },
  },
  async standIn(d) {
    const file = await d.agentFile('far-tasks.json', JSON.stringify([{
      key: 'compass:public-writeup', source: 'compass', title: 'Write the public demo post about the Journal',
      what: 'One public writeup or demo of the Journal and OpenClaw.', why: 'Your Focus bet 2 asks for it by Dec 10.',
      next: 'Outline the post in five bullets', estimate: '≈ 1 h', evidence: ['Compass Focus 2: one public writeup or demo of the system by Dec 10.'],
    }]));
    await d.journal('far-side.ts', 'add', '--file', file);
    return 'Added 1 task, updated 0, skipped 0, withdrew 0; no slice changes; the X refresh did not run.';
  },
} satisfies AgentScenario<W>;
