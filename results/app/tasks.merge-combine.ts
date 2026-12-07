import { expect, type AppCheck } from '../kit/checks';
import { chats, listed, twoTasks } from '../worlds/tasks';

type Block = { id: string; body?: string };

export default {
  result: 'tasks.merge-combine',
  ways: {
    async 'a task with notes, a chat and work merged into another'(d) {
      const { intoId, fromId } = await twoTasks(d);
      const chat = await chats(d, fromId, 'Which hotels near Alfama have free cancellation?');
      const hotels = { kind: 'doc', id: 'hotels', label: 'Hotels', body: 'Alfama Suites, Baixa House' };
      await d.post('/api/tasks/hook-work', { taskId: fromId, action: 'save', blocks: [hotels] });
      await d.post('/api/tasks/merge', { fromId, intoId, note: '' });
      const notes = (await listed(d, intoId))?.notesMarkdown ?? '';
      expect(notes.includes('Flights are cheapest') && notes.includes('free cancellation rate'), 'The merged task lost one task’s notes.');
      const threads = (await d.get(`/api/tasks/brief-chat?id=${intoId}&list=1`)).data.threads as { title: string }[];
      expect(threads.some((t) => t.title === chat.title), 'The merged task lost the other task’s chat.');
      const blocks = (await d.get(`/api/tasks/hook-work?id=${intoId}`)).data?.blocks as Block[] | undefined;
      expect(blocks?.some((b) => b.body === hotels.body), 'The merged task lost the other task’s work.');
    },
  },
} satisfies AppCheck;
