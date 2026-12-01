import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { JobApplicationRecord, JobEmployerUpdate, JobListing } from '../src/lib/types';

const root = mkdtempSync(path.join(tmpdir(), 'job-thread-'));
process.env.BACKEND_DATA_DIR = root;
process.env.JOB_APPLICATION_JOBS_DIR = path.join(root, 'jobs');
fs.mkdirSync(path.join(root, 'jobs'), { recursive: true });
fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

const update = (id: string, receivedAt: string, extra: Partial<JobEmployerUpdate>): JobEmployerUpdate =>
  ({ id, source: 'email', receivedAt, appliedAt: receivedAt, stage: null, ...extra }) as JobEmployerUpdate;
const listing = { id: 'pk', company: 'Pragmatike', positionTitle: 'Research Engineer - Synthetic Data', location: 'Remote', salary: 'not listed', link: 'https://jobs.ashbyhq.com/pragmatike/x', savedAt: '2026-11-20T17:00:00Z' } as JobListing;
// Pragmatike's real sequence: an invite to book, the calendar invite, a reminder; the first task was done before the second email came.
const updates = [
  update('u1', '2026-11-26T10:59:00Z', { stage: 'interview', interviewRound: 'intro call', gmailMessageId: 'g1' }),
  update('u2', '2026-11-27T05:05:00Z', { stage: 'interview', interviewRound: 'Intro Chat (Recruiter)', gmailMessageId: 'g2' }),
  update('u3', '2026-11-30T13:31:00Z', { stage: 'interview', interviewRound: 'Interview w/ Francesca (TAM)', gmailMessageId: 'g3' }),
];
const app = {
  listingId: 'pk', submittedAt: '2026-11-24T03:21:00Z', employerStage: 'interview', employerUpdates: updates,
  interviewTask: { taskId: 'screen', createdAt: '2026-11-27T05:15:12Z', gmailMessageId: 'g2' },
} as JobApplicationRecord;
const milestone = { id: 'm1', kind: 'interview-scheduled' as const, occurredAt: '2026-12-01T13:30:00Z', createdAt: '2026-11-27T05:16:14Z', source: 'manual' as const, note: 'Intro call' };
const linked = 'Notes. [open in Agentic Journal](</jobs?application=pk>)';
const open = [{ id: 'screen', text: 'Pragmatike intro chat (recruiter)', notesMarkdown: linked, dueDate: '2026-12-01', dueTimeStart: '08:30', dueTimeEnd: '08:50' }];
const done = {
  book: { id: 'book', text: 'Schedule Pragmatike intro call', notesMarkdown: linked, completed: true, completedAt: '2026-11-27T05:06:00Z' },
  other: { id: 'other', text: 'Read about Pragmatike interview styles', completed: true, completedAt: '2026-11-28T05:06:00Z' },
};

test('a thread id names its listing, and no task or experiment id is taken for one', async () => {
  const { jobThreadId, listingIdOf, atThreadStage } = await import('../src/lib/interviews/thread.ts');
  assert.equal(jobThreadId('pk'), 'job-pk');
  assert.equal(listingIdOf('job-pk'), 'pk');
  assert.equal(listingIdOf('48ea4f9a-5cbc-44b0-a559-7633692a36cb'), null);
  assert.equal(listingIdOf('exp-12'), null);
  assert.equal(listingIdOf('job-'), null);
  assert.equal(atThreadStage({ employerStage: 'interview' }), true);
  assert.equal(atThreadStage({ employerStage: 'assessment' }), false);
  assert.equal(atThreadStage(undefined), false);
});

test('a task is a step by a stored tie or a link in its notes, never by naming the company', async () => {
  const { stepIndex, storedSteps } = await import('../src/lib/interviews/thread.ts');
  const index = stepIndex({ pk: app }, [...open, ...Object.values(done)], { '2026-27/pragmatike': 'pk' });
  assert.deepEqual([...index], [['screen', 'pk'], ['book', 'pk']]);
  assert.equal(stepIndex({ pk: app }, [{ id: 'page', notesMarkdown: 'see /jobs/interviews?process=2026-27/pragmatike' }], { '2026-27/pragmatike': 'pk' }).get('page'), 'pk');
  // The application's current pointers count as stored steps, once each.
  const withList = { ...app, stepTasks: [{ taskId: 'book', kind: 'interview' as const, createdAt: '2026-11-26T11:00:00Z' }, { taskId: 'screen', kind: 'interview' as const, createdAt: '2026-11-27T05:15:12Z' }] };
  assert.deepEqual(storedSteps(withList).map((step) => step.taskId), ['book', 'screen']);
  assert.deepEqual(storedSteps(app).map((step) => [step.taskId, step.gmailMessageId]), [['screen', 'g2']]);
});

test('the thread lists its steps oldest first, each with its round, and its progress as parts', async () => {
  const { jobsProcess } = await import('../src/lib/interviews/view.ts');
  const { EMPTY_INDEX } = await import('../src/lib/interviews/store.ts');
  const { buildThread } = await import('../src/lib/interviews/thread.ts');
  const now = Date.parse('2026-12-01T16:00:00Z');
  const process = jobsProcess(listing, app, [milestone], undefined, structuredClone(EMPTY_INDEX), now, { open, done });
  const progress = ['## Progress', '- **Next:** Schedule Round 1 with HUD', '- **Waiting on:** Francesca Tommolini', '- Dec 1: Saved the transcript to the casebook'].join('\n');
  const thread = buildThread({ process, application: app, stored: { adoptedAt: '2026-12-01T17:00:00Z', progress }, listTypes: { screen: 'have-to-do' } });
  assert.equal(thread.id, 'job-pk');
  assert.equal(thread.stageLabel, 'Interviewing');
  assert.equal(thread.open, true);
  assert.equal(thread.casebookHref, '/jobs/interviews?process=listing%3Apk');
  // The three emails are one round, booked for Dec 1; both tasks belong to it and the open one is its step.
  assert.deepEqual(thread.rounds.map((round) => [round.id, round.stepTaskId]), [['int-u1', 'screen']]);
  assert.deepEqual(thread.steps.map((step) => [step.taskId, step.open, step.kind, step.roundId, step.listType]), [
    ['book', false, 'interview', undefined, undefined],
    ['screen', true, 'interview', 'int-u1', 'have-to-do'],
  ]);
  assert.equal(thread.steps[1].dueTime, '08:30–08:50');
  assert.deepEqual(thread.progress, { next: 'Schedule Round 1 with HUD', waitingOn: 'Francesca Tommolini', log: ['Dec 1: Saved the transcript to the casebook'] });
  assert.equal(thread.adoptedAt, '2026-12-01T17:00:00Z');
});

test('progress outside its section is not read as progress', async () => {
  const { parseProgress } = await import('../src/lib/interviews/thread.ts');
  assert.deepEqual(parseProgress('Interview invite.\n- a bullet\n\n## Progress\n- **Next:**\n- Nov 3: did it\n\n## Other\n- not this'), { log: ['Nov 3: did it'] });
  assert.deepEqual(parseProgress(undefined), { log: [] });
});

test('progress for an adopted thread is kept beside the casebook, and a thread that is not adopted takes none', async () => {
  const { recordTaskProgress } = await import('../src/app/api/tasks/progress/record.ts');
  const { mutateThreads, readThreads, adoptedListingOf } = await import('../src/app/api/jobs/thread/store.ts');
  assert.equal(recordTaskProgress('job-pk', { did: 'Too early' }), null);
  mutateThreads((threads) => { threads.pk = { adoptedAt: '2026-12-01T17:00:00Z', steps: ['screen'] }; });
  const written = recordTaskProgress('job-pk', { did: 'Saved the transcript', next: 'Round 1', waitingOn: 'Francesca' });
  assert.match(written!.notesMarkdown, /^## Progress\n- \*\*Next:\*\* Round 1\n- \*\*Waiting on:\*\* Francesca\n- \w+ \d+: Saved the transcript$/);
  assert.equal(readThreads().pk.progress, written!.notesMarkdown);
  assert.equal(adoptedListingOf('screen'), 'pk');
  assert.equal(adoptedListingOf('book'), null);
});
