import { expect, type AppCheck } from '../kit/checks';
import { PNG } from '../worlds/jobs';

type Task = { id: string; text: string; notesMarkdown?: string };

export default {
  result: 'home.capture',
  ways: {
    async 'a thought with a pasted screenshot'(d) {
      const form = new FormData();
      form.set('text', 'Ask Priya about the reading group schedule');
      form.append('images', new Blob([PNG], { type: 'image/png' }), 'screenshot.png');
      const { taskId } = await d.post('/api/capture', form);
      const task = ((await d.get('/api/tasks/misc/list')).tasks as Task[]).find((t) => t.id === taskId);
      expect(task?.text === 'Ask Priya about the reading group schedule', 'The captured thought is not in your tasks.');
      const image = /\]\((\/api\/capture\/images\/[^)]+)\)/.exec(task.notesMarkdown ?? '')?.[1];
      expect(image && await d.get(image).then(() => true, () => false), 'The pasted image did not land with the captured task.');
    },
  },
} satisfies AppCheck;
