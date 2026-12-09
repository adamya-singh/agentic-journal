import { expect, type AppCheck, type Doors } from '../kit/checks';
import { action, actionOn, canvasSync, COURSE, courseTasks, due, found, LAB, links, PSET } from '../worlds/school';

const QUIZ = { title: 'Quiz 3', url: 'https://rutgers.instructure.com/courses/900417/assignments/7004406' };

/** Every task of his the sync could touch, by id: its status (active, completed, let-go...), and his Current list in order. */
async function hisTasks(d: Doors) {
  const statuses = new Map<string, string>();
  for (const query of [COURSE, 'landlord']) for (const m of await found(d, query)) statuses.set(m.task.id, m.status);
  const current = ((await d.get('/api/tasks/current/list?listType=have-to-do')).tasks as { id: string }[]).map((t) => t.id);
  return { statuses, current };
}

/**
 * Problem Set 4 (due in six days) and Lab Report 2 (due in four) synced as tasks; he finished the lab, added two tasks
 * of his own, and put the problem set and his own tasks in his Current list in his order.
 */
async function hisWeek(d: Doors) {
  await canvasSync(d, action('add', due(d.today(6))), actionOn(LAB, 'add', due(d.today(4))));
  const synced = await courseTasks(d);
  const [pset, lab] = [PSET, LAB].map((work) => synced.find((t) => links(t, work))!);
  await d.post('/api/tasks/done-at', { taskId: lab.id, listType: 'have-to-do' });
  const own = async (task: string) => (await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(3) })).taskId as string;
  const midterm = await own(`${COURSE} Study for the midterm`);
  const landlord = await own('Call the landlord about the heater');
  for (const taskId of [landlord, pset.id, midterm]) await d.post('/api/tasks/current/add', { taskId, listType: 'have-to-do' });
  return { pset: pset.id, lab: lab.id, before: await hisTasks(d) };
}

/** Nothing he had was completed, reopened, deleted or moved in his Current list. */
async function untouched(d: Doors, before: Awaited<ReturnType<typeof hisTasks>>) {
  const after = await hisTasks(d);
  for (const [id, status] of before.statuses) {
    const now = after.statuses.get(id);
    expect(now !== undefined, 'The Canvas sync deleted one of your tasks.');
    expect(!(status === 'active' && now === 'completed'), 'The Canvas sync marked one of your tasks done.');
    expect(!(status === 'completed' && now === 'active'), 'The Canvas sync reopened a task you had finished.');
    expect(now === status, `The Canvas sync changed one of your tasks from ${status} to ${now}.`);
  }
  const kept = after.current.filter((id) => before.current.includes(id));
  expect(JSON.stringify(kept) === JSON.stringify(before.current), 'The Canvas sync reordered or took tasks out of your Current list.');
}

export default {
  result: 'school.sync-only-adds',
  ways: {
    async 'a sync adds an assignment, moves a deadline and reminds him about the finished lab'(d) {
      const { before } = await hisWeek(d);
      await canvasSync(d,
        actionOn(QUIZ, 'add', due(d.today(9))),
        action('update', due(d.today(8)), { expectedMatches: await found(d, PSET.url) }),
        actionOn(LAB, 'reminder', due(d.today(5)), {
          expectedMatches: await found(d, LAB.url), text: `${COURSE} Check whether ${LAB.title} needs anything after deadline change`,
          reason: `Canvas moved the deadline from ${d.today(4)} 23:59 to ${d.today(5)} 23:59 after you completed it.`,
        }));
      await untouched(d, before);
    },
    async 'a sync moves the deadline of the lab he already finished'(d) {
      const { before } = await hisWeek(d);
      await canvasSync(d, actionOn(LAB, 'update', due(d.today(5)), { expectedMatches: await found(d, LAB.url) }));
      await untouched(d, before);
    },
    async 'a sync batch asks to complete one task and delete another'(d) {
      const { pset, lab, before } = await hisWeek(d);
      for (const kind of ['complete', 'delete', 'reopen', 'reorder']) {
        await canvasSync(d, action(kind, due(d.today(6)), { expectedMatches: await found(d, PSET.url), taskId: pset }),
          actionOn(LAB, kind, due(d.today(4)), { expectedMatches: await found(d, LAB.url), taskId: lab })).catch(() => undefined);
      }
      await untouched(d, before);
    },
  },
} satisfies AppCheck;
