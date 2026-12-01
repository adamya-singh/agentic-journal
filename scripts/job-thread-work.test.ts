import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// A job takes over its step's chats and waiting state, a chat says the step took place, and Adamya's yes is the
// only thing that completes it. Everything runs on a temp data dir.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-job-thread-work-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
const jobsDir = path.join(root, 'jobs');
process.env.BACKEND_DATA_DIR = backend;
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = path.join(root, 'resumes');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.OPENCLAW_COMPASS_DIR = path.join(root, 'no-compass');
process.env.BRIEF_AGENT_DISABLED = '1';
after(() => rmSync(root, { recursive: true, force: true }));

const write = (file: string, data: unknown) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`); };
const read = <T>(file: string) => JSON.parse(readFileSync(file, 'utf-8')) as T;
const JOB = 'job-pk';
const linked = 'Interview invite. [open in Agentic Journal](</jobs?application=pk>)\n\n## Progress\n- **Next:** Schedule Round 1 with HUD\n- **Waiting on:** Francesca\n- Dec 1: Saved the transcript to the casebook';

before(() => {
  write(path.join(jobsDir, 'listings.json'), { schemaVersion: 2, listings: [{ id: 'pk', company: 'Pragmatike', positionTitle: 'Research Engineer', location: 'Remote', salary: 'not listed', link: 'https://jobs.example/pk', savedAt: '2026-11-20T17:00:00Z' }] });
  write(path.join(jobsDir, 'applications.json'), { schemaVersion: 3, applications: { pk: {
    listingId: 'pk', status: 'submitted', resumeVariant: 'mle', attemptCount: 1, statusHistory: [], questions: [], createdAt: '2026-11-24T03:00:00Z', updatedAt: '2026-11-27T05:15:12Z',
    submittedAt: '2026-11-24T03:21:00Z', employerStage: 'interview',
    employerUpdates: [{ id: 'u1', source: 'email', stage: 'interview', receivedAt: '2026-11-27T05:05:00Z', appliedAt: '2026-11-27T05:05:00Z', gmailMessageId: 'g1', interviewRound: 'Intro chat' }],
    interviewTask: { taskId: 'screen', createdAt: '2026-11-27T05:15:12Z', gmailMessageId: 'g1' },
  } } });
  write(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [
    { id: 'screen', text: 'Pragmatike intro chat (recruiter)', notesMarkdown: linked, dueDate: '2026-12-01', dueTimeStart: '08:30', dueTimeEnd: '08:50' },
    { id: 'other', text: 'Email the professor' },
  ] });
  write(path.join(tasksDir, 'want-to-do.json'), { _comment: '', tasks: [] });
  write(path.join(tasksDir, 'brief-chats.json'), { schemaVersion: 2, threads: { screen: [{
    id: 't1', taskId: 'screen', title: 'what should I do about this role', sessionKey: 'agent:main:journal-chat-screen-1', pendingSince: null, error: null,
    createdAt: '2026-12-01T15:00:00Z', updatedAt: '2026-12-01T15:10:00Z', seenAt: '2026-12-01T15:10:00Z', touchedAt: '2026-12-01T15:10:00Z', workSeen: 3,
    about: { kind: 'work', label: 'Recruiter screen prep' },
    messages: [{ role: 'you', text: 'what should I do about this role', at: '2026-12-01T15:00:00Z' }, { role: 'openclaw', text: 'Keep interviewing.', at: '2026-12-01T15:10:00Z' }],
  }] } });
  write(path.join(tasksDir, 'task-work.json'), { version: 1, meta: { sweepEnabled: false, sweepCap: 8, sweepClaims: { date: '', count: 0 } }, sort: {}, sortFailures: {}, records: { screen: {
    status: 'waiting', reason: 'handed', grant: 'act-with-approval', items: [], failures: 0, updatedAt: '2026-12-01T15:17:36Z', handedAt: '2026-12-01T15:17:36Z',
    history: [], waiting: { on: 'Francesca Tommolini, since Dec 1, 2026', since: '2026-12-01T15:17:36Z', checks: 0, checkAfter: '2026-12-02T15:17:36Z' },
  } } });
});

const NOW = new Date('2026-12-01T16:00:00Z');

test('a dry run says what would move and changes nothing; adopting moves the chats, the progress and the wait to the job', async () => {
  const { adoptThread } = await import('../src/app/api/jobs/thread/adopt.ts');
  const { readThreads, adoptedListingOf } = await import('../src/app/api/jobs/thread/store.ts');
  const { readTaskWorkFile } = await import('../src/app/api/tasks/work/store.ts');
  const actions = await import('../src/app/api/tasks/work/actions.ts');

  const plan = adoptThread('pk', true, NOW);
  assert.equal(plan.alreadyAdopted, false);
  assert.deepEqual(plan.steps.map((s) => [s.taskId, s.open, s.chats, s.work]), [['screen', true, 1, 'waiting, waiting on Francesca Tommolini, since Dec 1, 2026']]);
  assert.match(plan.progress!, /^## Progress\n- \*\*Next:\*\* Schedule Round 1 with HUD/);
  assert.deepEqual(readThreads(), {});
  assert.equal(actions.workId('screen'), 'screen');
  assert.ok(readTaskWorkFile().records.screen, 'the dry run left the record with the step');

  adoptThread('pk', false, NOW);
  assert.equal(adoptedListingOf('screen'), 'pk');
  assert.equal(readThreads().pk.progress, plan.progress);
  const chats = read<{ threads: Record<string, { taskId: string; workSeen?: number; about: { step?: string } }[]> }>(path.join(tasksDir, 'brief-chats.json')).threads;
  assert.equal(chats.screen, undefined);
  assert.deepEqual(chats[JOB].map((c) => [c.taskId, c.workSeen, c.about.step]), [[JOB, undefined, 'screen']]);
  const records = readTaskWorkFile().records;
  assert.equal(records.screen, undefined);
  assert.equal(records[JOB].status, 'waiting');
  assert.equal(records[JOB].waiting!.on, 'Francesca Tommolini', 'the party is kept without its own "since"');
  assert.equal(adoptThread('pk', false, NOW).alreadyAdopted, true);

  // From here the step's id leads to the job, and the step is never worked on by itself.
  assert.equal(actions.workId('screen'), JOB);
  assert.equal(actions.workId('other'), 'other');
  const { refs } = actions.openTasks();
  assert.deepEqual(refs.map((r) => [r.taskId, !!r.thread]), [['other', false], [JOB, true]]);
  assert.equal(actions.taskWorkView('screen', NOW).record?.status, 'waiting');
  // The five-minute reconcile keeps the job's record: its thread is still going.
  assert.deepEqual(actions.reconcileTaskWork(NOW).pruned, []);
  assert.ok(readTaskWorkFile().records[JOB]);
});

test('a chat saying the step took place only asks; his yes sends the job back to waiting, and nothing is completed by the thread', async () => {
  const { proposeHappened, stepEndedAt } = await import('../src/app/api/jobs/thread/happened.ts');
  const actions = await import('../src/app/api/tasks/work/actions.ts');
  const { readTaskWorkFile } = await import('../src/app/api/tasks/work/store.ts');

  // The time it ended: the end of its time range, a time said wins, and never the future.
  const task = { dueDate: '2026-12-01', dueTimeStart: '08:30', dueTimeEnd: '08:50' };
  assert.equal(stepEndedAt(task, undefined, NOW).getTime(), new Date('2026-12-01T08:50:00').getTime());
  assert.equal(stepEndedAt(task, '2026-12-01T13:55:00Z', NOW).toISOString(), '2026-12-01T13:55:00.000Z');
  assert.equal(stepEndedAt({ dueDate: '2026-12-03', dueTimeStart: '09:00' }, undefined, NOW).getTime(), NOW.getTime());
  assert.equal(stepEndedAt({}, undefined, NOW).getTime(), NOW.getTime());

  // From the job's own chat the step has to be named when it cannot be told; here there is one open step.
  const asked = proposeHappened({ asked: JOB, threadId: JOB, happened: {} }, NOW);
  assert.ok(asked.ok);
  const again = proposeHappened({ asked: 'screen', threadId: JOB, happened: { at: '2026-12-01T13:50:00Z' } }, NOW);
  assert.ok(again.ok && again.itemId === (asked.ok && asked.itemId), 'said twice, it is one question with the newer time');
  const wrong = proposeHappened({ asked: JOB, threadId: JOB, happened: { taskId: 'other' } }, NOW);
  assert.ok(!wrong.ok && /screen \(Pragmatike intro chat/.test(wrong.error));

  let record = readTaskWorkFile().records[JOB];
  assert.equal(record.status, 'needs-you');
  const item = record.items.find((i) => i.status === 'pending')!;
  assert.deepEqual(item.step, { taskId: 'screen', completedAt: '2026-12-01T13:50:00.000Z' });
  assert.equal(item.kind, 'done');
  assert.match(item.text, /^Pragmatike intro chat \(recruiter\) took place: Dec 1, 8:50 AM\.$/);

  // Answered through the step's id, as an old page would: it reaches the job's record.
  const out = actions.answerTaskWork({ taskId: 'screen', itemId: item.id, decision: 'approve' }, NOW);
  assert.equal(out.completeRequested, false, 'the pane must not complete anything: the route completes the step');
  record = readTaskWorkFile().records[JOB];
  assert.equal(record.status, 'waiting');
  assert.equal(record.waiting!.on, 'Francesca Tommolini');
});

test('the employer writing ends the wait, and a job with an outcome is no longer worked on', async () => {
  const actions = await import('../src/app/api/tasks/work/actions.ts');
  const { readTaskWorkFile } = await import('../src/app/api/tasks/work/store.ts');
  assert.equal(actions.clearThreadWait(JOB, 'the employer wrote', NOW), true);
  assert.equal(readTaskWorkFile().records[JOB].status, 'resting');
  assert.equal(actions.clearThreadWait(JOB, 'the employer wrote', NOW), false);

  const file = path.join(jobsDir, 'applications.json');
  const data = read<{ applications: Record<string, { employerStage: string }> }>(file);
  data.applications.pk.employerStage = 'rejected';
  write(file, data);
  // The step left open on it is an ordinary task again, and the job's record goes at the next reconcile.
  assert.equal(actions.workId('screen'), 'screen');
  assert.deepEqual(actions.openTasks().refs.map((r) => r.taskId), ['screen', 'other']);
  assert.deepEqual(actions.reconcileTaskWork(NOW).pruned, [JOB]);
});
