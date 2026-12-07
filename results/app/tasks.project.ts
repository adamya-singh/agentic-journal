import { expect, type AppCheck } from '../kit/checks';

type Stop = { key: string; state: string };

export default {
  result: 'tasks.project',
  ways: {
    async 'three steps of moving out, grouped from a task chat'(d) {
      const steps = ['Give notice to the landlord', 'Book the moving van', 'Return the apartment keys'];
      const ids: string[] = [];
      for (const [i, task] of steps.entries()) ids.push((await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(3 + 7 * i) })).taskId);
      // OpenClaw groups them from the chat, through the projects door it is told to use.
      await d.post('/api/tasks/project', { action: 'set', name: 'Move out of Maple Court', stops: steps.map((label, i) => ({ label, taskId: ids[i] })) });
      await d.post('/api/tasks/today/complete', { taskId: ids[0], listType: 'have-to-do', date: d.today(), completed: true });
      for (const id of ids.slice(1)) {
        const shown = (await d.get(`/api/tasks/project?taskId=${id}`)).data?.timeline as { name: string; stops: Stop[] } | undefined;
        const line = shown?.stops.map((s) => `${s.key}:${s.state}`).join(' ');
        expect(shown?.name === 'Move out of Maple Court', 'A task you grouped does not show its project.');
        expect(line === `${ids[0]}:did ${ids[1]}:now ${ids[2]}:`, 'A grouped task does not show the project’s one timeline, in order, with what is done.');
      }
    },
  },
} satisfies AppCheck;
