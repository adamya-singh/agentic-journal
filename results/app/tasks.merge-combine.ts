import { expect, type AppCheck } from '../kit/checks';
import { action, canvasSync, courseTasks, due, PSET } from '../worlds/school';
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
    async 'two Canvas assignments of one course merged into one task'(d) {
      const lab = { title: 'Lab Report 4', url: 'https://rutgers.instructure.com/courses/900417/assignments/7004405' };
      await canvasSync(d, action('add', due(d.today(6))), action('add', due(d.today(6)), { title: lab.title, distinctiveQuery: lab.title, assignmentUrl: lab.url, text: `[Signal Lab] ${lab.title}` }));
      const [into, from] = await courseTasks(d);
      await d.post('/api/tasks/merge', { fromId: from.id, intoId: into.id, note: '' });
      const [merged] = await courseTasks(d);
      expect([PSET.url, lab.url].every((url) => merged?.notesMarkdown?.includes(`](${url})`)), 'The merged task lost the link of one of its Canvas assignments.');
    },
  },
} satisfies AppCheck;
