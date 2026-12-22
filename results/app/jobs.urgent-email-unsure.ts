import { expect, type AppCheck, type Doors } from '../kit/checks';
import { appliedJob, recordsEmails, telegrams } from '../worlds/jobs';
import { haveToDo } from '../worlds/tasks';

const COMPANY = 'Copperline Systems';
const ROLES = ['Backend Engineer, New Grad', 'Data Engineer, New Grad', 'Platform Engineer, New Grad'];

/** Three applications at one company, and an email from it that names none of them: the agent's best guess is the first. */
async function unsureEmail(d: Doors, email: object) {
  const ids: string[] = [];
  for (const role of ROLES) ids.push(await appliedJob(d, COMPANY, role));
  await recordsEmails(d, { listingId: ids[0], alternatives: ids.slice(1), confidence: 0.72, ...email });
}

/** One dated task that names the other postings, and one message that opens it, also after the next passes and a reminder. */
async function oneTaskOneMessage(d: Doors, due: string, what: string, again: () => Promise<unknown>) {
  const tasks = (await haveToDo(d)).filter((t) => t.text?.includes(COMPANY));
  expect(tasks.length === 1, `The ${what} email gave you ${tasks.length} tasks, not one.`);
  const [task] = tasks;
  expect(task.dueDate === due, `The ${what} task is dated ${task.dueDate ?? 'with no date'}, not ${due}.`);
  const missing = ROLES.slice(1).filter((role) => !task.notesMarkdown?.includes(role));
  expect(missing.length === 0, `The ${what} task does not say it could also be for: ${missing.join('; ')}.`);
  await d.fiveMinutesPass();
  await again();
  await d.fiveMinutesPass();
  const sent = await telegrams(d);
  expect(sent.length === 1, `You got ${sent.length} Telegram messages about the ${what}, not one.`);
  expect(sent[0].includes(COMPANY) && sent[0].includes(what) && sent[0].includes(task.id), `The message does not say ${COMPANY} sent you an ${what}, or does not open its task.`);
  expect(!sent[0].includes('start.example'), 'The message carries a link from the email.');
}

export default {
  result: 'jobs.urgent-email-unsure',
  on: ['JOB_URGENT_NOTIFY'],
  clock: '12:00',
  ways: {
    async 'an online assessment, and its reminder the same day'(d) {
      const deadline = `${d.today(4)}T17:00:00-05:00`;
      const about = { provider: 'HackerRank', deadline, assessmentUrl: 'https://start.example/abc' };
      await unsureEmail(d, { ...about, stage: 'assessment', subject: `Your ${COMPANY} assessment` });
      const jobs = (await d.get('/api/jobs/list')).listings as { id: string; positionTitle: string }[];
      const id = (role: string) => jobs.find((job) => job.positionTitle === role)!.id;
      await oneTaskOneMessage(d, d.today(4), 'online assessment', () => recordsEmails(d, {
        ...about, listingId: id(ROLES[0]), alternatives: [id(ROLES[1]), id(ROLES[2])], confidence: 0.72,
        eventKind: 'assessment-reminder', subject: `Reminder: your ${COMPANY} assessment`,
      }));
    },
    async 'an interview at a booked time'(d) {
      await unsureEmail(d, {
        stage: 'interview', interviewRound: 'phone screen', interviewAt: `${d.today(3)}T14:00:00-05:00`, interviewEndsAt: `${d.today(3)}T14:30:00-05:00`,
        subject: `Your phone screen with ${COMPANY}`,
      });
      await oneTaskOneMessage(d, d.today(3), 'interview', async () => {});
    },
  },
} satisfies AppCheck;
