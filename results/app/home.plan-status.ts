import { expect, type AppCheck, type Answer, type Doors } from '../kit/checks';

type Plan = { taskId?: string; entryMode?: string; planStatus?: string };

/** Every planned block in his journal for `date`, as the day view reads it. */
async function plans(d: Doors, date: string): Promise<Plan[]> {
  const day = (await d.post('/api/journal/read', { dates: [date] })).journals[date];
  const all: Plan[] = [];
  const walk = (v: Answer) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (v.entryMode === 'planned' && v.taskId) all.push(v);
      Object.values(v).forEach(walk);
    }
  };
  walk(day);
  return all;
}

/** Yesterday he planned the laundry at 2pm and reading at 4pm; this morning he logs the laundry one way. */
async function logsOne(d: Doors, logs: (laundry: string, date: string) => Promise<unknown>) {
  const add = async (task: string) => (await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(3) })).taskId as string;
  const [laundry, reading] = [await add('Do the laundry'), await add('Read chapter 4 of the networking book')];
  const date = d.today(-1);
  await d.cli('agentic-journal', 'tools.py', 'ensure-day', '--date', date);
  await d.post('/api/journal/append', { date, hour: '2pm', taskId: laundry, listType: 'have-to-do', entryMode: 'planned' });
  await d.post('/api/journal/append', { date, hour: '4pm', taskId: reading, listType: 'have-to-do', entryMode: 'planned' });
  await logs(laundry, date);
  const status = new Map((await plans(d, date)).map((p) => [p.taskId, p.planStatus]));
  expect(status.get(laundry) === 'completed', 'A planned block does not show done after you logged that task.');
  expect(status.get(reading) === 'missed', 'A planned block you did not log does not show missed after it ended.');
}

export default {
  result: 'home.plan-status',
  ways: {
    'he logs it at 2pm in the day view': (d) => logsOne(d, (taskId, date) =>
      d.post('/api/journal/append', { date, hour: '2pm', taskId, listType: 'have-to-do', entryMode: 'logged' })),
    'he marks it Done at 2:30 PM': (d) => logsOne(d, (taskId, date) =>
      d.post('/api/tasks/done-at', { taskId, listType: 'have-to-do', completedAt: new Date(`${date}T14:30:00`).toISOString() })),
    'he tells the agent he did it at 2pm': (d) => logsOne(d, (taskId, date) =>
      d.cli('agentic-journal', 'tools.py', 'schedule-hour', '--date', date, '--hour', '2pm', '--task-id', taskId, '--list-type', 'have-to-do', '--entry-mode', 'logged')),
  },
} satisfies AppCheck;
