import assert from 'node:assert/strict';
import { after, beforeEach, mock, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

// What a finished step may not lose or invent: a task and its work come back as they were, a next step Adamya changed
// stays, nothing is made twice, and only the interview itself counts as the interview. Runs on a temp data dir.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-task-steps-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
const jobsDir = path.join(root, 'jobs');
Object.assign(process.env, {
  BACKEND_DATA_DIR: backend, JOB_APPLICATION_JOBS_DIR: jobsDir, JOB_APPLICATION_RESUME_DIR: path.join(root, 'resumes'),
  OPENCLAW_CLI_PATH: path.join(root, 'missing-openclaw-cli.mjs'), OPENCLAW_COMPASS_DIR: path.join(root, 'no-compass'), BRIEF_AGENT_DISABLED: '1', LATE_CHECK_DISABLED: '1',
});
after(() => { mock.timers.reset(); rmSync(root, { recursive: true, force: true }); });

const write = (file: string, data: unknown) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 2)); };
/** It is this day and time in New York. */
const at = (day: string, clock: string) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(`${day}T${clock}:00-05:00`) }); };
type Answer = { status: number; body: { success?: boolean; error?: string; taskId?: string; data?: Record<string, unknown> & { advanced?: { doneTaskId: string; nextTaskId: string | null } } } };
async function post(route: string, body: unknown): Promise<Answer> {
  const { POST } = await import(`../src/app/api/${route}/route.ts`);
  const response = await POST(new NextRequest('http://localhost:3000/x', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', host: 'localhost:3000' }, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
}
const store = await import('../src/app/api/tasks/today/today-store-utils.ts');
const open = () => store.readGeneralTasks('have-to-do').tasks;
const task = (id: string) => open().find((one) => one.id === id);
const texts = () => open().map((one) => one.text);
const doneAt = (id: string) => store.readCompletedTaskIndex().tasks[id]?.completedAt;
const add = async (text: string, fields: Record<string, unknown> = {}) => (await post('tasks/add', { task: text, listType: 'have-to-do', ...fields })).body.taskId!;
const press = (taskId: string, date: string) => post('tasks/today/complete', { taskId, listType: 'have-to-do', date });
const finish = (taskId: string, more: Record<string, unknown> = {}) => post('tasks/progress', { taskId, did: 'Sent it.', stepDone: { hisWords: 'I did it' }, ...more });
/** What OpenClaw found, without a word of his: a card. */
const found = (taskId: string, proof = 'Email “Received”', more: Record<string, unknown> = {}) => finish(taskId, { stepDone: { proof }, ...more });
type Card = { id: string; taskId: string; status: string; card?: object; proposal?: { completedAt?: string; evidence: string[]; next?: { kind: string; text?: string } } };
const cards = async () => ((await (await (await import('../src/app/api/tasks/late-check/route.ts')).GET()).json()) as { data: { records: Card[] } }).data.records.filter((one) => one.card && one.status === 'proposed');
const answer = (id: string, action: 'accept' | 'decline') => post('tasks/late-check', { action, id }) as Promise<{ status: number; body: Answer['body'] & { undo?: Record<string, unknown> } }>;
const undo = (taskId: string) => post('tasks/steps/undo', { taskId });
const WALK = { text: 'Walk through', dueDate: '2026-12-26', dueTimeStart: '16:00' };

beforeEach(() => {
  for (const dir of [backend, jobsDir]) rmSync(dir, { recursive: true, force: true });
  for (const list of ['have-to-do', 'want-to-do']) write(path.join(tasksDir, `${list}.json`), { _comment: '', tasks: [] });
  at('2026-12-22', '10:00');
});

test('finished at a past day and undone, a task is what it was just before, not that day’s copy of it', async () => {
  at('2026-12-20', '10:00');
  const id = await add('Send the lease form', { dueDate: '2026-12-20', dueTimeStart: '17:00', notesMarkdown: 'Old note' });
  at('2026-12-21', '10:00');
  await post('tasks/update', { taskId: id, listType: 'have-to-do', dueDate: '2026-12-28', dueTimeStart: '17:00', notesMarkdown: 'Old note\n\nGate code 4411' });
  at('2026-12-22', '10:00');
  await finish(id, { stepDone: { at: '2026-12-20T18:00:00-05:00', hisWords: 'I sent it on Sunday' } });
  assert.match(store.readCompletedTaskIndex().tasks[id].notesMarkdown ?? '', /Gate code 4411/);
  await undo(id);
  assert.deepEqual([task(id)?.dueDate, /Gate code 4411[^]*Sent it/.test(task(id)?.notesMarkdown ?? '')], ['2026-12-28', true]);
});

test('Done on a day’s list: a daily task stays on the list, also when that day is ticked after it stopped being daily', async () => {
  const daily = await add('Stretch', { isDaily: true, dueDate: '2026-12-22' });
  assert.equal((await press(daily, '2026-12-22')).body.success, true);
  assert.ok(task(daily));
  await press(daily, '2026-12-22');
  at('2026-12-23', '10:00');
  await post('tasks/update', { taskId: daily, listType: 'have-to-do', isDaily: false });
  assert.equal((await press(daily, '2026-12-22')).body.success, true);
  assert.ok(task(daily));
});

test('with no time said, a deadline is finished now, and what was booked from one time to another at its end', async () => {
  const form = await add('Submit the form', { dueDate: '2026-12-18', dueTimeStart: '17:00' });
  const visit = await add('Dentist', { dueDate: '2026-12-21', dueTimeStart: '09:00', dueTimeEnd: '10:00' });
  await finish(form);
  await finish(visit);
  assert.deepEqual([doneAt(form), doneAt(visit)], ['2026-12-22T15:00:00.000Z', '2026-12-21T15:00:00.000Z']);
});

for (const [what, change] of [
  ['a subtask', (id: string) => post('tasks/add', { task: 'Bring the keys', listType: 'have-to-do', parentTaskId: id })],
  ['a note', (id: string) => post('tasks/update', { taskId: id, listType: 'have-to-do', notesMarkdown: 'Ask about the deposit' })],
  ['another time', (id: string) => post('tasks/update', { taskId: id, listType: 'have-to-do', dueDate: '2026-12-26', dueTimeStart: '17:00' })],
  ['another text', (id: string) => post('tasks/update', { taskId: id, listType: 'have-to-do', newText: 'Walk through with Dana' })],
  ['a task merged into it', async (id: string) => post('tasks/merge', { action: 'merge', fromId: await add('Measure the rooms'), intoId: id })],
] as const) {
  test(`Undo leaves a next task that got ${what}, says so, and finishing again leads to it`, async () => {
    const id = await add('Give notice');
    const next = (await finish(id, { nextStep: WALK })).body.data!.advanced!.nextTaskId!;
    const changed = await change(next);
    assert.ok(changed.status < 400 && changed.body.success !== false, JSON.stringify(changed.body));
    const { body } = await undo(id);
    assert.ok(task(id) && task(next), `left: ${texts().join(', ')}`);
    assert.deepEqual([body.data?.removedTaskId, body.data?.keptTaskId], [null, next]);
    assert.match(String(body.data?.kept), /^“Walk through.*” stays, because it was changed since$/);
    if (what !== 'another time') assert.equal((await finish(id, { nextStep: WALK })).body.data!.advanced!.nextTaskId, next);
  });
}

test('an unchanged next task goes with Undo, also when its time was sent again', async () => {
  const id = await add('Give notice');
  await finish(id, { nextStep: WALK });
  await finish(id, { nextStep: { ...WALK, dueTimeStart: '18:00' } });
  await undo(id);
  assert.deepEqual(texts(), ['Give notice']);
});

test('finished, reopened by hand and finished again: one next task, which Undo still takes away', async () => {
  const id = await add('Give notice');
  const { nextTaskId } = (await finish(id, { nextStep: WALK })).body.data!.advanced!;
  await press(id, '2026-12-22');
  assert.equal((await finish(id, { nextStep: WALK })).body.data!.advanced!.nextTaskId, nextTaskId);
  assert.deepEqual(texts(), ['Walk through']);
  await undo(id);
  assert.deepEqual(texts(), ['Give notice']);
});

test('an old Undo does nothing once he reopened the step and finished it himself, and is not offered', async () => {
  const { readMoves } = await import('../src/app/api/tasks/steps/store.ts');
  const { loadSunrise } = await import('../src/app/api/tasks/sunrise/load.ts');
  const id = await add('Give notice');
  await finish(id, { nextStep: WALK });
  await press(id, '2026-12-22');
  at('2026-12-22', '11:00');
  await press(id, '2026-12-22');
  const { status, body } = await undo(id);
  assert.deepEqual([status, body.error], [409, '“Give notice” was opened again since, so there is nothing to take back any more.']);
  assert.deepEqual([texts(), !!doneAt(id), !!readMoves()[id]], [['Walk through'], true, true]);
  assert.doesNotMatch(JSON.stringify(loadSunrise(new Date())), /"undoable":true/);
});

test('Undo brings back OpenClaw’s work on the task: hands off, or a draft to approve, but never a run’s lease', async () => {
  const work = await import('../src/app/api/tasks/work/actions.ts');
  const records = async () => (await import('../src/app/api/tasks/work/store.ts')).readTaskWorkFile().records;
  const [off, draft, running] = [await add('Email Dana'), await add('Order the chair'), await add('Book the van')];
  work.handTaskWork(off, false);
  work.handTaskWork(draft, true);
  const token = work.claimTaskWork()!.lease.token;
  work.updateTaskWork({ action: 'propose', taskId: draft, token, approvals: [{ text: 'Send this?', detail: { to: 'sales@chairs.example', body: 'Hello' } }] });
  work.handTaskWork(running, true);
  assert.equal(work.claimTaskWork()!.taskId, running);
  for (const id of [off, draft, running]) assert.equal((await finish(id)).status, 200);
  at('2026-12-22', '11:00');
  work.reconcileTaskWork();
  assert.deepEqual(await records(), {});
  for (const id of [off, draft, running]) await undo(id);
  const back = await records();
  assert.deepEqual([back[off]?.status, back[draft]?.status, back[draft]?.items[0]?.detail?.body, back[running]?.status, back[running]?.lease], ['off', 'needs-you', 'Hello', 'queued', undefined]);
});

test('a record he made since is left as it is', async () => {
  const work = await import('../src/app/api/tasks/work/actions.ts');
  const { mutateTaskWork, readTaskWorkFile } = await import('../src/app/api/tasks/work/store.ts');
  const id = await add('Email Dana');
  work.handTaskWork(id, true);
  await finish(id);
  mutateTaskWork((data) => { data.records[id] = { ...data.records[id], grant: 'watch' }; });
  await undo(id);
  assert.equal(readTaskWorkFile().records[id].grant, 'watch');
});

test('a day that does not exist is refused', async () => {
  const id = await add('Give notice');
  assert.equal((await finish(id, { nextStep: { ...WALK, dueDate: '2027-02-31' } })).status, 400);
  assert.ok(task(id));
  assert.equal((await finish(id, { nextStep: { ...WALK, dueDate: '2028-02-29' } })).status, 200);
});

test('the next task cannot be made: the step has its Undo, and the same call again makes one', async () => {
  const blocked = path.join(backend, 'journal', '2026-12-26.json');
  const { readMoves } = await import('../src/app/api/tasks/steps/store.ts');
  const id = await add('Give notice');
  const fails = async () => {
    mkdirSync(blocked, { recursive: true });
    const { status, body } = await finish(id, { nextStep: WALK });
    rmSync(blocked, { recursive: true });
    assert.deepEqual([status, body.error], [500, '“Give notice” is done, but what follows it could not be set. Try the same again: only that is left to do.']);
    assert.deepEqual([texts(), !!doneAt(id), !!readMoves()[id]?.receipt], [[], true, true]);
  };
  await fails();
  await undo(id);
  assert.deepEqual(texts(), ['Give notice']);
  await fails();
  assert.equal((await finish(id, { nextStep: WALK })).status, 200);
  assert.deepEqual(texts(), ['Walk through']);
  await undo(id);
  assert.deepEqual(texts(), ['Give notice']);
});

test('his yes to “done, then a wait” on a task he took back finishes it and says the wait is not kept', async () => {
  const late = await import('../src/app/api/tasks/late-check/run.ts');
  const work = await import('../src/app/api/tasks/work/actions.ts');
  const id = await add('Ask Dana for the date', { dueDate: '2026-12-18' });
  work.handTaskWork(id, false);
  const now = new Date();
  write(path.join(tasksDir, 'late-checks.json'), { records: [] });
  const started = late.startLateCheck(id, { auto: false }, now);
  assert.ok(started.ok);
  const { mutateLate } = { mutateLate: await import('../src/app/api/tasks/late-check/store.ts') };
  mutateLate.updateLateCheck(started.record.id, (record) => ({
    ...record, status: 'proposed', proposal: { verdict: 'done', completedAt: '2026-12-21T17:00:00.000Z', reason: 'The email went out.', evidence: ['Sent mail'], next: { kind: 'wait', on: 'Dana, for the date' } },
  }), now);
  const accepted = await late.acceptLateCheck(started.record.id, now);
  assert.ok(accepted.ok, JSON.stringify(accepted));
  assert.match(accepted.record.receipt ?? '', /^Marked done at .*\. The wait on Dana, for the date is not kept: you took this back from OpenClaw$/);
  assert.equal(doneAt(id), '2026-12-21T17:00:00.000Z');
});

// ───────────── what OpenClaw found: a card ─────────────
test('evidence changes nothing on a task of any kind and puts one card up; his Done makes the whole move, and Undo takes it back', async () => {
  const work = await import('../src/app/api/tasks/work/actions.ts');
  const { readTaskWorkFile } = await import('../src/app/api/tasks/work/store.ts');
  const dated = await add('Give notice', { dueDate: '2026-12-28', notesMarkdown: 'Old note' });
  const undated = await add('Order the chair');
  const off = await add('Email Dana');
  work.handTaskWork(off, false);
  const before = [open(), readTaskWorkFile().records];
  for (const id of [dated, undated, off]) {
    const { status, body } = await found(id, 'Email “Received”', { nextStep: WALK });
    assert.equal(status, 200, body.error);
    assert.equal(body.data?.advanced, null);
    assert.match(String(body.data?.asked), /Looks done\. Next: “Walk through”.*Email “Received”/);
  }
  assert.deepEqual([open(), readTaskWorkFile().records], before);
  await found(dated);
  const shown = await cards();
  assert.deepEqual(shown.map((one) => one.taskId), [dated, undated, off]);
  assert.deepEqual([shown[0].proposal?.evidence, shown[0].proposal?.next?.text, shown[0].proposal?.completedAt], [['Email “Received”'], 'Walk through', undefined]);

  at('2026-12-22', '11:00');
  const { body } = await answer(shown[0].id, 'accept');
  assert.equal(body.success, true, body.error);
  // Finished by the time it was found, not at his click.
  assert.equal(doneAt(dated), '2026-12-22T15:00:00.000Z');
  assert.match(store.readCompletedTaskIndex().tasks[dated].notesMarkdown ?? '', /Old note[^]*Sent it/);
  assert.ok(texts().includes('Walk through'));
  assert.equal((await post('tasks/done-at/undo', body.undo)).status, 200);
  assert.deepEqual(texts().sort(), ['Email Dana', 'Give notice', 'Order the chair']);
  assert.equal(task(dated)?.dueDate, '2026-12-28');
});

test('Not yet leaves the task as it was; the same evidence is refused, also in other case and punctuation, and new evidence is asked', async () => {
  const id = await add('Give notice', { notesMarkdown: 'Old note' });
  const before = open();
  await found(id);
  await answer((await cards())[0].id, 'decline');
  assert.deepEqual([open(), await cards()], [before, []]);
  const again = await found(id, 'email "received".');
  assert.equal(again.status, 409);
  assert.match(again.body.error ?? '', /Nothing was recorded.*answered Not yet/);
  assert.deepEqual([open(), await cards()], [before, []]);
  assert.equal((await found(id, 'Dana wrote “thanks, got the notice”')).status, 200);
  assert.equal((await cards()).length, 1);
});

test('new evidence updates the open card, and joins an overdue check that is still running, whose late answer is ignored', async () => {
  const late = await import('../src/app/api/tasks/late-check/run.ts');
  const id = await add('Give notice', { dueDate: '2026-12-18' });
  const started = late.startLateCheck(id, { auto: false }, new Date());
  assert.ok(started.ok);
  await found(id, 'Email “Received”', { nothingFollows: true });
  await found(id, 'Portal: notice on file');
  const [one, ...rest] = await cards();
  assert.deepEqual([rest.length, one.id, one.proposal?.evidence, one.proposal?.next?.kind], [0, started.record.id, ['Portal: notice on file', 'Email “Received”'], 'nothing']);
  // A new check would close the card unanswered.
  assert.equal(late.startLateCheck(id, { auto: false }, new Date()).ok, false);
  await answer(one.id, 'decline');
  for (const proof of ['Email “Received”', 'Portal: notice on file']) assert.equal((await found(id, proof)).status, 409, proof);
});

test('the card goes when the task is finished, let go or merged some other way', async () => {
  const [ticked, gone, merged, into] = [await add('Give notice'), await add('Order the chair'), await add('Email Dana'), await add('Write to Dana')];
  for (const id of [ticked, gone, merged]) await found(id);
  assert.equal((await cards()).length, 3);
  await press(ticked, '2026-12-22');
  assert.equal((await post('tasks/let-go', { taskId: gone, listType: 'have-to-do', reason: 'Not needed' })).status, 200);
  await post('tasks/merge', { action: 'merge', fromId: merged, intoId: into });
  assert.deepEqual(await cards(), []);
});

test('what his Done would be refused for is refused when it is proposed, and nothing is asked', async () => {
  const id = await add('Give notice');
  const parent = await add('Move out');
  await add('Return the keys', { parentTaskId: parent });
  const visit = await add('Dentist', { dueDate: '2026-12-23', dueTimeStart: '09:00', dueTimeEnd: '10:00' });
  for (const [taskId, more, status] of [[id, { nextStep: { ...WALK, dueDate: '2027-02-31' } }, 400], [parent, {}, 409], [visit, {}, 409], [id, { stepDone: { proof: ' ' } }, 400]] as const) {
    const { status: got, body } = await found(taskId, undefined, more);
    assert.equal(got, status, body.error);
  }
  assert.deepEqual(await cards(), []);
});

test('only his quoted word finishes a task at once, and the answer tells the two apart', async () => {
  const [his, seen] = [await add('Give notice'), await add('Order the chair')];
  const said = (await finish(his, { stepDone: { hisWords: 'I gave notice', proof: 'Sent mail' } })).body.data!;
  assert.deepEqual([said.asked, said.advanced?.doneTaskId, !!doneAt(his)], [null, his, true]);
  const asked = (await finish(seen, { stepDone: { hisWords: '', proof: 'Adamya said “I ordered it”' } })).body.data!;
  assert.deepEqual([!!asked.asked, asked.advanced, !!doneAt(seen)], [true, null, false]);
});

test('a card and the worker’s own “looks done” are shown as one', async () => {
  const work = await import('../src/app/api/tasks/work/actions.ts');
  const id = await add('Email Dana');
  work.handTaskWork(id, true);
  const token = work.claimTaskWork()!.lease.token;
  const result = work.updateTaskWork({ action: 'looks-done', taskId: id, token, text: 'the mail was sent' });
  const waiting = () => work.taskWorkOverview().needsYou.filter((one) => one.taskId === id).length;
  assert.equal(waiting(), 1, JSON.stringify(result));
  await found(id);
  assert.deepEqual([waiting(), (await cards()).length], [0, 1]);
  await answer((await cards())[0].id, 'decline');
  assert.equal(waiting(), 1);
});

// ───────────── a job ─────────────

const JOB = 'job-lv';
const SCREEN = { id: 'screen', text: 'Attend Lakeview Systems pre-screen', dueDate: '2026-12-22', dueTimeStart: '11:00', dueTimeEnd: '11:30' };
const PREP = { id: 'prep', text: 'Prepare for the Lakeview Systems interview', dueDate: '2026-12-22', dueTimeStart: '09:00', notesMarkdown: '[casebook](/jobs/interviews?process=listing:lv)' };
type Step = { taskId: string; kind: string; createdAt: string; meeting?: boolean };
/** Lakeview Systems interviews him: `tasks` are open, `stored` are the steps the application itself keeps. */
function job(tasks: Record<string, unknown>[], stored: Step[] = [{ taskId: 'screen', kind: 'interview', createdAt: '2026-12-10T15:00:00Z', meeting: true }]) {
  write(path.join(jobsDir, 'listings.json'), { schemaVersion: 2, listings: [{ id: 'lv', company: 'Lakeview Systems', positionTitle: 'Engineer', location: 'Remote', salary: 'n', link: 'https://jobs.example/lv', savedAt: '2026-12-01T17:00:00Z' }] });
  write(path.join(jobsDir, 'applications.json'), { schemaVersion: 3, applications: { lv: {
    listingId: 'lv', status: 'submitted', resumeVariant: 'mle', attemptCount: 1, statusHistory: [], questions: [], createdAt: '2026-12-02T03:00:00Z', updatedAt: '2026-12-02T03:00:00Z',
    submittedAt: '2026-12-02T03:00:00Z', employerStage: 'interview', employerUpdates: [], stepTasks: stored,
  } } });
  write(path.join(jobsDir, 'finished-steps.json'), { version: 1, since: '2026-12-22T11:00:00.000Z', before: [], steps: {} });
  write(path.join(jobsDir, 'threads.json'), { version: 1, threads: { lv: { adoptedAt: '2026-12-10T00:00:00Z', steps: tasks.map((one) => one.id) } } });
  write(path.join(tasksDir, 'have-to-do.json'), { _comment: '', tasks });
  write(path.join(tasksDir, 'want-to-do.json'), { _comment: '', tasks: [] });
}
const milestones = () => {
  const file = path.join(jobsDir, 'overview-metadata.json');
  return existsSync(file) ? ((JSON.parse(readFileSync(file, 'utf-8')).milestones?.lv ?? []) as { kind: string; taskId?: string }[]).map((one) => `${one.kind}:${one.taskId}`) : [];
};
async function pass() {
  const asked = (await import('../src/app/api/jobs/thread/finished.ts')).settleFinishedSteps();
  (await import('../src/app/api/jobs/thread/took-place.ts')).askPassedMeetings();
  return asked;
}
const questions = async () => ((await import('../src/app/api/tasks/work/store.ts')).readTaskWorkFile().records[JOB]?.items ?? []).filter((item) => item.status === 'pending').map((item) => item.step?.taskId);

test('a prep task is not the interview: it is not asked about, and done it does not say the round was held', async () => {
  at('2026-12-22', '08:00');
  job([SCREEN, PREP]);
  const { recordInterviewScheduled } = await import('../src/app/api/jobs/thread/happened.ts');
  recordInterviewScheduled('lv', 'screen', new Date('2026-12-22T11:00:00-05:00'));
  at('2026-12-22', '10:40');
  await pass();
  assert.deepEqual(await questions(), []);
  await press('prep', '2026-12-22');
  await pass();
  at('2026-12-22', '12:10');
  await pass();
  assert.deepEqual([await questions(), milestones().filter((one) => /completed/.test(one))], [['screen'], []]);
  const { loadThread } = await import('../src/app/api/jobs/thread/load.ts');
  assert.deepEqual(loadThread(JOB)!.rounds.map((round) => round.state), ['unconfirmed']);
});

test('what follows the interview is an interview only when its words say so; what follows booking one is', async () => {
  const kinds = async (text: string, booking = false) => {
    rmSync(backend, { recursive: true, force: true });
    at('2026-12-22', '12:00');
    job([booking ? { ...SCREEN, text: 'Schedule Lakeview Systems pre-screen', dueTimeStart: undefined, dueTimeEnd: undefined } : SCREEN],
      [{ taskId: 'screen', kind: 'interview', createdAt: '2026-12-10T15:00:00Z', ...(booking ? {} : { meeting: true }) }]);
    const { body } = await finish(JOB, { stepDone: { taskId: 'screen', proof: 'The transcript' }, nextStep: { text, dueDate: '2026-12-23', dueTimeStart: '17:00' } });
    assert.ok(body.data, body.error);
    const { applications } = JSON.parse(readFileSync(path.join(jobsDir, 'applications.json'), 'utf-8'));
    return applications.lv.stepTasks.find((one: Step) => one.taskId === body.data!.advanced!.nextTaskId).kind;
  };
  assert.equal(await kinds('Send thank-you note to Priya'), 'other');
  assert.equal(await kinds('Prepare for the Lakeview Systems technical interview'), 'other');
  assert.equal(await kinds('Attend the technical interview'), 'interview');
  assert.equal(await kinds('Lakeview Systems with Priya', true), 'interview');
  assert.equal(await kinds('Prepare for the pre-screen', true), 'other');
});

test('the words that say the meeting itself, and the near misses that do not', async () => {
  const { saysMeeting } = await import('../src/lib/interviews/thread.ts');
  const meeting = [
    'Lakeview Systems Virtual Recruiter Screen (Research Engineer, Notes team)', 'Attend Lakeview Systems pre-screen (Software Engineer)', 'Lakeview Systems intro chat',
    'Interview with Lakeview Systems', 'Technical phone screen: Lakeview Systems', 'Call with Priya Raman (Lakeview Systems)', 'Interview for the Research Engineer role',
    'Follow-up call with Priya', 'Research Engineer interview: Lakeview Systems', '[Lakeview Systems] Final round', 'Block phone screen', 'Booking.com interview', 'Phone call from the recruiter',
  ];
  const not = [
    'Prepare for the Lakeview Systems interview', 'Interview prep: Lakeview Systems', 'Mock interview with a friend', 'Send thank-you note after the Lakeview Systems call',
    'Follow up after the Lakeview Systems call', 'Research Lakeview Systems before the screen', 'Schedule Lakeview Systems pre-screen', 'Book the phone screen', 'Reschedule the Lakeview Systems screen',
    'Pick a time for the Lakeview Systems call', 'Notes from the Lakeview Systems interview', 'Call the leasing office', 'Call Priya back', 'Lakeview Systems: schedule the phone screen',
    'Lakeview Systems interview notes', 'Lakeview Systems interview questions', 'Block time for the interview', 'Leave for the interview', 'Lunch before the interview', 'Lakeview Systems OA', 'Email the code sample',
  ];
  assert.deepEqual([meeting.filter((text) => !saysMeeting(text)), not.filter(saysMeeting)], [[], []]);
});

const CHAT = { ...SCREEN, id: 'chat', text: 'Lakeview Systems Virtual Recruiter Screen (Engineer)', notesMarkdown: PREP.notesMarkdown };
const held = () => milestones().filter((one) => /completed/.test(one));

test('a screen a chat wrote down as a task, never stored on the application, is asked about once and is the round held', async () => {
  at('2026-12-22', '08:00');
  job([CHAT, { ...PREP, dueTimeEnd: '10:00' }], []);
  // The task was only just written: the job's thread does not have it yet.
  write(path.join(jobsDir, 'threads.json'), { version: 1, threads: { lv: { adoptedAt: '2026-12-10T00:00:00Z', steps: [] } } });
  at('2026-12-22', '12:10');
  await pass();
  await pass();
  assert.deepEqual(await questions(), ['chat']);
  await finish(JOB, { stepDone: { taskId: 'chat', proof: 'The transcript' }, nothingFollows: true });
  await press('prep', '2026-12-22');
  await pass();
  assert.deepEqual([doneAt('chat'), held()], ['2026-12-22T16:30:00.000Z', ['interview-completed:chat']]);
});

test('with only a start, or stored as something else, a task is not asked about; a start alone is still when it took place', async () => {
  for (const [fields, stored] of [[{ dueTimeEnd: undefined }, []], [{}, [{ taskId: 'chat', kind: 'other', createdAt: '2026-12-10T15:00:00Z' }]]] as [object, Step[]][]) {
    rmSync(backend, { recursive: true, force: true });
    rmSync(path.join(jobsDir, 'overview-metadata.json'), { force: true });
    at('2026-12-22', '14:00');
    job([{ ...CHAT, ...fields }], stored);
    await pass();
    assert.deepEqual(await questions(), []);
    await finish(JOB, { stepDone: { taskId: 'chat', proof: 'The transcript' }, nothingFollows: true });
    assert.deepEqual([doneAt('chat'), held()], [`2026-12-22T16:${stored.length ? '30' : '00'}:00.000Z`, []]);
  }
});

test('a meeting both an email and a chat wrote down is asked about once, also after its step is done', async () => {
  at('2026-12-22', '12:10');
  job([CHAT, SCREEN]);
  await pass();
  assert.deepEqual(await questions(), ['screen']);
  await press('screen', '2026-12-22');
  await pass();
  await pass();
  assert.deepEqual(await questions(), []);
});

test('a finished step whose next step was finished with nothing after it is not looked into', async () => {
  at('2026-12-22', '08:00');
  job([SCREEN]);
  at('2026-12-22', '12:01');
  const { nextTaskId } = (await finish(JOB, { stepDone: { taskId: 'screen', proof: 'The transcript' }, nextStep: { text: 'Email the code sample', dueDate: '2026-12-23' } })).body.data!.advanced!;
  at('2026-12-22', '12:03');
  await finish(JOB, { stepDone: { taskId: nextTaskId, proof: 'Sent mail' }, nothingFollows: true });
  at('2026-12-22', '12:05');
  assert.deepEqual(await pass(), []);
});

test('a step the last move led to is looked into when it is done and nothing was said after it', async () => {
  at('2026-12-22', '08:00');
  job([SCREEN]);
  at('2026-12-22', '12:01');
  const { nextTaskId } = (await finish(JOB, { stepDone: { taskId: 'screen', proof: 'The transcript' }, nextStep: { text: 'Email the code sample', dueDate: '2026-12-22' } })).body.data!.advanced!;
  await pass();
  at('2026-12-22', '12:30');
  await press(nextTaskId!, '2026-12-22');
  assert.deepEqual(await pass(), [nextTaskId]);
});

test('a job’s next step that got a note stays with its ties, and one that could not be made leaves none', async () => {
  const stored = () => JSON.parse(readFileSync(path.join(jobsDir, 'applications.json'), 'utf-8')).applications.lv.stepTasks.map((one: Step) => one.taskId);
  const next = { text: 'Attend the technical interview', dueDate: '2026-12-26', dueTimeStart: '16:00' };
  at('2026-12-22', '12:00');
  job([SCREEN]);
  const send = () => finish(JOB, { stepDone: { taskId: 'screen', proof: 'The transcript' }, nextStep: next });
  const blocked = path.join(backend, 'journal', '2026-12-26.json');
  mkdirSync(blocked, { recursive: true });
  assert.equal((await send()).status, 500);
  rmSync(blocked, { recursive: true });
  assert.deepEqual([stored(), texts()], [['screen'], []]);
  const { nextTaskId } = (await send()).body.data!.advanced!;
  assert.deepEqual(stored(), ['screen', nextTaskId]);
  await post('tasks/update', { taskId: nextTaskId, listType: 'have-to-do', notesMarkdown: `${task(nextTaskId!)!.notesMarkdown}\n\nAsk about the team` });
  const { body } = await post('jobs/thread/advance/undo', { listingId: 'lv' });
  assert.equal(body.data?.keptTaskId, nextTaskId);
  assert.deepEqual([stored(), texts().sort(), milestones()], [['screen', nextTaskId], [SCREEN.text, next.text], [`interview-scheduled:${nextTaskId}`]]);
});

test('a plain task finished through his yes, whose next step failed, is moved on by his yes again', async () => {
  const { finishOnYes } = await import('../src/app/api/tasks/steps/yes.ts');
  const id = await add('Give notice');
  const yes = () => finishOnYes({ taskId: id, listType: 'have-to-do', completedAt: new Date('2026-12-21T17:00:00Z'), evidence: 'Sent mail', next: { kind: 'step', ...WALK } });
  const blocked = path.join(backend, 'journal', '2026-12-26.json');
  mkdirSync(blocked, { recursive: true });
  assert.equal((await yes()).ok, false);
  rmSync(blocked, { recursive: true });
  assert.equal((await yes()).ok, true);
  assert.deepEqual(texts(), ['Walk through']);
});

test('a job’s old Undo is refused, and not offered in its workspace, once he finished the reopened step himself', async () => {
  const { loadThread } = await import('../src/app/api/jobs/thread/load.ts');
  at('2026-12-22', '12:00');
  job([SCREEN]);
  await finish(JOB, { stepDone: { taskId: 'screen', proof: 'The transcript' }, nextStep: { text: 'Attend the technical interview', dueDate: '2026-12-26' } });
  assert.equal(loadThread(JOB)!.lastAdvance?.undoable, true);
  await press('screen', '2026-12-22');
  await press('screen', '2026-12-22');
  assert.equal(loadThread(JOB)!.lastAdvance?.undoable, false);
  assert.equal((await post('jobs/thread/advance/undo', { listingId: 'lv' })).status, 409);
  assert.deepEqual(texts(), ['Attend the technical interview']);
});
