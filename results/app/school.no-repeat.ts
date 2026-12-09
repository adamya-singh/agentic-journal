import { expect, type AppCheck } from '../kit/checks';
import { action, canvasSync, courseTasks, due, found, PSET } from '../worlds/school';

export default {
  result: 'school.no-repeat',
  ways: {
    async 'a let-go assignment’s deadline moves, and two syncs see it'(d) {
      await canvasSync(d, action('add', due(d.today(6))));
      const [task] = await courseTasks(d);
      await d.post('/api/tasks/let-go', { taskId: task.id, listType: 'have-to-do', reason: 'Dropped: the lowest problem set is not counted.' });
      const notice = action('notice', due(d.today(9)), {
        expectedMatches: await found(d, PSET.url), reason: `Canvas moved ${PSET.title} from ${d.today(6)} to ${d.today(9)}; you let task ${task.id} go.`,
      });
      const first = (await canvasSync(d, notice)).notices.length;
      const second = (await canvasSync(d, notice)).notices.length;
      expect(first === 1, 'A moved deadline on work you let go gave no notice for you.');
      expect(second === 0, 'The same Canvas notice was handed out to be sent to you twice.');
    },
  },
} satisfies AppCheck;
