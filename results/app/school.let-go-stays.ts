import { expect, type AppCheck } from '../kit/checks';
import { action, canvasSync, courseTasks, due, found, PSET } from '../worlds/school';

const LET_GO = 'Dropped: the lowest problem set is not counted.';

export default {
  result: 'school.let-go-stays',
  ways: {
    async 'he lets a Canvas assignment go, and the next sync hands it in again'(d) {
      const deadline = due(d.today(6));
      await canvasSync(d, action('add', deadline));
      const [task] = await courseTasks(d);
      await d.post('/api/tasks/let-go', { taskId: task.id, listType: 'have-to-do', reason: LET_GO });
      await canvasSync(d, action('add', deadline));
      const back = await courseTasks(d);
      expect(back.length === 0, 'A Canvas assignment you let go was created again as a task.');
    },
    async 'he lets it go, then Canvas moves its deadline and two syncs see it'(d) {
      await canvasSync(d, action('add', due(d.today(6))));
      const [task] = await courseTasks(d);
      await d.post('/api/tasks/let-go', { taskId: task.id, listType: 'have-to-do', reason: LET_GO });
      const matches = await found(d, PSET.url);
      const moved = (kind: string) => action(kind, due(d.today(9)), { expectedMatches: matches, reason: `Canvas moved ${PSET.title} from ${d.today(6)} to ${d.today(9)}.` });
      const told = [];
      for (let run = 0; run < 2; run++) told.push((await canvasSync(d, moved('update'), moved('notice'))).notices.length);
      expect(told[0] === 1 && told[1] === 0, 'A moved deadline on work you let go was not told to you exactly once.');
      const now = await found(d, PSET.url);
      expect(now.length === 1 && now[0].status === 'let-go' && !(await courseTasks(d)).length, 'A moved Canvas deadline brought back work you had let go.');
    },
  },
} satisfies AppCheck;
