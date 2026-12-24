import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

// The Dec 11 2026 Oracle case. The employer invited him to a pre-screen, which made one task: "Schedule Oracle
// pre-screen", due the day after. He booked Mon Dec 14 11:00-11:30 AM New York on Dec 11. Booking it must finish the
// booking step at the time it was booked and make "Attend…" a real task at that time, with the round's time on the
// Jobs overview, and never record "interview completed" for the booking. Everything runs on a temp data dir.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-job-thread-advance-'));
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

const LISTING = 'oracle-se';
const JOB = `job-${LISTING}`;
const BOOK = 'book-oracle-prescreen';
const OTHER = 'other-task';
const WAIT = 'Oracle recruiting to send the calendar invite';
const BOOKED_AT = '2026-12-11T19:31:00-05:00';
const NEXT = { text: 'Attend Oracle pre-screen (Software Engineer)', dueDate: '2026-12-14', dueTimeStart: '11:00', dueTimeEnd: '11:30', kind: 'interview' as const };
const MEETING_UTC = '2026-12-14T16:00:00.000Z';
const USER_NOTE = 'My own note: ask about the team.';

const writeJson = (file: string, data: unknown) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 2)); };
const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf-8')) as T;

type Step = { taskId: string; kind: string; createdAt: string; gmailMessageId?: string; meeting?: boolean };
interface Fixture {
  /** The open interview task of the job (the booking step by default). */
  interviewTask?: Record<string, unknown> | null;
  stepTasks?: Step[];
  updates?: Record<string, unknown>[];
  record?: Record<string, unknown>;
}

const invite = { id: 'u1', source: 'email', stage: 'interview', receivedAt: '2026-12-09T15:00:00Z', appliedAt: '2026-12-09T15:00:00Z', gmailMessageId: 'g1', interviewRound: 'Pre-screen', subject: 'Oracle: schedule your pre-screen', from: 'Oracle Recruiting <recruiting@oracle.com>' };
const bookingTask = {
  id: BOOK, text: 'Schedule Oracle pre-screen (Software Engineer)', dueDate: '2026-12-10',
  notesMarkdown: `Interview invite from **Oracle** for **Software Engineer**.\n\n- **Reply to book a time:** use the invitation email\n- **Application:** [open in Agentic Journal](</jobs?application=${LISTING}>)\n\n_Filled in from employer emails. Anything you add below this line is kept._\n\n${USER_NOTE}`,
};

function writeCase(fixture: Fixture = {}): void {
  rmSync(backend, { recursive: true, force: true });
  rmSync(jobsDir, { recursive: true, force: true });
  writeJson(path.join(jobsDir, 'listings.json'), { schemaVersion: 2, listings: [{
    id: LISTING, company: 'Oracle', positionTitle: 'Software Engineer', location: 'Austin, TX', salary: 'not listed',
    link: 'https://jobs.example/oracle', savedAt: '2026-11-20T17:00:00Z', status: 'applied',
  }] });
  const interviewTask = fixture.interviewTask === undefined ? { taskId: BOOK, createdAt: '2026-12-09T15:05:00Z', gmailMessageId: 'g1' } : fixture.interviewTask;
  writeJson(path.join(jobsDir, 'applications.json'), { schemaVersion: 3, applications: { [LISTING]: {
    listingId: LISTING, status: 'submitted', resumeVariant: 'swe', attemptCount: 1, statusHistory: [], questions: [],
    createdAt: '2026-11-24T03:00:00Z', updatedAt: '2026-12-09T15:05:00Z', submittedAt: '2026-11-24T03:21:00Z', employerStage: 'interview',
    employerUpdates: fixture.updates ?? [invite],
    ...(interviewTask ? { interviewTask } : {}),
    stepTasks: fixture.stepTasks ?? (interviewTask ? [{ taskId: BOOK, kind: 'interview', createdAt: '2026-12-09T15:05:00Z', gmailMessageId: 'g1' }] : []),
  } } });
  writeJson(path.join(jobsDir, 'threads.json'), { _comment: '', version: 1, threads: { [LISTING]: { adoptedAt: '2026-12-09T15:05:00Z', steps: interviewTask ? [BOOK] : [] } } });
  writeJson(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [
    ...(interviewTask ? [bookingTask] : []),
    { id: OTHER, text: 'Write the CS 440 project report', dueDate: '2026-12-16' },
  ] });
  writeJson(path.join(tasksDir, 'want-to-do.json'), { _comment: '', tasks: [] });
  writeJson(path.join(tasksDir, 'task-work.json'), { _comment: '', version: 1, meta: { sweepEnabled: false, sweepCap: 8, sweepClaims: { date: '', count: 0 } }, sort: {}, sortFailures: {},
    records: fixture.record ? { [JOB]: fixture.record } : {} });
}

type Route = { POST: (r: NextRequest) => Promise<Response> };
const post = async (route: Route, body: unknown) => {
  const res = await route.POST(new NextRequest('http://localhost:3000/api', { method: 'POST', body: JSON.stringify(body), headers: { origin: 'http://localhost:3000' } }));
  return { status: res.status, body: await res.json() };
};

const openTasks = () => readJson<{ tasks: { id: string; text: string; dueDate?: string; dueTimeStart?: string; dueTimeEnd?: string; notesMarkdown?: string }[] }>(path.join(tasksDir, 'have-to-do.json')).tasks;
const application = () => readJson<{ applications: Record<string, { interviewTask?: { taskId: string; gmailMessageId?: string }; stepTasks?: Step[] }> }>(path.join(jobsDir, 'applications.json')).applications[LISTING];
const threads = () => readJson<{ threads: Record<string, { steps?: string[]; lastAdvance?: Record<string, unknown> }> }>(path.join(jobsDir, 'threads.json')).threads[LISTING];
const milestones = () => {
  const file = path.join(jobsDir, 'overview-metadata.json');
  const list = existsSync(file) ? readJson<{ milestones: Record<string, { id: string; kind: string; occurredAt: string; source: string; taskId?: string; supersedes?: string }[]> }>(file).milestones[LISTING] ?? [] : [];
  return { all: list, active: list.filter((m) => !list.some((n) => n.supersedes === m.id)) };
};

describe('a job moves from one step to the next', () => {
  let progressRoute: Route;
  let answerRoute: Route;
  let undoRoute: Route;
  let emailRoute: Route;
  let threadRoute: { GET: (r: NextRequest) => Promise<Response> };
  let advance: typeof import('../src/app/api/jobs/thread/advance');
  let completed: typeof import('../src/app/api/tasks/today/today-store-utils');
  let work: typeof import('../src/app/api/tasks/work/store');
  let partDone: typeof import('../src/app/api/tasks/work/part-done');

  before(async () => {
    progressRoute = await import('../src/app/api/tasks/progress/route');
    answerRoute = await import('../src/app/api/tasks/work/answer/route');
    undoRoute = await import('../src/app/api/jobs/thread/advance/undo/route');
    emailRoute = await import('../src/app/api/jobs/applications/email-updates/route');
    threadRoute = await import('../src/app/api/jobs/thread/route');
    advance = await import('../src/app/api/jobs/thread/advance');
    completed = await import('../src/app/api/tasks/today/today-store-utils');
    work = await import('../src/app/api/tasks/work/store');
    partDone = await import('../src/app/api/tasks/work/part-done');
  });
  beforeEach(() => writeCase());

  const thread = async () => (await threadRoute.GET(new NextRequest(`http://localhost:3000/api/jobs/thread?id=${JOB}`)).then((r) => r.json())).data as {
    rounds: { id: string; name: string; at?: string; state: string; stepTaskId?: string }[];
    steps: { taskId: string; open: boolean; dueDate?: string; dueTime?: string; roundId?: string }[];
    waiting?: { on: string };
    lastAdvance?: { by: string; proof: string; doneTaskId: string; nextTaskId?: string; nextDueDate?: string; nextDueTime?: string; laterRound?: string; undoable: boolean };
  };
  const proofPost = (extra: Record<string, unknown> = {}) => ({
    taskId: JOB, did: 'Adamya booked the Oracle pre-screen for Mon Dec 14, 11:00 AM; Oracle confirmed it by email.',
    stepDone: { taskId: BOOK, at: BOOKED_AT, proof: 'Oracle email "Your pre-screen is confirmed"' }, nextStep: NEXT, ...extra,
  });

  /** The state after the booking step was finished and "Attend…" made, whoever did it. */
  async function bookedState(nextTaskId: string, by: string): Promise<void> {
    const done = completed.readCompletedTaskIndex().tasks[BOOK];
    assert.ok(done, 'the booking step is done');
    assert.equal(done.completedAt, '2026-12-12T00:31:00.000Z', 'at 7:31 PM New York on Dec 11, when it was booked');
    const next = openTasks().find((task) => task.id === nextTaskId)!;
    assert.ok(next, 'the next step is a real task');
    assert.deepEqual([next.text, next.dueDate, next.dueTimeStart, next.dueTimeEnd], [NEXT.text, '2026-12-14', '11:00', '11:30']);
    assert.doesNotMatch(next.notesMarkdown!, /Reply to book a time|Once it is booked/);
    assert.match(next.notesMarkdown!, /\*\*Booked:\*\* Mon, Dec 14, 11:00 AM–11:30 AM/);
    assert.match(next.notesMarkdown!, /_Filled in from employer emails\. Anything you add below this line is kept\._/);
    assert.ok(!openTasks().some((task) => task.id === BOOK), 'the booking step is off the list');
    assert.ok(openTasks().some((task) => task.id === OTHER), 'the task beside it is untouched');

    // The application points at the meeting now, and both steps are the job's.
    const app = application();
    assert.equal(app.interviewTask?.taskId, nextTaskId);
    assert.equal(app.interviewTask?.gmailMessageId, 'g1', 'the meeting stays tied to the invite of its round');
    assert.deepEqual(app.stepTasks!.map((s) => [s.taskId, s.kind, s.meeting ?? false]), [[BOOK, 'interview', false], [nextTaskId, 'interview', true]]);
    assert.deepEqual(threads().steps, [BOOK, nextTaskId]);

    // The round has its time on the Jobs overview; booking it is not the interview held.
    const { active } = milestones();
    assert.deepEqual(active.map((m) => [m.kind, m.occurredAt, m.source, m.taskId]), [['interview-scheduled', MEETING_UTC, 'task', nextTaskId]]);
    assert.ok(!active.some((m) => m.kind === 'interview-completed'), 'no "interview completed" for a booking');

    // The workspace shows the round at its time, tied to the new step, and the move with its undo.
    const view = await thread();
    const round = view.rounds.find((r) => r.name === 'Pre-screen')!;
    assert.equal(round.at, MEETING_UTC);
    assert.equal(round.stepTaskId, nextTaskId);
    assert.equal(view.steps.find((s) => s.taskId === nextTaskId)?.roundId, round.id);
    assert.equal(view.steps.find((s) => s.taskId === nextTaskId)?.dueTime, '11:00–11:30');
    assert.equal(view.lastAdvance?.by, by);
    assert.equal(view.lastAdvance?.doneTaskId, BOOK);
    assert.equal(view.lastAdvance?.nextTaskId, nextTaskId);
    assert.equal(view.lastAdvance?.nextDueTime, '11:00–11:30');
    assert.equal(view.lastAdvance?.undoable, true);
  }

  test('OpenClaw with proof: the booking step is done when it was booked, and "Attend…" is a task at its time', async () => {
    const res = await post(progressRoute, proofPost());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.asked, null, 'nothing was asked');
    assert.equal(res.body.data.advanced.doneTaskId, BOOK);
    const nextTaskId = res.body.data.advanced.nextTaskId as string;
    await bookedState(nextTaskId, 'openclaw');
    assert.equal(threads().lastAdvance?.proof, 'Oracle email "Your pre-screen is confirmed"');

    // Said again (or again without the step's id, which now names the meeting): nothing changes, no second task.
    for (const again of [proofPost(), proofPost({ stepDone: { at: BOOKED_AT, proof: 'Oracle email' } })]) {
      const repeat = await post(progressRoute, again);
      assert.equal(repeat.status, 200, JSON.stringify(repeat.body));
      assert.deepEqual(repeat.body.data.advanced, { doneTaskId: BOOK, nextTaskId });
    }
    assert.equal(openTasks().filter((task) => task.text === NEXT.text).length, 1);
    assert.equal(milestones().all.length, 1);
    assert.ok(completed.readCompletedTaskIndex().tasks[BOOK]);
    assert.ok(openTasks().some((task) => task.id === nextTaskId), 'the meeting was not finished by the repeat');
  });

  test('the progress door refuses what it cannot do, before recording anything', async () => {
    const before = readFileSync(path.join(tasksDir, 'have-to-do.json'), 'utf-8');
    const noProof = await post(progressRoute, proofPost({ stepDone: { taskId: BOOK, proof: '  ' } }));
    assert.equal(noProof.status, 400);
    assert.match(noProof.body.error, /send "happened" instead/);
    const alone = await post(progressRoute, { taskId: JOB, did: 'Booked it.', nextStep: NEXT });
    assert.equal(alone.status, 400);
    assert.match(alone.body.error, /"nextStep" goes with "stepDone".*or with "happened"/);
    const notAJob = await post(progressRoute, { taskId: OTHER, did: 'Wrote it.', stepDone: { proof: ' ' } });
    assert.equal(notAJob.status, 400);
    assert.match(notAJob.body.error, /send only the progress: the task stays open/);
    const both = await post(progressRoute, proofPost({ waitingOn: WAIT }));
    assert.equal(both.status, 400);
    assert.match(both.body.error, /One thing follows a finished step/);
    const badDay = await post(progressRoute, proofPost({ nextStep: { ...NEXT, dueTimeEnd: '10:00' } }));
    assert.equal(badDay.status, 400);
    assert.match(badDay.body.error, /dueTimeEnd must be after dueTimeStart/);
    assert.ok(openTasks().some((task) => task.id === BOOK), 'the step is still open after a refused next step');
    assert.equal(readFileSync(path.join(tasksDir, 'have-to-do.json'), 'utf-8').includes('Booked it.'), false);
    assert.ok(before.length > 0);
  });

  test('undo: the booking step is open again, "Attend…" and its milestone are gone, the application points back', async () => {
    const res = await post(progressRoute, proofPost());
    const nextTaskId = res.body.data.advanced.nextTaskId as string;
    const undone = await post(undoRoute, { listingId: LISTING });
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    assert.deepEqual(undone.body.data, { reopenedTaskId: BOOK, removedTaskId: nextTaskId });
    assert.ok(openTasks().some((task) => task.id === BOOK), 'the booking step is open again');
    assert.equal(completed.readCompletedTaskIndex().tasks[BOOK], undefined);
    assert.ok(!openTasks().some((task) => task.id === nextTaskId), 'the meeting step is removed');
    assert.equal(application().interviewTask?.taskId, BOOK);
    assert.deepEqual(application().stepTasks!.map((s) => s.taskId), [BOOK]);
    assert.deepEqual(milestones().all, []);
    assert.deepEqual(threads().steps, [BOOK]);
    assert.equal(threads().lastAdvance, undefined);
    assert.equal((await thread()).lastAdvance, undefined);
    const again = await post(undoRoute, { listingId: LISTING });
    assert.equal(again.status, 404);
  });

  test('a new time moves the meeting: its task, its journal day and its milestone', async () => {
    const res = await post(progressRoute, proofPost());
    const nextTaskId = res.body.data.advanced.nextTaskId as string;
    const journal = (day: string) => { const file = path.join(backend, 'journal', `${day}.json`); return existsSync(file) ? readFileSync(file, 'utf-8') : ''; };
    assert.ok(journal('2026-12-14').includes(nextTaskId), 'the meeting is planned on its day');
    const moved = await advance.moveStep(LISTING, { taskId: nextTaskId, dueDate: '2026-12-15', dueTimeStart: '14:00' });
    assert.deepEqual(moved, { ok: true, taskId: nextTaskId });
    const task = openTasks().find((one) => one.id === nextTaskId)!;
    assert.deepEqual([task.dueDate, task.dueTimeStart, task.dueTimeEnd], ['2026-12-15', '14:00', undefined]);
    assert.match(task.notesMarkdown!, /\*\*Booked:\*\* Tue, Dec 15, 2:00 PM/);
    assert.ok(!journal('2026-12-14').includes(nextTaskId), 'off the old day');
    assert.ok(journal('2026-12-15').includes(nextTaskId), 'on the new one');
    const { all, active } = milestones();
    assert.equal(all.length, 2, 'the old time is superseded, not erased');
    assert.deepEqual(active.map((m) => [m.kind, m.occurredAt, m.taskId]), [['interview-scheduled', '2026-12-15T19:00:00.000Z', nextTaskId]]);
    assert.equal((await thread()).rounds.find((r) => r.name === 'Pre-screen')?.at, '2026-12-15T19:00:00.000Z');
    assert.equal((await thread()).lastAdvance?.nextDueDate, '2026-12-15');
  });

  test('"happened" with the next step: he is asked, the job still looks like it waits, and one yes does both', async () => {
    const asked = await post(progressRoute, {
      taskId: JOB, did: 'Adamya booked the pre-screen on the scheduling link.', waitingOn: WAIT, partDone: true,
      happened: { taskId: BOOK, at: BOOKED_AT }, nextStep: NEXT,
    });
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    assert.equal(asked.body.data.advanced, null);
    assert.equal(asked.body.data.asked, 'Schedule Oracle pre-screen (Software Engineer) took place: Dec 11, 7:31 PM. Next: Attend Oracle pre-screen (Software Engineer), Mon, Dec 14, 11:00 AM–11:30 AM.');
    const record = work.readTaskWorkRecord(JOB)!;
    assert.equal(record.status, 'needs-you');
    const item = record.items.find((i) => i.status === 'pending')!;
    assert.deepEqual(item.step?.next, NEXT);

    // Only the "did it take place?" question is open: the steps still look like they wait on Oracle, not overdue.
    assert.deepEqual([...partDone.waitingOnlyIds()], [BOOK]);
    assert.equal((await thread()).waiting?.on, WAIT);

    const yes = await post(answerRoute, { taskId: JOB, itemId: item.id, decision: 'approve' });
    assert.equal(yes.status, 200, JSON.stringify(yes.body));
    assert.equal(yes.body.data.receipt.completedAt, '2026-12-12T00:31:00.000Z');
    assert.equal(yes.body.data.advanced.doneTaskId, BOOK);
    await bookedState(yes.body.data.advanced.nextTaskId, 'adamya');
    const after = work.readTaskWorkRecord(JOB)!;
    assert.equal(after.status, 'waiting', 'the wait on Oracle carries on');
    assert.equal(after.items.find((i) => i.id === item.id)?.status, 'approved');
  });

  test('any other open item keeps the job his to do', async () => {
    writeCase({ record: {
      status: 'needs-you', reason: 'handed', grant: 'act-with-approval', failures: 0, updatedAt: '2026-12-11T12:00:00Z', history: [],
      waiting: { on: WAIT, since: '2026-12-11T12:00:00Z', checkAfter: '2026-12-13T12:00:00Z', checks: 0, partDone: true },
      items: [
        { id: 'q1', kind: 'done', text: 'took place', createdAt: '2026-12-11T12:00:00Z', status: 'pending', step: { taskId: BOOK, completedAt: '2026-12-12T00:31:00Z' } },
        { id: 'q2', kind: 'question', text: 'Which slot do you want?', createdAt: '2026-12-11T12:00:00Z', status: 'pending' },
      ],
    } });
    assert.deepEqual([...partDone.waitingOnlyIds()], []);
    assert.equal((await thread()).waiting, undefined);
  });

  test('proof settles an open "did it take place?" question, so the job goes back to waiting', async () => {
    writeCase({ record: {
      status: 'needs-you', reason: 'handed', grant: 'act-with-approval', failures: 0, updatedAt: '2026-12-11T12:00:00Z', history: [],
      waiting: { on: WAIT, since: '2026-12-11T12:00:00Z', checkAfter: '2026-12-13T12:00:00Z', checks: 0 },
      items: [{ id: 'q1', kind: 'done', text: 'took place', createdAt: '2026-12-11T12:00:00Z', status: 'pending', step: { taskId: BOOK, completedAt: '2026-12-12T00:31:00Z' } }],
    } });
    const res = await post(progressRoute, proofPost());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const record = work.readTaskWorkRecord(JOB)!;
    assert.equal(record.status, 'waiting');
    assert.equal(record.items.filter((i) => i.status === 'pending').length, 0);
  });

  test('the meeting itself finished: "interview completed" at its end, and the next round is a step of its own', async () => {
    const MEET = 'meet-oracle-prescreen';
    writeCase({ interviewTask: { taskId: MEET, createdAt: '2026-12-09T15:05:00Z', gmailMessageId: 'g1' }, stepTasks: [{ taskId: MEET, kind: 'interview', createdAt: '2026-12-09T15:05:00Z', gmailMessageId: 'g1', meeting: true }] });
    const tasks = openTasks().filter((task) => task.id !== BOOK);
    writeJson(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [...tasks, { id: MEET, text: 'Attend Oracle pre-screen (Software Engineer)', dueDate: '2026-12-08', dueTimeStart: '10:00', dueTimeEnd: '10:30' }] });
    writeJson(path.join(jobsDir, 'threads.json'), { _comment: '', version: 1, threads: { [LISTING]: { adoptedAt: '2026-12-09T15:05:00Z', steps: [MEET] } } });
    const round2 = { text: 'Attend Oracle technical interview', dueDate: '2026-12-18', dueTimeStart: '13:00' };
    const result = await advance.advanceThread({ listingId: LISTING, done: { taskId: MEET, proof: 'Held on Zoom' }, next: round2, by: 'openclaw' }, new Date('2026-12-08T17:00:00Z'));
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(completed.readCompletedTaskIndex().tasks[MEET].completedAt, '2026-12-08T15:30:00.000Z', 'at 10:30 AM New York, when it ended');
    const { active } = milestones();
    assert.deepEqual(active.map((m) => [m.kind, m.occurredAt, m.taskId]).sort(), [
      ['interview-completed', '2026-12-08T15:30:00.000Z', MEET],
      ['interview-scheduled', '2026-12-18T18:00:00.000Z', result.nextTaskId],
    ].sort());
    const next = application().stepTasks!.find((s) => s.taskId === result.nextTaskId)!;
    assert.equal(next.kind, 'interview', 'an interview step leads to an interview step unless said');
    assert.equal(next.gmailMessageId, undefined, 'the next round is not tied to the last round’s invite');

    // Undo takes the "completed" milestone back with the step, and the next round's time with its task.
    const undone = await advance.undoAdvance(LISTING);
    assert.ok(undone.ok);
    assert.deepEqual(milestones().all, []);
  });

  test('a booked meeting cannot be finished before it starts, and open subtasks block a step', async () => {
    const res = await post(progressRoute, proofPost());
    const nextTaskId = res.body.data.advanced.nextTaskId as string;
    const early = await advance.advanceThread({ listingId: LISTING, done: { taskId: nextTaskId, proof: 'calendar' }, by: 'openclaw' }, new Date('2026-12-13T12:00:00Z'));
    assert.equal(early.ok, false);
    assert.match(!early.ok ? early.error : '', /has not come yet/);

    writeCase();
    writeJson(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [bookingTask, { id: 'sub', text: 'Pick a slot', parentTaskId: BOOK }] });
    const blocked = await post(progressRoute, proofPost());
    assert.equal(blocked.status, 400);
    assert.match(blocked.body.error, /open subtasks/);
    assert.ok(openTasks().some((task) => task.id === BOOK));
    assert.equal(openTasks().filter((task) => task.text === NEXT.text).length, 0, 'nothing was made');
    assert.equal(threads().lastAdvance, undefined);
  });

  describe('employer emails', () => {
    const email = (extra: Record<string, unknown>) => ({
      gmailMessageId: 'g2', receivedAt: BOOKED_AT, from: 'Oracle Recruiting <recruiting@oracle.com>', subject: 'Your Oracle pre-screen is confirmed',
      summary: 'Oracle confirmed the pre-screen time.', relevant: true, stage: 'interview', listingId: LISTING, confidence: 0.99, ...extra,
    });

    test('a confirmation with the booked time finishes the booking step and makes "Attend…" at that time', async () => {
      const res = await post(emailRoute, { action: 'record', emails: [email({ interviewAt: '2026-12-14T11:00:00-05:00', interviewEndsAt: '2026-12-14T11:30:00-05:00' })] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const nextTaskId = application().interviewTask!.taskId;
      assert.notEqual(nextTaskId, BOOK);
      await bookedState(nextTaskId, 'email');
      assert.equal(threads().lastAdvance?.proof, 'Your Oracle pre-screen is confirmed');
      // The time survives on the stored email.
      const stored = readJson<{ applications: Record<string, { employerUpdates: { gmailMessageId: string; interviewAt?: string; interviewEndsAt?: string }[] }> }>(path.join(jobsDir, 'applications.json')).applications[LISTING].employerUpdates.find((u) => u.gmailMessageId === 'g2');
      assert.deepEqual([stored?.interviewAt, stored?.interviewEndsAt], ['2026-12-14T11:00:00-05:00', '2026-12-14T11:30:00-05:00']);

      // A later email with another time moves the meeting, and its notes are refreshed with that email.
      const later = await post(emailRoute, { action: 'record', emails: [email({ gmailMessageId: 'g3', receivedAt: '2026-12-12T10:00:00-05:00', subject: 'Rescheduled: Oracle pre-screen', interviewAt: '2026-12-15T09:00:00-05:00' })] });
      assert.equal(later.status, 200, JSON.stringify(later.body));
      const task = openTasks().find((one) => one.id === nextTaskId)!;
      assert.deepEqual([task.dueDate, task.dueTimeStart, task.dueTimeEnd], ['2026-12-15', '09:00', undefined]);
      assert.match(task.notesMarkdown!, /Rescheduled: Oracle pre-screen/);
      assert.equal(openTasks().filter((one) => one.text === NEXT.text).length, 1, 'still one meeting step');
      assert.deepEqual(milestones().active.map((m) => [m.kind, m.occurredAt]), [['interview-scheduled', '2026-12-15T14:00:00.000Z']]);
    });

    test('an invite that already carries its time makes the meeting step directly', async () => {
      writeCase({ interviewTask: null, updates: [] });
      const res = await post(emailRoute, { action: 'record', emails: [email({ gmailMessageId: 'g9', subject: 'Oracle pre-screen: Mon Dec 14 at 11 AM', interviewRound: 'Pre-screen', interviewAt: '2026-12-14T11:00:00-05:00' })] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const app = application();
      const task = openTasks().find((one) => one.id === app.interviewTask?.taskId)!;
      assert.deepEqual([task.text, task.dueDate, task.dueTimeStart], ['Attend Oracle pre-screen (Software Engineer)', '2026-12-14', '11:00']);
      assert.doesNotMatch(task.notesMarkdown!, /Reply to book a time/);
      assert.equal(app.stepTasks!.at(-1)?.meeting, true);
      assert.deepEqual(milestones().active.map((m) => [m.kind, m.occurredAt, m.taskId]), [['interview-scheduled', MEETING_UTC, task.id]]);
      assert.ok(!openTasks().some((one) => one.text.startsWith('Schedule ')), 'no booking step for a booked invite');
    });

    // The Dec 14 2026 Oracle case: the pre-screen's booking step stayed open (its confirmation carried no time), and the
    // TECHNICAL interview's confirmation came with its time after the pre-screen was held.
    const prescreenEmails = [
      invite,
      { ...invite, id: 'u1b', gmailMessageId: 'g1b', receivedAt: '2026-12-10T15:00:00Z', interviewRound: 'Pre-Screen', subject: 'Reminder: schedule your Oracle pre-screen' },
      { ...invite, id: 'uc', gmailMessageId: 'gc', receivedAt: BOOKED_AT, interviewRound: 'pre-screen', subject: 'Oracle Pre-Screen Confirmation' },
    ];
    const TECH = 'Technical interview (LeetCode DSA whiteboard with Akshay Salvi)';
    const techEmail = (extra: Record<string, unknown> = {}) => email({
      gmailMessageId: 'g-tech', receivedAt: '2026-12-14T16:37:00-05:00', subject: 'Oracle Interview Confirmation', summary: 'Oracle confirmed the technical interview.',
      interviewRound: TECH, interviewAt: '2027-01-07T12:15:00-08:00', interviewEndsAt: '2027-01-07T13:15:00-08:00', ...extra,
    });
    const TECH_UTC = '2027-01-07T20:15:00.000Z';

    test('a later round’s confirmation while the earlier booking step is still open: its own round, its own step', async () => {
      writeCase({ updates: prescreenEmails });
      const res = await post(emailRoute, { action: 'record', emails: [techEmail()] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const app = application();
      const nextTaskId = app.interviewTask!.taskId;
      assert.notEqual(nextTaskId, BOOK);

      // The stale booking step is done at its own round's last email (the pre-screen confirmation), not at this one.
      assert.equal(completed.readCompletedTaskIndex().tasks[BOOK]?.completedAt, '2026-12-12T00:31:00.000Z');
      const next = openTasks().find((task) => task.id === nextTaskId)!;
      assert.deepEqual([next.text, next.dueDate, next.dueTimeStart, next.dueTimeEnd],
        ['Attend Oracle technical interview (leetcode dsa whiteboard with akshay salvi) (Software Engineer)', '2027-01-07', '15:15', '16:15']);
      assert.match(next.notesMarkdown!, /\*\*Round:\*\* Technical interview \(LeetCode/);
      assert.doesNotMatch(next.notesMarkdown!, /Pre-Screen Confirmation|schedule your Oracle pre-screen/i, 'the pre-screen’s emails are not the technical round’s');

      // Tied to THIS email, not to the pre-screen invite.
      assert.equal(app.interviewTask?.gmailMessageId, 'g-tech');
      assert.deepEqual(app.stepTasks!.map((s) => [s.taskId, s.gmailMessageId, s.meeting ?? false]), [[BOOK, 'g1', false], [nextTaskId, 'g-tech', true]]);
      const { active } = milestones();
      assert.deepEqual(active.map((m) => [m.kind, m.occurredAt, m.taskId, (m as { note?: string }).note]), [['interview-scheduled', TECH_UTC, nextTaskId, TECH]]);

      // Two rounds: the pre-screen keeps its name, the technical interview stands at Jan 7, not held.
      const view = await thread();
      const rounds = view.rounds;
      assert.deepEqual(rounds.map((r) => r.name), ['pre-screen', TECH]);
      assert.equal(rounds[0].id, 'int-u1', 'the pre-screen round is the one it always was');
      const tech = rounds.find((r) => r.name === TECH)!;
      assert.equal(tech.at, TECH_UTC);
      assert.equal(tech.stepTaskId, nextTaskId);
      if (Date.now() < Date.parse(TECH_UTC)) assert.equal(tech.state, 'upcoming');
      assert.notEqual(rounds[0].stepTaskId, nextTaskId, 'the Jan 7 step is not the pre-screen’s');
      assert.equal(view.steps.find((s) => s.taskId === nextTaskId)?.roundId, tech.id);

      // The move says what it was: an email about the next round, which closed the earlier booking.
      const last = threads().lastAdvance!;
      assert.equal(last.doneTaskId, BOOK);
      assert.equal(last.nextTaskId, nextTaskId);
      assert.equal(last.laterRound, TECH);
      assert.equal(last.doneAt, '2026-12-12T00:31:00.000Z');
      assert.match(last.proof as string, /later round .*Oracle Interview Confirmation.*booking the pre-screen was over; its last email came Dec 11, 7:31 PM \(“Oracle Pre-Screen Confirmation”\)/);
      const { movedWords } = await import('../src/lib/sunrise/step-advance-view');
      assert.equal(movedWords({ by: 'email', doneText: last.doneText as string, proof: last.proof as string, laterRound: (await thread()).lastAdvance?.laterRound }),
        'From the employer’s email about the next round: “Schedule Oracle pre-screen (Software Engineer)” done');

      // Undo puts it all back: the booking step is open, the meeting and its time are gone, the pointer is back.
      const undone = await post(undoRoute, { listingId: LISTING });
      assert.equal(undone.status, 200, JSON.stringify(undone.body));
      assert.deepEqual(undone.body.data, { reopenedTaskId: BOOK, removedTaskId: nextTaskId });
      assert.ok(openTasks().some((task) => task.id === BOOK));
      assert.ok(!openTasks().some((task) => task.id === nextTaskId));
      assert.equal(completed.readCompletedTaskIndex().tasks[BOOK], undefined);
      assert.deepEqual([application().interviewTask?.taskId, application().interviewTask?.gmailMessageId], [BOOK, 'g1']);
      assert.deepEqual(application().stepTasks!.map((s) => s.taskId), [BOOK]);
      assert.deepEqual(milestones().all, []);
      assert.deepEqual(threads().steps, [BOOK]);
    });

    test('a later round’s confirmation while the earlier meeting is still to come: a second step, nothing moves', async () => {
      const MEET = 'meet-oracle-prescreen';
      writeCase({ updates: prescreenEmails, interviewTask: { taskId: MEET, createdAt: '2026-12-11T19:32:00-05:00', gmailMessageId: 'g1' },
        stepTasks: [{ taskId: MEET, kind: 'interview', createdAt: '2026-12-11T19:32:00-05:00', gmailMessageId: 'g1', meeting: true }] });
      writeJson(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [{ id: MEET, text: NEXT.text, dueDate: '2026-12-14', dueTimeStart: '11:00', dueTimeEnd: '11:30' }, { id: OTHER, text: 'Write the CS 440 project report', dueDate: '2026-12-16' }] });
      writeJson(path.join(jobsDir, 'threads.json'), { _comment: '', version: 1, threads: { [LISTING]: { adoptedAt: '2026-12-09T15:05:00Z', steps: [MEET] } } });
      // It comes on Dec 12, before the pre-screen.
      const res = await post(emailRoute, { action: 'record', emails: [techEmail({ receivedAt: '2026-12-12T09:00:00-05:00' })] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const meet = openTasks().find((task) => task.id === MEET)!;
      assert.deepEqual([meet.dueDate, meet.dueTimeStart, meet.dueTimeEnd], ['2026-12-14', '11:00', '11:30'], 'the pre-screen did not move');
      const app = application();
      const techId = app.interviewTask!.taskId;
      assert.notEqual(techId, MEET);
      const tech = openTasks().find((task) => task.id === techId)!;
      assert.deepEqual([tech.text, tech.dueDate, tech.dueTimeStart], ['Attend Oracle technical interview (leetcode dsa whiteboard with akshay salvi) (Software Engineer)', '2027-01-07', '15:15']);
      assert.deepEqual(app.stepTasks!.map((s) => [s.taskId, s.gmailMessageId]), [[MEET, 'g1'], [techId, 'g-tech']]);
      assert.equal(completed.readCompletedTaskIndex().tasks[MEET], undefined, 'nothing was finished');
      assert.equal(threads().lastAdvance, undefined, 'no move was made: only a new step');
      assert.deepEqual(milestones().active.map((m) => [m.occurredAt, m.taskId]), [[TECH_UTC, techId]]);
      const view = await thread();
      assert.deepEqual(view.steps.filter((s) => s.open).map((s) => s.taskId).sort(), [MEET, techId].sort(), 'both steps are on the thread');
      assert.deepEqual(threads().steps, [MEET, techId]);
      const rounds = view.rounds;
      assert.deepEqual(rounds.map((r) => [r.name, r.stepTaskId]), [['pre-screen', MEET], [TECH, techId]]);

      // A reschedule of the pre-screen afterwards moves the pre-screen, not the technical interview.
      const again = await post(emailRoute, { action: 'record', emails: [email({ gmailMessageId: 'g-re', receivedAt: '2026-12-13T09:00:00-05:00', subject: 'Oracle pre-screen moved', interviewRound: 'Pre-Screen', interviewAt: '2026-12-15T10:00:00-05:00' })] });
      assert.equal(again.status, 200, JSON.stringify(again.body));
      assert.deepEqual([openTasks().find((task) => task.id === MEET)?.dueDate, openTasks().find((task) => task.id === MEET)?.dueTimeStart], ['2026-12-15', '10:00']);
      assert.deepEqual([openTasks().find((task) => task.id === techId)?.dueDate, openTasks().find((task) => task.id === techId)?.dueTimeStart], ['2027-01-07', '15:15']);
      assert.equal(openTasks().filter((task) => task.text.startsWith('Attend ')).length, 2);

      // A pre-screen email after it was held, stating its (past) time, makes no step and moves nothing.
      const thanks = await post(emailRoute, { action: 'record', emails: [email({ gmailMessageId: 'g-thanks', receivedAt: '2026-12-16T09:00:00-05:00', subject: 'Thanks for the Oracle pre-screen', interviewRound: 'Pre-Screen', interviewAt: '2026-12-15T10:00:00-05:00' })] });
      assert.equal(thanks.status, 200, JSON.stringify(thanks.body));
      assert.equal(openTasks().filter((task) => task.text.startsWith('Attend ')).length, 2);
      assert.deepEqual([openTasks().find((task) => task.id === techId)?.dueDate, openTasks().find((task) => task.id === techId)?.dueTimeStart], ['2027-01-07', '15:15']);
      assert.equal(application().interviewTask?.taskId, techId);
    });

    test('the same round named another way is the same round: "Pre-Screen" books "pre-screen"', async () => {
      writeCase({ updates: [{ ...invite, interviewRound: 'pre-screen' }] });
      const res = await post(emailRoute, { action: 'record', emails: [email({ interviewRound: 'Pre-Screen', interviewAt: '2026-12-14T11:00:00-05:00', interviewEndsAt: '2026-12-14T11:30:00-05:00' })] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const app = application();
      assert.equal(completed.readCompletedTaskIndex().tasks[BOOK]?.completedAt, '2026-12-12T00:31:00.000Z', 'done when this email booked it');
      assert.equal(app.interviewTask?.gmailMessageId, 'g1', 'the meeting stays tied to its round’s invite');
      assert.equal(threads().lastAdvance?.laterRound, undefined);
      assert.equal(openTasks().find((task) => task.id === app.interviewTask?.taskId)?.text, 'Attend Oracle pre-screen (Software Engineer)');
    });

    test('a step made by hand is named by its own round’s emails, never by a later round’s', async () => {
      // The repair of Dec 14: the technical interview's email is already on the application when the pre-screen's
      // booking is advanced by hand. The pre-screen meeting's time on the Jobs overview is the pre-screen's.
      const techStored = { id: 'ut', source: 'email', stage: 'interview', receivedAt: '2026-12-14T21:37:00Z', appliedAt: '2026-12-14T21:37:00Z', gmailMessageId: 'g-tech', interviewRound: TECH, subject: 'Oracle Interview Confirmation' };
      writeCase({ updates: [...prescreenEmails, techStored] });
      const res = await post(progressRoute, proofPost());
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const meetId = res.body.data.advanced.nextTaskId as string;
      assert.deepEqual(milestones().active.map((m) => [m.occurredAt, m.taskId, (m as { note?: string }).note]), [[MEETING_UTC, meetId, 'pre-screen']]);
      assert.match(openTasks().find((task) => task.id === meetId)!.notesMarkdown!, /\*\*Round:\*\* pre-screen/);
      // Then the meeting is held and the technical interview is made by hand, tied to no email: no round name to give.
      const tech = await advance.advanceThread({ listingId: LISTING, done: { taskId: meetId, proof: 'Held on Zoom' }, next: { text: 'Attend Oracle technical interview', dueDate: '2027-01-07', dueTimeStart: '15:15', dueTimeEnd: '16:15' }, by: 'openclaw' }, new Date('2026-12-14T22:00:00Z'));
      assert.ok(tech.ok, JSON.stringify(tech));
      const techMilestone = milestones().active.find((m) => m.taskId === tech.nextTaskId) as { note?: string } | undefined;
      assert.equal(techMilestone?.note, '');
      // The thread: the pre-screen at its time, held; the technical interview at its own, on its own round.
      const view = await thread();
      assert.deepEqual(view.rounds.map((r) => [r.id, r.name, r.at]), [['int-u1', 'pre-screen', MEETING_UTC], ['int-ut', TECH, TECH_UTC]]);
      assert.equal(view.rounds[1].stepTaskId, tech.nextTaskId);
    });

    // The Dec 23 2026 case: the first round's time was only ever kept in the casebook, both rounds' names are of no known
    // kind, and the first one's booking step was still open.
    const HM = 'Hiring Manager Virtual Interview';
    const heldRound = [
      { ...invite, receivedAt: '2026-12-07T22:53:00Z', interviewRound: 'Recruiter Screen', subject: 'Interview availability' },
      { ...invite, id: 'u1b', gmailMessageId: 'g1b', receivedAt: '2026-12-08T19:48:00Z', interviewRound: 'Virtual Interview', subject: 'Virtual interview' },
    ];
    const casebook = () => writeJson(path.join(jobsDir, 'interviews', 'index.json'), { version: 1, questions: [], lessons: [], domains: {}, processes: [{
      id: '2026-27/oracle-se', season: '2026-27', listingId: LISTING, company: 'Oracle', role: 'Software Engineer', people: [], createdAt: '', updatedAt: '',
      rounds: [{ id: 'int-u1', at: '2026-12-14T12:00:00-05:00' }],
      notes: [{ id: 'n1', title: 'Transcript', kind: 'transcript', round: 'int-u1', date: '2026-12-14T18:00:00Z', author: 'openclaw', file: 'n.md', bytes: 1 }],
    }] });
    const hmInvite = email({ gmailMessageId: 'h1', receivedAt: '2026-12-22T10:38:00-05:00', subject: 'Availability for the next interview', interviewRound: HM });
    const hmBooked = email({ gmailMessageId: 'h2', receivedAt: '2026-12-23T11:05:00-05:00', subject: 'Whiteboarding interview', interviewRound: HM, interviewAt: '2027-01-07T13:00:00-05:00', interviewEndsAt: '2027-01-07T13:30:00-05:00' });
    const twoRounds = async (nextTaskId: string, nextRound: string) => {
      const view = await thread();
      assert.deepEqual(view.rounds.map((r) => [r.id, r.name, Date.parse(r.at!)]), [
        ['int-u1', 'Recruiter Screen', Date.parse('2026-12-14T12:00:00-05:00')], [nextRound, HM, Date.parse('2027-01-07T13:00:00-05:00')],
      ]);
      assert.equal(view.rounds[0].state, 'done');
      assert.equal(view.rounds[1].stepTaskId, nextTaskId);
      assert.equal(view.steps.find((s) => s.taskId === BOOK)?.roundId, 'int-u1');
    };
    const roundIdOf = (gmailMessageId: string) => `int-${(application() as unknown as { employerUpdates: { id: string; gmailMessageId?: string }[] }).employerUpdates.find((u) => u.gmailMessageId === gmailMessageId)!.id}`;

    test('the next round’s invite after a round only the casebook knows was held: a step and a round of its own', async () => {
      writeCase({ updates: heldRound });
      casebook();
      assert.equal((await post(emailRoute, { action: 'record', emails: [hmInvite] })).status, 200);
      const scheduleId = application().interviewTask!.taskId;
      const schedule = openTasks().find((task) => task.id === scheduleId)!;
      assert.equal(schedule.text, 'Schedule Oracle hiring manager virtual interview (Software Engineer)');
      assert.doesNotMatch(schedule.notesMarkdown!, /Interview availability|Recruiter Screen/, 'nothing of the first round');
      assert.equal(openTasks().find((task) => task.id === BOOK)?.notesMarkdown, bookingTask.notesMarkdown, 'the first round’s step takes nothing of the next one');

      assert.equal((await post(emailRoute, { action: 'record', emails: [hmBooked] })).status, 200);
      const attendId = application().interviewTask!.taskId;
      assert.deepEqual((({ text, dueDate, dueTimeStart }) => [text, dueDate, dueTimeStart])(openTasks().find((task) => task.id === attendId)!),
        ['Attend Oracle hiring manager virtual interview (Software Engineer)', '2027-01-07', '13:00']);
      assert.ok(completed.readCompletedTaskIndex().tasks[scheduleId], 'its own booking step is the one that is done');
      assert.ok(openTasks().some((task) => task.id === BOOK));
      await twoRounds(attendId, roundIdOf('h1'));
    });

    test('its confirmation comes first, with the time: the old booking step is closed as over, not turned into it', async () => {
      writeCase({ updates: heldRound });
      casebook();
      assert.equal((await post(emailRoute, { action: 'record', emails: [hmBooked] })).status, 200);
      const attend = openTasks().find((task) => task.id === application().interviewTask!.taskId)!;
      assert.equal(attend.text, 'Attend Oracle hiring manager virtual interview (Software Engineer)');
      assert.equal(application().interviewTask?.gmailMessageId, 'h2');
      assert.equal(threads().lastAdvance?.laterRound, HM);
      assert.match(threads().lastAdvance?.proof as string, /booking the recruiter screen was over/);
      await twoRounds(attend.id, roundIdOf('h2'));
    });

    const DETAILS = 'With Edda Marsh, edda@oracle.example\n\n- [Join on Teams](https://teams.example/l/join?p=x)\n- https://pad.example/ABC?key=1';
    test('notes come with an email in every way it can come, and stand under it in the step', async () => {
      // Queued, a copy of it folded in that has them, then resolved.
      writeCase({ interviewTask: null, updates: [] });
      const unsure = email({ gmailMessageId: 'q1', confidence: 0.3, interviewRound: 'Pre-screen' });
      assert.equal((await post(emailRoute, { action: 'record', emails: [unsure, { ...unsure, gmailMessageId: 'q2', notes: DETAILS }] })).status, 200);
      const { pending } = (readJson<{ emailUpdates: { pending: { id: string; details: { notes?: string } }[] } }>(path.join(jobsDir, 'applications.json'))).emailUpdates;
      assert.deepEqual(pending.map((one) => one.details.notes), [DETAILS]);
      assert.equal((await post(emailRoute, { action: 'resolve', candidateId: pending[0].id, resolution: { kind: 'apply', listingId: LISTING, stage: 'interview' } })).status, 200);
      const step = () => openTasks().find((task) => task.id === application().interviewTask?.taskId)!;
      assert.match(step().notesMarkdown!, /\n {2}With Edda Marsh, edda@oracle\.example\n\n {2}- \[Join on Teams\]\(https:\/\/teams\.example\/l\/join\?p=x\)\n {2}- https:\/\/pad\.example\/ABC\?key=1\n/);
      // Recorded at once.
      writeCase();
      assert.equal((await post(emailRoute, { action: 'record', emails: [email({ notes: DETAILS })] })).status, 200);
      assert.match(step().notesMarkdown!, /Edda Marsh/);
    });

    test('enrich adds notes and a round’s name to an email whose steps are open: their notes say so, and nothing else changes', async () => {
      const MEET = 'meet-oracle-prescreen';
      const meeting = { id: MEET, text: NEXT.text, dueDate: '2026-12-14', dueTimeStart: '11:00', dueTimeEnd: '11:30', notesMarkdown: bookingTask.notesMarkdown };
      // The later round's step is the one emails refresh; the first round's meeting stands beside it.
      writeCase({ updates: [{ ...invite, interviewRound: undefined }, { ...invite, id: 'ut', gmailMessageId: 'g-tech', receivedAt: '2026-12-10T21:37:00Z', interviewRound: TECH, subject: 'Technical' }],
        interviewTask: { taskId: 'meet-tech', createdAt: '2026-12-10T22:00:00Z', gmailMessageId: 'g-tech' },
        stepTasks: [{ taskId: MEET, kind: 'interview', createdAt: '2026-12-09T15:05:00Z', gmailMessageId: 'g1', meeting: true }, { taskId: 'meet-tech', kind: 'interview', createdAt: '2026-12-10T22:00:00Z', gmailMessageId: 'g-tech', meeting: true }] });
      writeJson(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks: [meeting, { ...meeting, id: 'meet-tech', text: 'Attend Oracle technical interview', dueDate: '2027-01-07' }] });
      const before = { tasks: openTasks(), app: application(), milestones: milestones().all, threads: threads() };
      const res = await post(emailRoute, { action: 'enrich', emails: [
        { gmailMessageId: 'g1', interviewRound: 'Pre-screen', notes: DETAILS, interviewAt: '2026-12-15T11:00:00-05:00' }, { gmailMessageId: 'g-tech', notes: 'Bring a laptop' }] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const [first, tech] = [MEET, 'meet-tech'].map((id) => openTasks().find((task) => task.id === id)!);
      assert.match(first.notesMarkdown!, /\*\*Round:\*\* Pre-screen[\s\S]*teams\.example/);
      assert.doesNotMatch(first.notesMarkdown!, /Bring a laptop/);
      assert.match(tech.notesMarkdown!, /Bring a laptop/);
      assert.doesNotMatch(tech.notesMarkdown!, /teams\.example/);
      for (const task of [first, tech]) assert.ok(task.notesMarkdown!.endsWith(`kept._\n\n${USER_NOTE}`), 'what he wrote is kept');
      const bare = (tasks: ReturnType<typeof openTasks>) => tasks.map(({ notesMarkdown, ...task }) => (void notesMarkdown, task));
      assert.deepEqual(bare(openTasks()), bare(before.tasks), 'no step moved');
      const steps = (one: ReturnType<typeof application>) => [one.interviewTask, one.stepTasks, (one as { employerStage?: string }).employerStage];
      assert.deepEqual(steps(application()), steps(before.app));
      assert.deepEqual([milestones().all, threads()], [before.milestones, before.threads]);
    });

    test('round labels: case, spaces and hyphens do not matter, nor other words for the same kind of round', async () => {
      const { namesAnotherRound } = await import('../src/lib/interviews/view');
      assert.equal(namesAnotherRound(['pre-screen'], 'Pre-Screen'), false);
      assert.equal(namesAnotherRound(['Pre-Screen'], 'prescreen'), false);
      assert.equal(namesAnotherRound(['pre screen'], 'PRE-SCREEN'), false);
      assert.equal(namesAnotherRound(['Recruiter Phone Screen'], 'Intro Chat (Recruiter)'), false, 'Roadrunner: one round, two names');
      assert.equal(namesAnotherRound(['intro call', 'Intro Chat (Recruiter)'], 'Interview w/ Francesca (TAM)'), false, 'Pragmatike: a label of no known kind says nothing');
      assert.equal(namesAnotherRound([], TECH), false, 'no label on the step: the same round, as before');
      assert.equal(namesAnotherRound(['pre-screen'], undefined), false, 'no label on the email: the same round, as before');
      assert.equal(namesAnotherRound(['pre-screen', 'Pre-Screen'], TECH), true);
      assert.equal(namesAnotherRound(['Technical interview'], 'Onsite'), true);
    });

    test('an interview email without a time still makes the booking step', async () => {
      writeCase({ interviewTask: null, updates: [] });
      const res = await post(emailRoute, { action: 'record', emails: [email({ gmailMessageId: 'g9', interviewRound: 'Pre-screen' })] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const task = openTasks().find((one) => one.id === application().interviewTask?.taskId)!;
      assert.equal(task.text, 'Schedule Oracle pre-screen (Software Engineer)');
      assert.equal(task.dueTimeStart, undefined);
      assert.deepEqual(milestones().all, []);
    });
  });
});

test('a New York day and time is the same instant whatever zone the server runs in', async () => {
  const { newYorkInstant, newYorkDayTime } = await import('../src/app/api/jobs/thread/happened');
  assert.equal(newYorkInstant('2026-12-14', '11:00').toISOString(), MEETING_UTC);
  assert.equal(newYorkInstant('2026-07-14', '11:00').toISOString(), '2026-07-14T15:00:00.000Z', 'daylight time');
  assert.deepEqual(newYorkDayTime('2026-12-15T03:30:00Z'), { day: '2026-12-14', time: '22:30' });
  assert.equal(newYorkDayTime('not a time'), null);
});
