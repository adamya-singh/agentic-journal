import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// A meeting's time passed with its step still open: he is asked once whether it took place. And a wait that a run sets
// is still there after the run rests. Everything runs on a temp data dir.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-took-place-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
const jobsDir = path.join(root, 'jobs');
Object.assign(process.env, {
  BACKEND_DATA_DIR: backend, JOB_APPLICATION_JOBS_DIR: jobsDir, JOB_APPLICATION_RESUME_DIR: path.join(root, 'resumes'),
  OPENCLAW_CLI_PATH: path.join(root, 'missing-openclaw-cli.mjs'), OPENCLAW_COMPASS_DIR: path.join(root, 'no-compass'), BRIEF_AGENT_DISABLED: '1',
});
after(() => rmSync(root, { recursive: true, force: true }));

const write = (file: string, data: unknown) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 2)); };
const JOB = 'job-pk';
type Fields = { dueDate?: string; dueTimeStart?: string; dueTimeEnd?: string };
const setStep = (fields: Fields = {}, text = 'Attend Pragmatike intro chat') => write(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [
  { id: 'screen', text, dueDate: '2026-12-01', dueTimeStart: '08:30', dueTimeEnd: '08:50', ...fields },
] });
const finishStep = () => {
  write(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [] });
  write(path.join(tasksDir, 'completed-index.json'), { schemaVersion: 1, tasks: { screen: { id: 'screen', text: 'x', completed: true, completedAt: '2026-12-01T13:50:00.000Z', sourceDate: '2026-12-01', dueDate: '2026-12-01' } } });
};
/** An instant on Dec 1 2026, New York. */
const at = (clock: string) => new Date(`2026-12-01T${clock}:00-05:00`);

beforeEach(() => {
  rmSync(tasksDir, { recursive: true, force: true });
  rmSync(jobsDir, { recursive: true, force: true });
  write(path.join(jobsDir, 'listings.json'), { schemaVersion: 2, listings: [{ id: 'pk', company: 'Pragmatike', positionTitle: 'Research Engineer', location: 'Remote', salary: 'not listed', link: 'https://jobs.example/pk', savedAt: '2026-11-20T17:00:00Z' }] });
  write(path.join(jobsDir, 'applications.json'), { schemaVersion: 3, applications: { pk: {
    listingId: 'pk', status: 'submitted', resumeVariant: 'mle', attemptCount: 1, statusHistory: [], questions: [], createdAt: '2026-11-24T03:00:00Z', updatedAt: '2026-11-27T05:15:12Z',
    submittedAt: '2026-11-24T03:21:00Z', employerStage: 'interview', employerUpdates: [],
    stepTasks: [{ taskId: 'screen', kind: 'interview', createdAt: '2026-11-27T05:15:12Z', meeting: true }],
  } } });
  write(path.join(jobsDir, 'finished-steps.json'), { version: 1, since: at('06:00').toISOString(), before: [], steps: {} });
  write(path.join(tasksDir, 'want-to-do.json'), { _comment: '', tasks: [] });
  setStep();
});

async function world() {
  const { mutateThreads } = await import('../src/app/api/jobs/thread/store.ts');
  const { readTaskWorkFile } = await import('../src/app/api/tasks/work/store.ts');
  const { askPassedMeetings } = await import('../src/app/api/jobs/thread/took-place.ts');
  const actions = await import('../src/app/api/tasks/work/actions.ts');
  mutateThreads((threads) => { threads.pk = { adoptedAt: '2026-12-01T00:00:00Z', steps: ['screen'] }; });
  const record = () => readTaskWorkFile().records[JOB];
  return { actions, record, pass: (clock: string) => askPassedMeetings(at(clock)), asked: () => record()?.items.filter((i) => i.status === 'pending').map((i) => i.text) ?? [] };
}

test('asked half an hour after its end, once, and not again after his no', async () => {
  const { actions, record, pass, asked } = await world();
  pass('09:19');
  assert.deepEqual(asked(), []);
  pass('09:20');
  assert.deepEqual(asked(), ['Did this take place? Nothing was saved from it. “Attend Pragmatike intro chat” was booked until Tue, Dec 1, 8:50 AM.']);
  assert.deepEqual([record().status, record().grant, record().handedAt], ['needs-you', 'prepare', undefined]);
  pass('09:25');
  assert.equal(asked().length, 1);
  actions.answerTaskWork({ taskId: JOB, itemId: record().items[0].id, decision: 'decline' }, at('09:30'));
  pass('10:00');
  assert.deepEqual(asked(), []);
});

test('a note saved while the meeting is on asks nothing yet; one saved once it is over asks at once', async () => {
  const { pass, asked } = await world();
  const { noteStep } = await import('../src/app/api/jobs/interviews/note-step.ts');
  const { mutateInterviews, readInterviews } = await import('../src/lib/interviews/store.ts');
  const { saveNote } = await import('../src/lib/interviews/actions.ts');
  const read = (file: string) => JSON.parse(readFileSync(path.join(jobsDir, file), 'utf-8'));
  const source = { listings: read('listings.json').listings, applications: read('applications.json').applications };
  const note = await mutateInterviews((index) => saveNote(index, { key: 'listing:pk', title: 'Notes so far', kind: 'notes', round: 'after', body: 'They use Rust.', date: at('08:40').toISOString() }, source));
  const saved = async (clock: string) => (await noteStep(readInterviews().processes[0].id, note.id, {}, at(clock)))!;
  const during = await saved('08:40');
  assert.deepEqual([asked(), during.asked, during.finished], [[], false, false]);
  assert.match(during.said, /still open\. Its booked time is not over; if it is still open after that, Adamya is asked/);
  pass('08:50');
  assert.deepEqual(asked(), []);
  assert.equal((await saved('08:50')).asked, true);
  pass('09:20');
  assert.deepEqual(asked(), ['Did this take place? Notes were saved. “Attend Pragmatike intro chat” was booked until Tue, Dec 1, 8:50 AM.']);
});

test('a meeting with no end time is taken to last an hour', async () => {
  setStep({ dueTimeEnd: undefined });
  const { pass, asked } = await world();
  pass('09:59');
  assert.equal(asked().length, 0);
  pass('10:00');
  assert.equal(asked().length, 1);
});

test('nothing is asked of a meeting that ended before the first pass, of a job he took back, or while a run is on it', async () => {
  const { actions, pass, asked } = await world();
  write(path.join(jobsDir, 'finished-steps.json'), { version: 1, since: at('08:50').toISOString(), before: [], steps: {} });
  pass('09:30');
  assert.deepEqual(asked(), []);
  write(path.join(jobsDir, 'finished-steps.json'), { version: 1, since: at('06:00').toISOString(), before: [], steps: {} });
  actions.handTaskWork(JOB, true, at('09:00'));
  const run = actions.claimTaskWork(at('09:15'))!;
  pass('09:30');
  assert.deepEqual(asked(), []);
  actions.updateTaskWork({ action: 'rest', taskId: JOB, token: run.lease.token, why: 'nothing to do' }, at('09:31'));
  actions.handTaskWork(JOB, false, at('09:32'));
  pass('09:35');
  assert.deepEqual(asked(), []);
});

test('moved to a later time, the question goes, and the new time is asked about once it passed', async () => {
  const { pass, asked } = await world();
  pass('09:20');
  setStep({ dueTimeStart: '14:00', dueTimeEnd: '14:30' });
  pass('09:25');
  assert.deepEqual(asked(), []);
  pass('15:00');
  assert.match(asked()[0], /booked until Tue, Dec 1, 2:30 PM/);
});

test('a step finished without the question being answered takes the question with it', async () => {
  const { pass, asked } = await world();
  pass('09:20');
  finishStep();
  pass('09:25');
  assert.deepEqual(asked(), []);
});

test('no overdue check while the question is open', async () => {
  const { pass } = await world();
  const late = await import('../src/app/api/tasks/late-check/run.ts');
  assert.deepEqual(late.overdueTasks(at('09:20')).map((t) => t.task.id), ['screen']);
  pass('09:20');
  assert.deepEqual(late.overdueTasks(at('09:20')), []);
  const started = late.startLateCheck('screen', { auto: false }, at('09:21'));
  assert.ok(!started.ok && /already asks you/.test(started.error));
});

test('a run that set a wait and rests leaves the job waiting; a wait from before the run ends with it', async () => {
  const { actions, record } = await world();
  actions.handTaskWork(JOB, true, at('07:00'));
  let run = actions.claimTaskWork(at('07:01'))!;
  actions.setWait(JOB, 'Priya Raman, for the coding link', at('07:02'), false);
  actions.updateTaskWork({ action: 'rest', taskId: JOB, token: run.lease.token, why: 'nothing more' }, at('07:03'));
  assert.deepEqual([record().status, record().waiting?.on], ['waiting', 'Priya Raman, for the coding link']);
  const later = new Date(Date.parse(record().waiting!.checkAfter) + 60_000);
  run = actions.claimTaskWork(later)!;
  assert.equal(run.reason, 'reply-check');
  actions.updateTaskWork({ action: 'rest', taskId: JOB, token: run.lease.token, why: 'it is settled' }, later);
  assert.deepEqual([record().status, record().waiting], ['resting', undefined]);
});

test('a finished assessment does not send a run to find out what follows; another step does', async () => {
  const { settleFinishedSteps } = await import('../src/app/api/jobs/thread/finished.ts');
  const { record } = await world();
  const file = path.join(jobsDir, 'applications.json');
  const kind = (value: string) => { const store = JSON.parse(readFileSync(file, 'utf-8')); store.applications.pk.stepTasks[0].kind = value; write(file, store); };
  kind('assessment');
  finishStep();
  assert.deepEqual(settleFinishedSteps(at('09:00')), []);
  assert.equal(record(), undefined);
  write(path.join(jobsDir, 'finished-steps.json'), { version: 1, since: at('06:00').toISOString(), before: [], steps: {} });
  kind('interview');
  assert.deepEqual(settleFinishedSteps(at('09:00')), ['screen']);
});
