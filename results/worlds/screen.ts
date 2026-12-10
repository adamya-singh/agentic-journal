// A lived-in Journal for the checks that look at whole pages (system.phone, system.dark): a little of everything he
// keeps, with long names where names run long, built through doors only. And the pages he uses most.
import { world } from '../kit/checks';
import { curatorAdds, video } from './media';
import { runningExperiment } from './experiments';
import { appliedJob, claim, employerEmails, posting, report } from './jobs';

/** The pages he uses most, by their path: what the phone and dark-theme checks look at. */
export const PAGES = [
  '/', '/jobs', '/jobs/interviews', '/jobs/overview', '/media', '/experiments', '/learn', '/compass', '/bookmarks',
  '/library', '/omi-transcripts', '/uptime', '/bugs-features',
];

/**
 * Tasks overdue, today, this week and with no date (one with a long title), a job blocked on him, two he applied to
 * (one with an interview), feed items, an experiment running and a learning card asked for. The ids a check opens.
 */
export const livedIn = world(async (d) => {
  const add = async (task: string, days?: number, listType = 'have-to-do') =>
    (await d.post('/api/tasks/add', { task, listType, ...(days === undefined ? {} : { dueDate: d.today(days) }) })).taskId as string;
  const taskId = await add('Get the November rent receipt from the Maple Court office before the deposit is due', 2);
  await add('Pay the electric bill', -2);
  await add('Finish the robotics lab report', 0);
  await add('Renew the passport', 9);
  await add('Learn to make sourdough', undefined, 'want-to-do');
  await d.post('/api/tasks/add', { task: 'LeetCode problem of the day', listType: 'have-to-do', isDaily: true });

  await d.post('/api/jobs/applications/control', { action: 'start' });
  await d.post('/api/jobs/add', posting('Bluefin Analytics and Data Infrastructure Holdings', 'Software Engineer, Machine Learning Platform, New Grad'));
  await report(d, (await claim(d))!, 'awaiting-action', { prompt: 'Verify your identity with ID.me before the application can continue.' });
  const invited = await appliedJob(d, 'Copperline Systems');
  await appliedJob(d, 'Driftwood Labs');
  await employerEmails(d, { listingId: invited, stage: 'interview', subject: 'Schedule your Copperline interview' });

  await curatorAdds(d, [video('grimwood001', 'Grimwood Talks', 0.6), video('larkspur001', 'Larkspur Notes', 0.6),
    video('grimwood009', 'Grimwood Talks', 0.6, 'taste')]);
  const experiment = await runningExperiment(d);
  await d.post('/api/learn', { prompt: 'A card for my Orbital Mechanics 210 midterm: transfer orbits, delta-v budgets and Kepler’s laws.' });
  return { taskId, jobId: invited, experiment };
});
