import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { LateCheckDeps } from '../src/app/api/tasks/late-check/run';
import type { LateRecordRef } from '../src/lib/late-check';

// OpenClaw's check on an overdue task: what it is asked, how its answer is read, how often it runs by itself, and
// what accepting each verdict changes. Nothing here calls OpenClaw: the runner gets an injected turn.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-late-check-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
process.env.BACKEND_DATA_DIR = backend;
process.env.JOB_APPLICATION_JOBS_DIR = path.join(root, 'jobs');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.BRIEF_AGENT_DISABLED = '1';
process.env.TASK_WORKER_DISABLED = '1';
delete process.env.LATE_CHECK_DISABLED;

let lib: typeof import('../src/lib/late-check');
let run: typeof import('../src/app/api/tasks/late-check/run');
let store: typeof import('../src/app/api/tasks/late-check/store');
let route: typeof import('../src/app/api/tasks/late-check/route');

const H = 36e5, D = 864e5;
const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysFrom = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());

before(async () => {
  lib = await import('../src/lib/late-check');
  run = await import('../src/app/api/tasks/late-check/run');
  store = await import('../src/app/api/tasks/late-check/store');
  route = await import('../src/app/api/tasks/late-check/route');
});

describe('the reply', () => {
  const now = new Date(2026, 10, 30, 12, 0);

  test('each verdict, with what it needs', () => {
    const done = lib.validateLateCheckReply({ verdict: 'done', completedAt: '2026-11-18T21:12:00-05:00', reason: 'Submitted on Canvas.', evidence: ['Canvas: submitted Nov 18, 9:12 PM'] }, now);
    assert.deepEqual(done, { ok: true, proposal: { verdict: 'done', completedAt: new Date('2026-11-18T21:12:00-05:00').toISOString(), reason: 'Submitted on Canvas.', evidence: ['Canvas: submitted Nov 18, 9:12 PM'] } });
    const letGo = lib.validateLateCheckReply({ verdict: 'Let-Go', reason: 'The quiz closed Nov 20.', evidence: [] }, now);
    assert.deepEqual(letGo, { ok: true, proposal: { verdict: 'let-go', reason: 'The quiz closed Nov 20.', evidence: [] } });
    const newDate = lib.validateLateCheckReply({ verdict: 'new-date', dueDate: '2026-11-30', reason: 'Late work is open until Nov 30 (syllabus).' }, now);
    assert.deepEqual(newDate, { ok: true, proposal: { verdict: 'new-date', dueDate: '2026-11-30', reason: 'Late work is open until Nov 30 (syllabus).', evidence: [] } });
    const keep = lib.validateLateCheckReply({ verdict: 'keep', reason: 'I could not open Canvas.', evidence: null, completedAt: '2026-11-01T00:00:00Z' }, now);
    assert.deepEqual(keep, { ok: true, proposal: { verdict: 'keep', reason: 'I could not open Canvas.', evidence: [] } });
  });

  test('a future finish, a past date or a missing field is refused', () => {
    const bad = (raw: unknown) => {
      const r = lib.validateLateCheckReply(raw, now);
      assert.equal(r.ok, false, JSON.stringify(raw));
    };
    bad({ verdict: 'done', completedAt: '2026-12-01T09:00:00-05:00', reason: 'x' });
    bad({ verdict: 'done', reason: 'x' });
    bad({ verdict: 'done', completedAt: 'last tuesday', reason: 'x' });
    bad({ verdict: 'done', completedAt: '2024-01-01T09:00:00-05:00', reason: 'x' });
    bad({ verdict: 'new-date', dueDate: '2026-11-29', reason: 'x' });
    bad({ verdict: 'new-date', dueDate: '2026-02-30', reason: 'x' });
    bad({ verdict: 'new-date', dueDate: 'next week', reason: 'x' });
    bad({ verdict: 'new-date', reason: 'x' });
  });

  test('junk is refused', () => {
    for (const raw of [null, 'keep', [], {}, { verdict: 'maybe', reason: 'x' }, { verdict: 'keep' }, { verdict: 'keep', reason: '   ' }, { verdict: 'keep', reason: 'x', evidence: 'one line' }]) {
      assert.equal(lib.validateLateCheckReply(raw, now).ok, false, JSON.stringify(raw));
    }
  });

  test('long reasons and evidence are cut to size; a fenced reply is read', async () => {
    const { extractJsonObject } = await import('../src/lib/done-at');
    const raw = extractJsonObject('```json\n' + JSON.stringify({ verdict: 'keep', reason: `${'a'.repeat(300)}`, evidence: ['1', '2', '3', '4', '5', 'x'.repeat(200)] }) + '\n```');
    const r = lib.validateLateCheckReply(raw, now);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.proposal.reason.length, 240);
    assert.deepEqual(r.proposal.evidence, ['1', '2', '3', '4']);
    const long = lib.validateLateCheckReply({ verdict: 'keep', reason: 'r', evidence: ['x'.repeat(200)] }, now);
    assert.ok(long.ok && long.proposal.evidence[0].length === 160);
  });

  test('the prompt: read only, the brief link, the four verdicts, the start of the notes', () => {
    const prompt = lib.buildLateCheckPrompt({
      task: { title: 'Stats HW 4', notes: `Start\n${'n'.repeat(1500)}`, dueLabel: 'Fri Nov 20, 11:59 PM', overdueFor: '10 days', listType: 'have-to-do', projects: ['stats'] },
      taskId: 't 1', journalUrl: 'http://127.0.0.1:3000/', now,
    });
    assert.match(prompt, /READ ONLY/);
    assert.match(prompt, /Change NOTHING anywhere/);
    assert.match(prompt, /http:\/\/127\.0\.0\.1:3000\/api\/tasks\/brief\?id=t%201/);
    assert.match(prompt, /Was due: Fri Nov 20, 11:59 PM \(overdue for 10 days\)/);
    for (const v of ['"done"', '"let-go"', '"new-date"', '"keep"']) assert.ok(prompt.includes(`- ${v}:`), v);
    assert.match(prompt, /If you could not check anything, say so in "reason", leave "evidence" empty and answer "keep"/);
    assert.ok(prompt.includes(`Start\n${'n'.repeat(1194)}…`));
    assert.ok(!prompt.includes('n'.repeat(1200)));
  });
});

describe('which tasks it checks by itself, and how often', () => {
  const now = new Date(2026, 10, 30, 12, 0);
  const rec = (taskId: string, status: LateRecordRef['status'], ago: number, due?: string): LateRecordRef =>
    ({ taskId, status, updatedAt: new Date(now.getTime() - ago).toISOString(), ...(due ? { due } : {}) });

  test('overdue 3 days or more, not checked in 7 days, nothing open; most recently overdue first', () => {
    const overdue = [
      { taskId: 'old', hours: -40 * 24 },
      { taskId: 'young', hours: -2 * 24 },          // not 3 days yet
      { taskId: 'fresh', hours: -3 * 24 },
      { taskId: 'recent', hours: -5 * 24 },          // declined 2 days ago
      { taskId: 'week', hours: -9 * 24 },            // failed 8 days ago
      { taskId: 'waiting', hours: -10 * 24 },        // a proposal still waiting for him
      { taskId: 'thinking', hours: -11 * 24 },
      { taskId: 'keep', hours: -12 * 24 },           // a keep accepted 3 days ago
      { taskId: 'moved', hours: -4 * 24, fingerprint: 'new-due' },  // given a new date since, overdue again
    ];
    const records = [
      rec('recent', 'declined', 2 * D),
      rec('week', 'failed', 8 * D),
      rec('waiting', 'proposed', 20 * D),
      rec('thinking', 'thinking', 60_000),
      rec('keep', 'accepted', 3 * D),
      rec('moved', 'accepted', 1 * D, 'old-due'),
      rec('old', 'declined', 9 * D), rec('old', 'declined', 1 * D),  // the latest one counts
    ];
    assert.deepEqual(lib.lateAutoCandidates(overdue, records, now).map((t) => t.taskId), ['fresh', 'moved', 'week']);
  });

  test('one at a time, one per 30 minutes, 4 a day, never at night', () => {
    const base = { now, disabled: false, running: false, runs: null, candidates: 2 };
    assert.equal(lib.decideLateRun(base), 'run');
    assert.equal(lib.decideLateRun({ ...base, disabled: true }), 'disabled');
    assert.equal(lib.decideLateRun({ ...base, now: new Date(2026, 10, 30, 23, 30) }), 'quiet');
    assert.equal(lib.decideLateRun({ ...base, now: new Date(2026, 10, 30, 7, 59) }), 'quiet');
    assert.equal(lib.decideLateRun({ ...base, running: true }), 'running');
    assert.equal(lib.decideLateRun({ ...base, runs: { day: '2026-11-30', count: 1, lastAt: new Date(now.getTime() - 10 * 60_000).toISOString() } }), 'paced');
    assert.equal(lib.decideLateRun({ ...base, runs: { day: '2026-11-30', count: 4, lastAt: new Date(now.getTime() - H).toISOString() } }), 'limit');
    assert.equal(lib.decideLateRun({ ...base, runs: { day: '2026-11-29', count: 4, lastAt: new Date(now.getTime() - 20 * H).toISOString() } }), 'run');
    assert.equal(lib.decideLateRun({ ...base, candidates: 0 }), 'idle');
    assert.deepEqual(lib.countLateRun({ day: '2026-11-29', count: 4, lastAt: 'x' }, now), { day: '2026-11-30', count: 1, lastAt: now.toISOString() });
    assert.equal(lib.countLateRun({ day: '2026-11-30', count: 2, lastAt: 'x' }, now).count, 3);
  });
});

// ───────────── the runner, in a temp data dir ─────────────

const readJson = <T = Record<string, unknown>>(name: string): T => JSON.parse(readFileSync(path.join(tasksDir, name), 'utf-8')) as T;
const writeJson = (name: string, value: unknown) => {
  mkdirSync(tasksDir, { recursive: true });
  writeFileSync(path.join(tasksDir, name), JSON.stringify(value, null, 2));
};
type T = { id: string; text: string; dueDate?: string; dueTimeStart?: string; notesMarkdown?: string };
const general = (): Record<string, T> => Object.fromEntries(readJson<{ tasks: T[] }>('have-to-do.json').tasks.map((t) => [t.id, t]));

function seed(now: Date): void {
  rmSync(backend, { recursive: true, force: true });
  writeJson('have-to-do.json', { _comment: '', tasks: [
    { id: 'hw', text: '[Stats] HW 4', dueDate: day(daysFrom(now, -5)), dueTimeStart: '23:00', notesMarkdown: 'Submit on Canvas.' },
    { id: 'quiz', text: '[Stats] Quiz 3', dueDate: day(daysFrom(now, -4)) },
    { id: 'essay', text: '[Writing] Essay draft', dueDate: day(daysFrom(now, -6)), dueTimeStart: '09:00' },
    { id: 'form', text: 'Send housing form', dueDate: day(daysFrom(now, -8)) },
    { id: 'soon', text: 'Lab report', dueDate: day(daysFrom(now, 3)) },
    { id: 'nodate', text: 'Read a book' },
    { id: 'gym', text: 'Gym', isDaily: true, dueDate: day(daysFrom(now, -9)) },
  ] });
  writeJson('want-to-do.json', { _comment: '', tasks: [] });
}

function deps(reply: string | (() => string | Promise<string>), calls: { message: string; sessionKey: string }[] = [], clock?: () => Date): LateCheckDeps {
  return {
    available: () => true,
    turn: async ({ message, sessionKey }) => {
      calls.push({ message, sessionKey });
      return typeof reply === 'string' ? reply : reply();
    },
    journalUrl: 'http://127.0.0.1:3000',
    ...(clock ? { now: clock } : {}),
  };
}

const answer = (value: Record<string, unknown>) => JSON.stringify(value);

describe('checking, accepting and declining', () => {
  // The routes that apply a proposal stamp real time, so these use it.
  const now = new Date();
  beforeEach(() => seed(now));

  async function proposed(taskId: string, reply: Record<string, unknown>) {
    const started = run.startLateCheck(taskId, { auto: false }, now);
    assert.ok(started.ok, JSON.stringify(started));
    if (!started.ok) throw new Error('not started');
    assert.equal(started.record.status, 'thinking');
    await run.runLateCheckTurn(started.record.id, deps(answer(reply)));
    const record = store.readLateChecks().records.find((r) => r.id === started.record.id)!;
    assert.equal(record.status, 'proposed', JSON.stringify(record));
    return record;
  }

  test('create → thinking → proposed; the turn is told the task and gets its own cron session', async () => {
    const calls: { message: string; sessionKey: string }[] = [];
    const started = run.startLateCheck('hw', { auto: false }, now);
    assert.ok(started.ok);
    if (!started.ok) return;
    assert.deepEqual(
      { taskId: started.record.taskId, listType: started.record.listType, title: started.record.title, auto: started.record.auto },
      { taskId: 'hw', listType: 'have-to-do', title: '[Stats] HW 4', auto: false },
    );
    assert.match(started.record.sessionKey, /^agent:main:cron:journal-late-check-hw-\d+$/);
    await run.runLateCheckTurn(started.record.id, deps(answer({ verdict: 'keep', reason: 'Still open on Canvas.', evidence: ['Canvas: no submission'] }), calls));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].sessionKey, started.record.sessionKey);
    assert.match(calls[0].message, /Task: \[Stats\] HW 4/);
    assert.match(calls[0].message, /overdue for \d+ days/);
    assert.match(calls[0].message, /Submit on Canvas\./);
    const record = store.readVisibleLateChecks(now)[0];
    assert.equal(record.status, 'proposed');
    assert.equal(record.proposal?.verdict, 'keep');
  });

  test('an unreadable answer or an unreachable OpenClaw ends in failed; retry asks again', async () => {
    const started = run.startLateCheck('hw', { auto: false }, now);
    if (!started.ok) throw new Error('not started');
    await run.runLateCheckTurn(started.record.id, deps('Sorry, I could not do that.'));
    let record = store.readLateChecks().records[0];
    assert.equal(record.status, 'failed');
    assert.equal(record.error, 'OpenClaw’s answer couldn’t be read.');

    const retried = run.retryLateCheck(record.id, new Date(now.getTime() + 1000));
    assert.ok(retried.ok && retried.record.status === 'thinking' && retried.record.sessionKey !== started.record.sessionKey && !retried.record.error);
    await run.runLateCheckTurn(record.id, deps(() => { throw new Error('CLI died'); }));
    record = store.readLateChecks().records[0];
    assert.equal(record.status, 'failed');
    assert.equal(record.error, 'OpenClaw couldn’t be reached.');
  });

  test('a task that is not overdue, has no date or is not on the lists is refused; one check at a time', () => {
    assert.deepEqual(run.startLateCheck('soon', { auto: false }, now), { ok: false, code: 'not-overdue', error: 'That task is not overdue' });
    assert.equal(run.startLateCheck('nodate', { auto: false }, now).ok, false);
    assert.equal(run.startLateCheck('gym', { auto: false }, now).ok, false);
    assert.equal(run.startLateCheck('nope', { auto: false }, now).ok, false);
    assert.ok(run.startLateCheck('hw', { auto: false }, now).ok);
    const again = run.startLateCheck('hw', { auto: false }, now);
    assert.equal(!again.ok && again.code, 'busy');
    assert.equal(existsSync(path.join(tasksDir, 'late-checks.json')), true);
  });

  test('accepting done completes the task at that time', async () => {
    const finished = new Date(now.getTime() - 2 * D);
    finished.setMinutes(0, 0, 0);
    const record = await proposed('hw', { verdict: 'done', completedAt: finished.toISOString(), reason: 'Submitted on Canvas.', evidence: ['Canvas: submitted'] });
    const before = general();
    const result = await run.acceptLateCheck(record.id, now);
    assert.ok(result.ok, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.record.status, 'accepted');
    assert.match(result.record.receipt ?? '', /^Marked done at /);
    const after = general();
    assert.equal(after.hw, undefined);
    const index = readJson<{ tasks: Record<string, { completedAt: string }> }>('completed-index.json');
    assert.equal(index.tasks.hw.completedAt, finished.toISOString());
    delete before.hw;
    assert.deepEqual(after, before);
  });

  test('accepting let-go takes the task out with the reason recorded', async () => {
    const record = await proposed('quiz', { verdict: 'let-go', reason: 'The quiz closed Nov 20.', evidence: [] });
    const before = general();
    const result = await run.acceptLateCheck(record.id, now);
    assert.ok(result.ok, JSON.stringify(result));
    const after = general();
    assert.equal(after.quiz, undefined);
    delete before.quiz;
    assert.deepEqual(after, before);
    const letGo = readJson<{ records: { id: string; reason?: string }[] }>('let-go.json');
    assert.deepEqual(letGo.records.map((r) => [r.id, r.reason]), [['quiz', 'OpenClaw checked: The quiz closed Nov 20.']]);
  });

  test('accepting new-date moves the due date and keeps the time', async () => {
    const target = day(daysFrom(now, 4));
    const record = await proposed('essay', { verdict: 'new-date', dueDate: target, reason: 'The extension runs to then (email).', evidence: [] });
    const before = general();
    const result = await run.acceptLateCheck(record.id, now);
    assert.ok(result.ok, JSON.stringify(result));
    if (!result.ok) return;
    assert.match(result.record.receipt ?? '', /^Due /);
    const after = general();
    assert.deepEqual(after.essay, { ...before.essay, dueDate: target, dueTimeStart: '09:00' });
    before.essay = after.essay;
    assert.deepEqual(after, before);
    assert.equal(existsSync(path.join(tasksDir, 'let-go.json')), false);
  });

  test('accepting keep, or declining, changes nothing', async () => {
    const before = readFileSync(path.join(tasksDir, 'have-to-do.json'), 'utf-8');
    const keep = await proposed('form', { verdict: 'keep', reason: 'Still needed.', evidence: [] });
    const accepted = await run.acceptLateCheck(keep.id, now);
    assert.ok(accepted.ok && accepted.record.receipt === 'Kept as it is');
    const declinedOne = await proposed('quiz', { verdict: 'let-go', reason: 'Closed.', evidence: [] });
    const declined = run.declineLateCheck(declinedOne.id, now);
    assert.ok(declined.ok && declined.record.status === 'declined');
    assert.equal(readFileSync(path.join(tasksDir, 'have-to-do.json'), 'utf-8'), before);
    assert.equal(existsSync(path.join(tasksDir, 'let-go.json')), false);
    // Closed: neither can be answered again.
    assert.equal((await run.acceptLateCheck(declinedOne.id, now)).ok, false);
    assert.equal(run.declineLateCheck(keep.id, now).ok, false);
  });

  test('when applying fails the proposal stays open and says why', async () => {
    const record = await proposed('quiz', { verdict: 'let-go', reason: 'Closed.', evidence: [] });
    writeJson('have-to-do.json', { _comment: '', tasks: [] });   // the task went away meanwhile
    const result = await run.acceptLateCheck(record.id, now);
    assert.deepEqual(result, { ok: false, code: 'failed', error: 'Task not found in list' });
    assert.equal(store.readLateChecks().records.find((r) => r.id === record.id)?.status, 'proposed');
  });

  test('the route: GET shows open checks and ones closed in the last minute; POST answers', async () => {
    const { NextRequest } = await import('next/server');
    const post = (body: unknown) => route.POST(new NextRequest('http://127.0.0.1/api/tasks/late-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    assert.equal((await post({ action: 'create', taskId: 'soon' })).status, 409);
    assert.equal((await post({ action: 'create', taskId: 'nope' })).status, 404);
    assert.equal((await post({ action: 'frob' })).status, 400);
    assert.equal((await post({ action: 'accept', id: 'nope' })).status, 404);
    const record = await proposed('form', { verdict: 'keep', reason: 'Still needed.', evidence: [] });
    const accept = await post({ action: 'accept', id: record.id });
    assert.equal(accept.status, 200);
    const body = await accept.json() as { success: boolean; record: { status: string; receipt: string } };
    assert.deepEqual([body.success, body.record.status, body.record.receipt], [true, 'accepted', 'Kept as it is']);
    const list = await (await route.GET()).json() as { success: boolean; data: { records: { id: string; status: string }[] } };
    assert.deepEqual(list.data.records.map((r) => [r.id, r.status]), [[record.id, 'accepted']]);
  });
});

describe('the automatic run', () => {
  const today = new Date();
  const noon = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0);
  beforeEach(() => seed(noon));

  test('checks the most recently overdue task (3+ days), 4 a day, 30 minutes apart, and not again within 7 days', async () => {
    const calls: { message: string; sessionKey: string }[] = [];
    let clock = noon;
    const d = deps(answer({ verdict: 'keep', reason: 'Still needed.', evidence: [] }), calls, () => clock);
    const at = (mins: number) => new Date(noon.getTime() + mins * 60_000);

    clock = at(0);
    const first = await run.runLateChecksIfDue(clock, d);
    assert.deepEqual(first, { decision: 'checked', taskId: 'quiz', status: 'proposed' });
    assert.equal(store.readLateChecks().records[0].auto, true);
    assert.deepEqual(store.readLateChecks().meta.runs, { day: day(noon), count: 1, lastAt: noon.toISOString() });

    clock = at(10);
    assert.equal((await run.runLateChecksIfDue(clock, d)).decision, 'paced');
    const order: (string | undefined)[] = [];
    for (const mins of [31, 62, 93]) {
      clock = at(mins);
      order.push((await run.runLateChecksIfDue(clock, d)).taskId);
    }
    assert.deepEqual(order, ['hw', 'essay', 'form']);
    clock = at(124);
    assert.equal((await run.runLateChecksIfDue(clock, d)).decision, 'limit');
    assert.equal(calls.length, 4);

    // Tomorrow: every overdue task is checked and waiting for him, so nothing is asked again.
    clock = new Date(noon.getTime() + D);
    assert.equal((await run.runLateChecksIfDue(clock, d)).decision, 'idle');
    // He declines them all; a week later they are due again, but not before.
    for (const r of store.readLateChecks().records) run.declineLateCheck(r.id, clock);
    clock = new Date(noon.getTime() + 6 * D);
    assert.equal((await run.runLateChecksIfDue(clock, d)).decision, 'idle');
    // Eight days on, the lab report has come due too: it goes first, then the ones he declined a week ago.
    const later: (string | undefined)[] = [];
    for (const mins of [0, 31, 62, 93]) {
      clock = new Date(noon.getTime() + 8 * D + mins * 60_000);
      later.push((await run.runLateChecksIfDue(clock, d)).taskId);
    }
    assert.deepEqual(later, ['soon', 'quiz', 'hw', 'essay']);
  });

  test('off, without the CLI, at night, and never throws', async () => {
    process.env.LATE_CHECK_DISABLED = '1';
    assert.equal((await run.runLateChecksIfDue(noon, deps('{}'))).decision, 'disabled');
    delete process.env.LATE_CHECK_DISABLED;
    assert.equal((await run.runLateChecksIfDue(noon, { ...deps('{}'), available: () => false })).decision, 'no-cli');
    const night = new Date(noon.getFullYear(), noon.getMonth(), noon.getDate(), 23, 30);
    assert.equal((await run.runLateChecksIfDue(night, deps('{}'))).decision, 'quiet');
    const broken = await run.runLateChecksIfDue(noon, { ...deps('{}'), available: () => { throw new Error('boom'); } });
    assert.deepEqual(broken, { decision: 'failed', error: 'boom' });
    // A failed turn still counts toward the day.
    const failed = await run.runLateChecksIfDue(noon, deps('not json', [], () => noon));
    assert.deepEqual(failed, { decision: 'checked', taskId: 'quiz', status: 'failed' });
    assert.equal(store.readLateChecks().meta.runs?.count, 1);
  });

  test('a turn that never came back fails after 12 minutes', () => {
    const started = run.startLateCheck('hw', { auto: true }, noon);
    assert.ok(started.ok);
    assert.equal(store.readLateRecords(new Date(noon.getTime() + 11 * 60_000))[0].status, 'thinking');
    const later = store.readLateRecords(new Date(noon.getTime() + 13 * 60_000))[0];
    assert.deepEqual([later.status, later.error], ['failed', 'OpenClaw didn’t answer in time.']);
  });
});
