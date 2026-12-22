import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

// The Dec 8 2026 case. In a job's workspace chat he said "i booked these times on the link, mark that task step
// complete", and OpenClaw posted its progress with the job's thread id and "happened" naming the step, as its
// instructions say. The Journal must ask him whether the step took place, keep that question through the next
// progress post on the same wait, and on his yes complete the step at the time it ended while the job keeps
// waiting on the recruiter. Everything runs on a temp data dir, through the routes the chat and the home page use.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-job-thread-happened-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
const jobsDir = path.join(root, 'jobs');
process.env.BACKEND_DATA_DIR = backend;
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = path.join(root, 'resumes');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.OPENCLAW_COMPASS_DIR = path.join(root, 'no-compass');
process.env.BRIEF_AGENT_DISABLED = '1';

const LISTING = '5f5fad50-3fd3-44e2-95d7-8ad11713d983';
const JOB = `job-${LISTING}`;
const STEP = 'd79a6b8a-57d4-44a7-b20b-fee1207ae284';
const OTHER = 'other-task-0000-4000-8000-000000000003';
const WAIT = 'Edsel Tan (edsel.tan@spacex.com) to confirm and schedule the 30-minute recruiter screen';
const ENDED = '2026-12-08T12:13:00-05:00';
const first = (taskId: string) => ({
  taskId, did: 'Adamya booked his 30-minute recruiter screen times on the Greenhouse availability link.',
  next: 'Record the confirmed interview time once Edsel Tan sends the calendar invite.', waitingOn: WAIT,
  happened: { taskId: STEP, at: ENDED },
});
const followUp = { taskId: JOB, did: 'Checked the Greenhouse page: the times are saved.', next: 'Record the confirmed time when the invite comes.', waitingOn: WAIT };

const writeJson = (file: string, data: unknown) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 2)); };

function writeCase(): void {
  rmSync(root, { recursive: true, force: true });
  writeJson(path.join(jobsDir, 'listings.json'), { schemaVersion: 2, listings: [{
    id: LISTING, company: 'SpaceX', positionTitle: 'Full Stack Software Engineer - Components', location: 'Hawthorne, CA', salary: 'not listed',
    link: 'https://jobs.example/spacex', savedAt: '2026-11-20T17:00:00Z',
  }] });
  writeJson(path.join(jobsDir, 'applications.json'), { schemaVersion: 3, applications: { [LISTING]: {
    listingId: LISTING, status: 'submitted', resumeVariant: 'swe', attemptCount: 1, statusHistory: [], questions: [],
    createdAt: '2026-11-24T03:00:00Z', updatedAt: '2026-12-07T23:00:00Z', submittedAt: '2026-11-24T03:21:00Z', employerStage: 'interview',
    employerUpdates: [{ id: 'u1', source: 'email', stage: 'interview', receivedAt: '2026-12-07T22:50:00Z', appliedAt: '2026-12-07T22:50:00Z', gmailMessageId: 'g1', interviewRound: 'Recruiter screen' }],
    interviewTask: { taskId: STEP, createdAt: '2026-12-07T23:00:00Z', gmailMessageId: 'g1' },
  } } });
  writeJson(path.join(jobsDir, 'threads.json'), { _comment: '', version: 1, threads: { [LISTING]: { adoptedAt: '2026-12-07T23:01:44.050Z', steps: [STEP] } } });
  writeJson(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [
    { id: STEP, text: 'Schedule SpaceX recruiter screen (Full Stack Software Engineer - Components)', dueDate: '2026-12-09', notesMarkdown: 'Interview invite from **SpaceX**.' },
    { id: OTHER, text: 'Write the CS 440 project report', dueDate: '2026-12-10' },
  ] });
  writeJson(path.join(tasksDir, 'want-to-do.json'), { _comment: '', tasks: [] });
  // As on production before the chat: OpenClaw has no work record for the job yet.
  writeJson(path.join(tasksDir, 'task-work.json'), { _comment: '', version: 1, meta: { sweepEnabled: false, sweepCap: 8, sweepClaims: { date: '', count: 0 } }, sort: {}, sortFailures: {}, records: {} });
}

type Route = { POST: (r: NextRequest) => Promise<Response> };
const post = async (route: Route, body: unknown) => {
  const res = await route.POST(new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};

describe('a job chat says a step took place (the home page and the routes)', () => {
  let progressRoute: Route;
  let answerRoute: Route;
  let workRoute: typeof import('../src/app/api/tasks/work/route');
  let store: typeof import('../src/app/api/tasks/work/store');
  let sunrise: typeof import('../src/app/api/tasks/sunrise/load');
  let refs: typeof import('../src/app/api/tasks/brief/build');
  let completed: typeof import('../src/app/api/tasks/today/today-store-utils');

  before(async () => {
    progressRoute = await import('../src/app/api/tasks/progress/route');
    answerRoute = await import('../src/app/api/tasks/work/answer/route');
    workRoute = await import('../src/app/api/tasks/work/route');
    store = await import('../src/app/api/tasks/work/store');
    sunrise = await import('../src/app/api/tasks/sunrise/load');
    refs = await import('../src/app/api/tasks/brief/build');
    completed = await import('../src/app/api/tasks/today/today-store-utils');
  });
  beforeEach(writeCase);

  /** What the home page's OpenClaw tray reads. */
  const tray = async () => (await workRoute.GET(new NextRequest('http://localhost/api/tasks/work')).then((r) => r.json())).data as {
    needsYou: { taskId: string; items: { id: string; kind: string; text: string; step?: { taskId: string; completedAt: string } }[] }[];
  };

  async function askedAndKept(taskId: string): Promise<string> {
    const said = await post(progressRoute, first(taskId));
    assert.equal(said.status, 200, JSON.stringify(said.body));
    assert.match(said.body.data.asked ?? '', /^Schedule SpaceX recruiter screen .* took place: Dec 8, 12:13 PM\.$/);

    // One "took place" question, on the job, and the tray on the home page shows it waiting on him.
    let record = store.readTaskWorkRecord(JOB)!;
    assert.equal(record.status, 'needs-you');
    const pending = record.items.filter((i) => i.status === 'pending');
    assert.equal(pending.length, 1);
    assert.deepEqual(pending[0].step, { taskId: STEP, completedAt: '2026-12-08T17:13:00.000Z', waitingOn: WAIT });
    assert.equal(record.waiting?.on, WAIT, 'the wait on the recruiter is kept beside the question');
    assert.notEqual(record.waiting?.partDone, true, 'the job as a whole is not "his part done"');
    const since = record.waiting!.since;
    let view = await tray();
    assert.deepEqual(view.needsYou.map((g) => [g.taskId, g.items.map((i) => i.id)]), [[JOB, [pending[0].id]]]);
    // The step is still on the sky until he answers.
    assert.ok(sunrise.loadSunrise(new Date()).forms[STEP]);

    // Eleven minutes later OpenClaw posts again on the same wait, without "happened".
    const again = await post(progressRoute, followUp);
    assert.equal(again.status, 200);
    assert.equal(again.body.data.asked, null, 'nothing new was asked, and the answer says so');
    record = store.readTaskWorkRecord(JOB)!;
    assert.equal(record.status, 'needs-you', 'the question still waits on him');
    assert.deepEqual(record.items.filter((i) => i.status === 'pending').map((i) => i.id), [pending[0].id]);
    assert.equal(record.waiting?.since, since, 'the same wait keeps its clock');
    view = await tray();
    assert.deepEqual(view.needsYou.map((g) => g.items.map((i) => i.id)), [[pending[0].id]]);
    return pending[0].id;
  }

  async function yesCompletesTheStep(itemId: string): Promise<void> {
    // His yes, as the tray sends it.
    const yes = await post(answerRoute, { taskId: JOB, itemId, decision: 'approve' });
    assert.equal(yes.status, 200, JSON.stringify(yes.body));
    assert.equal(yes.body.data.receipt?.completedAt, '2026-12-08T17:13:00.000Z');
    const done = completed.readCompletedTaskIndex().tasks[STEP];
    assert.ok(done, 'the step is completed');
    assert.equal(done.completedAt, '2026-12-08T17:13:00.000Z', 'at 12:13 PM ET, when it ended');
    assert.ok(!refs.openTaskRefs().some((ref) => ref.task.id === STEP), 'no longer an open task');
    const sky = sunrise.loadSunrise(new Date());
    assert.equal(sky.forms[STEP], undefined, 'no longer a form on the sky');
    for (const list of [sky.horizon.items, sky.horizon.holds, sky.horizon.further, sky.horizon.waiting]) assert.ok(!list.some((item) => item.id === STEP));
    assert.ok(sky.forms[OTHER], 'the task beside it is untouched');
    // The job keeps waiting on the recruiter, and nothing is left for him in the tray.
    const record = store.readTaskWorkRecord(JOB)!;
    assert.equal(record.status, 'waiting');
    assert.equal(record.waiting?.on, WAIT);
    assert.deepEqual((await tray()).needsYou, []);
  }

  test('posted with the job thread id, as the chat is told to: he is asked, the repeat keeps it, his yes completes the step', async () => {
    await yesCompletesTheStep(await askedAndKept(JOB));
  });

  test('posted with the step id: the same end state', async () => {
    await yesCompletesTheStep(await askedAndKept(STEP));
  });

  test('a step that cannot be told apart is a 400 that names the open steps, and nothing is said to be asked', async () => {
    const res = await post(progressRoute, { ...first(JOB), happened: { taskId: OTHER, at: ENDED } });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Adamya was not asked/);
    assert.match(res.body.error, new RegExp(`${STEP} \\(Schedule SpaceX recruiter screen`));
    assert.equal(store.readTaskWorkRecord(JOB)?.items.filter((i) => i.status === 'pending').length ?? 0, 0);
  });

  test('a different party starts a new wait; the same party said again keeps its clock', async () => {
    const { noteChatProgress } = await import('../src/app/api/tasks/work/actions');
    const t0 = new Date('2026-12-08T17:20:00Z');
    noteChatProgress(JOB, WAIT, t0, true, STEP);
    noteChatProgress(JOB, WAIT, new Date(t0.getTime() + 11 * 60_000));
    let waiting = store.readTaskWorkRecord(JOB)!.waiting!;
    assert.equal(waiting.since, t0.toISOString());
    assert.equal(waiting.partDone, true, 'what the earlier post said holds');
    assert.equal(waiting.step, STEP);
    noteChatProgress(JOB, 'SpaceX recruiting coordinator', new Date(t0.getTime() + 20 * 60_000));
    waiting = store.readTaskWorkRecord(JOB)!.waiting!;
    assert.equal(waiting.since, new Date(t0.getTime() + 20 * 60_000).toISOString());
    assert.equal(waiting.partDone, undefined);
    assert.equal(waiting.step, undefined);
  });
});
