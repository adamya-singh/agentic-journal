import { expect, type AppCheck, type Doors } from '../kit/checks';

const TYPED = 'Call the office on Tuesday if no reply.';
const notes = (body: string) => [{ kind: 'doc', id: 'notes', label: 'Your notes', body }];

/** He opens a task and types his notes in its Work tab, as the page saves them. */
async function types(d: Doors): Promise<string> {
  const { taskId } = await d.post('/api/tasks/add', { task: 'Get the November rent receipt', listType: 'have-to-do', dueDate: d.today(5) });
  const { rev } = (await d.post('/api/tasks/hook-work', { taskId, action: 'save', blocks: notes('') })).data;
  await d.post('/api/tasks/hook-work', { taskId, action: 'save', blocks: notes(TYPED), seen: rev, changed: ['notes'] });
  return taskId;
}

/** He reloads the page: the task opens again and its Work tab is read. */
const reloaded = async (d: Doors, taskId: string) =>
  ((await d.post('/api/tasks/hook-work', { taskId, action: 'open' })).data.blocks as { id: string; body: string }[]).find((b) => b.id === 'notes')?.body;

export default {
  result: 'tasks.work-tab-kept',
  ways: {
    async 'he types his notes and reloads'(d) {
      const taskId = await types(d);
      expect(await reloaded(d, taskId) === TYPED, 'What you typed in the Work tab is gone after a reload.');
    },
    async 'a task chat writes the Work tab before he reloads'(d) {
      const taskId = await types(d);
      await d.post('/api/tasks/workspace', { taskId, action: 'block', block: { kind: 'doc', id: 'draft', label: 'Draft email', body: 'Hello, could you send the receipt?' } });
      expect(await reloaded(d, taskId) === TYPED, 'What you typed in the Work tab is gone after a task chat wrote there and you reloaded.');
    },
    async 'he merges the task into another before he reloads'(d) {
      const fromId = await types(d);
      const { taskId: intoId } = await d.post('/api/tasks/add', { task: 'Sort out the rent records', listType: 'have-to-do', dueDate: d.today(6) });
      await d.post('/api/tasks/merge', { fromId, intoId, note: '' });
      expect(await reloaded(d, intoId) === TYPED, 'What you typed in the Work tab is gone after you merged the task and reloaded.');
    },
  },
} satisfies AppCheck;
