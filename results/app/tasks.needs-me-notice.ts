import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { draftedApplication } from '../worlds/jobs';
import { claimTask, handedTask, workReport } from '../worlds/tasks';

/** The day's Telegram messages about what needs him, after five minutes pass. */
async function messages(d: Doors): Promise<string[]> {
  await d.fiveMinutesPass();
  return (await d.sent()).filter((s) => s.via === 'telegram').map((s) => s.args[1]);
}

const awake = (d: Doors) => {
  const hour = d.now().getHours();
  if (hour < 9 || hour >= 23) throw new SetupFailed('the Journal sends these messages only from 09:00 to 23:00');
};

export default {
  result: 'tasks.needs-me-notice',
  on: ['TASK_WORKER_NOTIFY', 'JOB_REVIEW_NOTIFY'],
  clock: '12:00',
  ways: {
    async 'two handed tasks each come back with a question'(d) {
      awake(d);
      for (const task of ['Email the landlord for the rent receipt', 'Ask the registrar for a transcript']) {
        const { taskId } = await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(5) });
        await d.post('/api/tasks/work/hand', { taskId, on: true });
      }
      const asked: string[] = [];
      for (const question of ['Which email address should it go from?', 'Paper or electronic transcript?']) {
        const run = (await claimTask(d))!;
        asked.push(run.taskId);
        await workReport(d, run, 'ask', { questions: [question] });
        await d.fiveMinutesPass();
      }
      const sent = await messages(d);
      expect(sent.length === 1, `You got ${sent.length} Telegram messages today about what needs you, not one.`);
      expect(sent[0].includes(asked[0]), 'The Telegram message does not link the task that needs you.');
    },
    async 'a handed task asks a question and a job holds answers for review: one message for each'(d) {
      awake(d);
      const { taskId } = await handedTask(d);
      await workReport(d, (await claimTask(d))!, 'ask', { questions: ['Which email address should it go from?'] });
      await draftedApplication(d);
      const sent = await messages(d);
      const aboutTask = sent.filter((text) => text.includes(taskId));
      const aboutJobs = sent.filter((text) => text.includes('Bluefin'));
      expect(aboutTask.length === 1, `You got ${aboutTask.length} Telegram messages today that list and link the task that needs you, not one.`);
      expect(aboutJobs.length === 1 && aboutJobs[0].includes('/jobs'),
        `You got ${aboutJobs.length} Telegram messages today that list the job answers to review and link them, not one.`);
      expect(sent.length === 2, `You got ${sent.length} Telegram messages today about what needs you, not one for the task and one for the job.`);
    },
  },
} satisfies AppCheck;
