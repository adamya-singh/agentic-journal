import { expect, type AppCheck } from '../kit/checks';
import { onSky, sky } from '../worlds/home';

export default {
  result: 'tasks.waiting-on-them',
  ways: {
    async 'he sent the housing form a day late and tells the chat only the reply is left'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: 'Send the housing form to the Busch housing office', listType: 'have-to-do', dueDate: d.today(-1) });
      // The task chat records it, through the progress door it is told to use.
      await d.post('/api/tasks/progress', { taskId, did: 'He emailed the signed form to the Busch housing office.', waitingOn: 'Busch housing office', partDone: true });
      const shown = ((await sky(d)).horizon.waiting as { id: string; waitingOn?: string }[]).find((t) => t.id === taskId);
      expect(shown?.waitingOn === 'Busch housing office', 'A task where only the housing office’s reply is left does not show as waiting on them.');
      expect(!(await onSky(d, taskId)), 'A task where only the housing office’s reply is left still shows as yours to do or overdue.');
    },
  },
} satisfies AppCheck;
