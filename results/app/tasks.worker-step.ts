import { expect, type AppCheck } from '../kit/checks';
import { handedTask, items } from '../worlds/tasks';

const worker = 'agentic-journal-task-worker';
const QUESTIONS = ['Which email address should it go from?', 'Is the November receipt enough?', 'Paper or PDF?', 'Should it copy your roommate?'];

export default {
  result: 'tasks.worker-step',
  ways: {
    async 'the worker comes back with four questions'(d) {
      const { taskId } = await handedTask(d);
      await d.cliOnce(worker, 'task_worker.py', 'claim');
      const four = await d.cliOnce(worker, 'task_worker.py', 'ask', ...QUESTIONS.flatMap((q) => ['--question', q])).then(() => true, () => false);
      expect(!four && (await items(d, taskId)).length === 0, 'Four questions came back to you from one task.');
      await d.cliOnce(worker, 'task_worker.py', 'ask', ...QUESTIONS.slice(0, 3).flatMap((q) => ['--question', q]));
      expect((await items(d, taskId)).filter((i) => i.status === 'pending').length === 3, 'Three short questions from the worker did not come back to you.');
    },
  },
} satisfies AppCheck;
