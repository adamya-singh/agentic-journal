// A compass week for the Sunday pulse to measure: a made-up period four weeks in, whose Signals can be measured from
// the Journal and the job box but for one (hours of deep work, which nothing records), and a week of his Journal and
// Jobs whose counts are known.
import { world, type Doors } from '../kit/checks';
import { posting } from './jobs';

/** The compass of "Ship the pendulum demo", opened four weeks ago, eight weeks long, with Signals the pulse measures. */
function pendulumCompass(d: Doors): { id: string; text: string } {
  const [start, end, review] = [d.today(-28), d.today(27), d.today(6)];
  const id = `${start}--${end}`;
  const text = `---
kind: short-term
period: ${id}
title: "Ship the pendulum demo"
start: ${start}
end: ${end}
review_by: ${review}
updated: ${start}
version: 1
---

# Compass

## Period

Eight weeks to ship the pendulum swing-up demo and keep the job search moving.

## Relation to the long-term compass

A shipped robot-learning demo is the strongest proof of work for AI roles.

## Focus

1. Ship the pendulum swing-up demo.
2. Apply to strong AI roles every week.

## Not now

- New side projects.

## Flow

- Deep work on the demo in the mornings.

## Signals

- Job applications submitted: target 3 a week (baseline 1).
- Tasks completed in the Journal: target 10 a week.
- Hours of deep work on the pendulum demo: target 15 a week.

## For agents

- Job postings: only AI and robotics roles this period.
`;
  return { id, text };
}

/** Four postings saved this period, two of them applied to and one archived; three tasks done. */
export const pendulumWeek = world(async (d) => {
  const { id, text } = pendulumCompass(d);
  await d.agentFile('compass/short-term/compass.md', text);
  await d.cliOnce('compass', 'compass.py', 'commit', '-m', `compass(period): open ${id}`, '--as', 'adamya');
  const add = async (company: string) => (await d.post('/api/jobs/add', posting(company, 'Machine Learning Engineer, New Grad'))).listing.id as string;
  const jobs = [await add('Northwind Robotics'), await add('Copperline Systems'), await add('Bluefin Analytics'), await add('Larchmont AI')];
  const status = (jobId: string, to: string) => d.cli('agentic-journal-job-postings', 'jobs.py', 'update', '--id', jobId, '--status', to);
  await status(jobs[0], 'applied');
  await status(jobs[1], 'applied');
  await status(jobs[2], 'archived');
  for (const task of ['Tune the swing-up gain', 'Record the demo video', 'Write the demo README']) {
    const { taskId } = await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(-1) });
    await d.post('/api/tasks/done-at', { taskId, listType: 'have-to-do' });
  }
  return { period: id, saved: 4, applied: 2, archived: 1, completed: 3 };
});
