import { expect, type AppCheck } from '../kit/checks';
import { action, canvasSync, courseTasks, due } from '../worlds/school';

export default {
  result: 'school.let-go-stays',
  ways: {
    async 'he lets a Canvas assignment go, and the next sync hands it in again'(d) {
      const deadline = due(d.today(6));
      await canvasSync(d, action('add', deadline));
      const [task] = await courseTasks(d);
      await d.post('/api/tasks/let-go', { taskId: task.id, listType: 'have-to-do', reason: 'Dropped: the lowest problem set is not counted.' });
      await canvasSync(d, action('add', deadline));
      const back = await courseTasks(d);
      expect(back.length === 0, 'A Canvas assignment you let go was created again as a task.');
    },
  },
} satisfies AppCheck;
