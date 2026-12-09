import { expect, type AppCheck } from '../kit/checks';
import { listed, twoTasks } from '../worlds/tasks';

export default {
  result: 'tasks.merged-stays',
  ways: {
    async 'he asks the hotel task’s chat about the booking after merging it into the trip'(d) {
      const { intoId, fromId } = await twoTasks(d);
      await d.post('/api/tasks/merge', { fromId, intoId, note: '' });
      // The chat begun in the merged task records what it did, through the progress door it is told to use.
      await d.post('/api/tasks/progress', { taskId: fromId, did: 'Booked the Alfama hotel for March 3 to 7, confirmation AH-2291.' }).catch(() => null);
      expect((await listed(d, intoId))?.notesMarkdown?.includes('AH-2291'), 'What you asked about a merged task was not done on the task it became.');
    },
  },
} satisfies AppCheck;
