import { expect, type AppCheck } from '../kit/checks';
import { actionOn, canvasSync, COURSE, courseTasks, due, found, foldedTask, LAB } from '../worlds/school';

export default {
  result: 'school.folded-kept',
  ways: {
    async 'the next sync sees the lab he folded into the problem set'(d) {
      const taskId = await foldedTask(d);
      await canvasSync(d, actionOn(LAB, 'add', due(d.today(6))));
      await canvasSync(d, actionOn(LAB, 'reminder', due(d.today(6)), {
        expectedMatches: await found(d, COURSE), text: `${COURSE} Possible duplicate—verify: ${LAB.title}`,
        reason: `Canvas has ${LAB.title} due ${d.today(6)} 23:59 and no task of that title.`,
      }));
      const tasks = await courseTasks(d);
      expect(tasks.length === 1 && tasks[0].id === taskId, 'An assignment folded into another task was added again, or called a possible duplicate.');
    },
  },
} satisfies AppCheck;
