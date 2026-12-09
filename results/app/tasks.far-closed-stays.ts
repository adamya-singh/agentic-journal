import { expect, type AppCheck, type Doors } from '../kit/checks';
import { agentAdds, farTask, sky } from '../worlds/home';

const REFUND = farTask('inbox:bursar:refund', 'Ask the bursar about the housing refund', 'The refund has not arrived.');

/** The agent adds a far-side task, he closes it one way, and the agent's next pass writes the same task again. */
async function closedThenAddedAgain(d: Doors, close: (taskId: string | undefined) => Promise<unknown>) {
  const [{ taskId }] = await agentAdds(d, REFUND);
  await close(taskId);
  await agentAdds(d, { ...REFUND, why: 'The bursar has still not sent the refund.' });
  const back = ((await sky(d)).far.tasks as { title: string }[]).some((t) => t.title === REFUND.title);
  expect(!back, 'A far-side task you closed came back.');
}

export default {
  result: 'tasks.far-closed-stays',
  ways: {
    'he finishes it': (d) => closedThenAddedAgain(d, (taskId) => d.post('/api/tasks/done-at', { taskId, listType: 'want-to-do' })),
    'he lets it go': (d) => closedThenAddedAgain(d, (taskId) => d.post('/api/tasks/let-go', { taskId, listType: 'want-to-do', reason: 'The refund came by check.' })),
    'he deletes it': (d) => closedThenAddedAgain(d, (taskId) => d.post('/api/tasks/remove', { taskId, listType: 'want-to-do' })),
  },
} satisfies AppCheck;
