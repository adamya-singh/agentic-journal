import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LATER_STEPS_MAX, hisPartDone, laterSteps, workChecklist } from '../src/lib/task-standing';
import { queueFills, fillFingerprint, WORK_SETTLE_MS, type QueuedAgentRecord } from '../src/lib/brief-agent';
import type { Task } from '../src/lib/types';

// Where a task stands, as the home page shows it. The case is a step of an adopted job thread (SpaceX's recruiter
// screen): he submitted his availability, every box of the step's checklist but the last is ticked, and the thread's
// progress says it waits on the recruiter. OpenClaw's brief fill is from before he submitted ("Pick and submit your
// 30-min interview slots").
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-task-standing-'));
const backend = path.join(root, 'backend');
const tasksDir = path.join(backend, 'tasks');
const jobsDir = path.join(root, 'jobs');
process.env.BACKEND_DATA_DIR = backend;
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');
process.env.BRIEF_AGENT_DISABLED = '1';
process.env.TASK_WORKER_DISABLED = '1';

const now = new Date(2026, 11, 8, 12, 0);
const STEP = 'd79a6b8a-0000-4000-8000-000000000001';
const LISTING = '5f5fad50-0000-4000-8000-000000000002';
const JOB = `job-${LISTING}`;
const OTHER = 'other-task-0000-4000-8000-000000000003';
const PROGRESS_NEXT = 'Record confirmed interview date/time once Edsel Tan sends the calendar invite.';
const STALE_NEXT = 'Pick and submit your 30-min interview slots';
const progress = [
  '## Progress',
  `- **Next:** ${PROGRESS_NEXT}`,
  '- **Waiting on:** Edsel Tan (edsel.tan@spacex.com) to confirm and schedule the 30-minute recruiter screen (since Dec 8, 2026).',
  '- Dec 8: Adamya submitted 30-minute recruiter screen availability on Greenhouse.',
].join('\n');
const task: Task = { id: STEP, text: 'Schedule SpaceX recruiter screen (Full Stack Software Engineer - Components)', dueDate: '2026-12-09', notesMarkdown: 'Interview invite from **SpaceX**.' };
const other: Task = { id: OTHER, text: 'Write the CS 440 project report', dueDate: '2026-12-10' };
const checklist = (submitted: boolean) => [
  '- [x] Read interview invite from Edsel Tan',
  '- [x] Check class schedule and Dec 15 final exam conflicts',
  '- [x] Open Greenhouse availability scheduling page',
  '- [x] Input preferred 30-minute windows across the next 2 weeks',
  `- [${submitted ? 'x' : ' '}] Submit availability form`,
  '- [ ] Record confirmed interview date/time on Agentic Journal Jobs overview',
].join('\n');
const hook = {
  shape: 'orb', icon: 'call', kind: 'recruiter screen', name: 'Schedule SpaceX recruiter screen', next: STALE_NEXT,
  what: 'Submit 30-minute availability slots for a virtual recruiter screen.', did: ['Read the invite'],
  say: ['Submit your SpaceX interview availability.', 'The Greenhouse link is ready.'],
  parts: [{ kind: 'rows', items: [{ text: 'Open Greenhouse scheduling page', done: false }, { text: 'Log confirmed time', done: false }], check: true }],
};

const writeJson = (dir: string, name: string, value: unknown) => writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2));
function writeWork(submitted: boolean, updatedAt = '2026-12-08T17:21:17.731Z') {
  writeJson(tasksDir, 'hook-work.json', { _comment: '', schemaVersion: 1, records: {
    [STEP]: { taskId: STEP, baseHash: 'f891b1874db7e204', startedAt: '2026-12-08T13:25:27.749Z', updatedAt, rev: 4, by: 'openclaw',
      body: JSON.stringify([{ kind: 'checklist', id: 'scheduling-checklist', label: 'Scheduling Checklist', body: checklist(submitted) }]) },
  } });
}
function writeWait(waiting: boolean) {
  writeJson(tasksDir, 'task-work.json', { _comment: '', version: 1, meta: {}, sort: {}, sortFailures: {}, records: {
    [JOB]: {
      status: waiting ? 'waiting' : 'resting', reason: 'handed', grant: 'act-with-approval', items: [], failures: 0, history: [],
      updatedAt: '2026-12-08T17:25:32.674Z', handedAt: '2026-12-08T17:14:48.889Z',
      ...(waiting ? { waiting: { on: 'Edsel Tan (edsel.tan@spacex.com) to confirm and schedule the 30-minute recruiter screen (since Dec 8, 2026).', since: '2026-12-08T17:25:32.674Z', checks: 0, checkAfter: '2026-12-09T17:25:32.674Z' } } : {}),
    },
  } });
}

describe('a step whose part is done and that waits on someone (the home page)', () => {
  let sunrise: typeof import('../src/app/api/tasks/sunrise/load');
  let briefs: typeof import('../src/app/api/tasks/brief/build');

  before(async () => {
    rmSync(backend, { recursive: true, force: true });
    mkdirSync(tasksDir, { recursive: true });
    mkdirSync(jobsDir, { recursive: true });
    writeJson(tasksDir, 'have-to-do.json', { _comment: '', tasks: [task, other] });
    writeJson(tasksDir, 'want-to-do.json', { _comment: '', tasks: [] });
    writeJson(jobsDir, 'threads.json', { _comment: '', version: 1, threads: { [LISTING]: { adoptedAt: '2026-12-07T23:01:44.050Z', steps: [STEP], progress } } });
    // The fill is from before he submitted: its fingerprint is not the step's now (the thread's progress moved on).
    writeJson(tasksDir, 'brief-agent.json', { _comment: '', schemaVersion: 1, records: {
      [STEP]: {
        taskId: STEP, fingerprint: '37aea81d0d799152', status: 'done', queuedAt: '2026-12-07T23:04:09.143Z', startedAt: '2026-12-07T23:04:09.726Z',
        finishedAt: '2026-12-07T23:08:23.267Z', error: null, failures: 0, doneActions: [], rank: 0, promptVersion: 3,
        layer: {
          summary: 'Read the invite.', stakes: null, where: null,
          next: { label: 'Enter availability on Greenhouse', detail: null, href: 'https://app2.greenhouse.io/availability/x', src: 'email' },
          steps: [], facts: [], links: [], related: [], sections: [], hook,
          flags: [{ level: 'warn', text: 'Nothing is planned for it yet: block 20 minutes today.', src: 'agent' }],
        },
      },
    } });
    writeWork(true);
    writeWait(true);
    sunrise = await import('../src/app/api/tasks/sunrise/load');
    briefs = await import('../src/app/api/tasks/brief/build');
  });

  test('it is a waiting light saying who it waits on and since when, and not a form', () => {
    writeWork(true);
    writeWait(true);
    const data = sunrise.loadSunrise(now);
    const waiting = data.horizon.waiting.find((item) => item.id === STEP);
    assert.ok(waiting, 'the step is in the waiting group');
    assert.match(waiting.waitingOn ?? '', /Edsel Tan/);
    assert.equal(waiting.waitingSince, '2026-12-08T17:25:32.674Z');
    assert.equal(data.forms[STEP], undefined);
    for (const list of [data.horizon.items, data.horizon.holds, data.horizon.further, data.horizon.stale]) assert.ok(!list.some((item) => item.id === STEP));
    // The task next to it is untouched.
    assert.ok(data.forms[OTHER]);
  });

  test('its brief says it waits, without "Nothing is planned"', () => {
    writeWork(true);
    writeWait(true);
    const brief = briefs.loadTaskBrief(STEP, now);
    assert.ok(brief);
    assert.equal(brief.when.waiting, true);
    assert.ok(!brief.flags.some((flag) => /nothing is planned/i.test(flag.text)));
    assert.equal(brief.next?.label, PROGRESS_NEXT);
    assert.match(brief.next?.detail ?? '', /^Waiting on Edsel Tan/);
  });

  test('when the reply comes it is a form again, whose next step is the progress Next, not the stale fill', async () => {
    writeWork(true);
    writeWait(true);
    const { clearThreadWait } = await import('../src/app/api/tasks/work/actions');
    assert.equal(clearThreadWait(JOB, 'Edsel Tan replied', now), true);
    const data = sunrise.loadSunrise(now);
    assert.ok(!data.horizon.waiting.some((item) => item.id === STEP));
    assert.ok([...data.horizon.items, ...data.horizon.further].some((item) => item.id === STEP));
    const form = data.forms[STEP];
    assert.ok(form, 'it has a form');
    assert.ok(!form.next.includes('Pick and submit'), form.next);
    assert.ok(PROGRESS_NEXT.startsWith(form.next.replace(/…$/, '')), `${form.next} is the progress Next`);
    // The brief pane says the same.
    assert.equal(briefs.loadTaskBrief(STEP, now)?.next?.label, PROGRESS_NEXT);
    // The last checklist item is the current step: nothing stands behind it.
    assert.deepEqual(form.after ?? { steps: [], more: 0 }, { steps: [], more: 0 });
  });

  test('a live wait with an earlier box still unticked is his to do: it stays a form', () => {
    writeWork(false);
    writeWait(true);
    const data = sunrise.loadSunrise(now);
    assert.ok(!data.horizon.waiting.some((item) => item.id === STEP));
    assert.ok(data.forms[STEP], 'it has a form');
  });

  test('with the progress as the fill read it, work written after the fill says its first unticked box', () => {
    writeWork(false, '2026-12-08T17:21:17.731Z');
    writeWait(false);
    // A fill that read this progress, before the work was last written.
    writeJson(tasksDir, 'brief-agent.json', { _comment: '', schemaVersion: 1, records: {
      [STEP]: {
        taskId: STEP, fingerprint: fillFingerprint(task, progress), status: 'done', queuedAt: '2026-12-08T13:00:00.000Z', startedAt: '2026-12-08T13:00:00.000Z',
        finishedAt: '2026-12-08T13:04:00.000Z', error: null, failures: 0, doneActions: [], rank: 0, promptVersion: 3,
        layerOf: { fingerprint: fillFingerprint(task, progress), at: '2026-12-08T13:00:00.000Z' },
        layer: { summary: '', stakes: null, where: null, next: null, steps: [], facts: [], links: [], related: [], sections: [], hook, flags: [] },
      },
    } });
    assert.equal(briefs.loadTaskBrief(STEP, now)?.next?.label, 'Submit availability form');
    assert.equal(sunrise.loadSunrise(now).forms[STEP]?.next, 'Submit availability form');
    // Work written before the fill leaves the fill's own next step.
    writeWork(false, '2026-12-08T12:00:00.000Z');
    assert.equal(sunrise.loadSunrise(now).forms[STEP]?.next, STALE_NEXT);
  });
});

describe('the steps behind a form', () => {
  const items = (spec: string) => spec.split('|').map((one) => ({ text: one.replace(/^[x ]:/, ''), done: one.startsWith('x:') }));

  test('open steps only, in order, after the one the form names as next', () => {
    const later = laterSteps({ next: 'Draft the cover letter', checklist: items('x:Read the posting| :Draft the cover letter| :Ask Sam for a referral|x:Update resume| :Submit the application'), steps: [] });
    assert.deepEqual(later, { steps: ['Ask Sam for a referral', 'Submit the application'], more: 0 });
  });

  test('the next line and the first step behind it are never the same step', () => {
    // The form says the first open step in other words: it is the current one, not one of those behind it.
    const later = laterSteps({ next: 'Record the confirmed interview date', checklist: items(' :Record confirmed interview date/time once Edsel sends the invite| :Prep talking points'), steps: [] });
    assert.deepEqual(later.steps, ['Prep talking points']);
    // A next line naming no step stands for the first open one.
    assert.deepEqual(laterSteps({ next: 'Something else entirely', checklist: items(' :One| :Two| :Three'), steps: [] }).steps, ['Two', 'Three']);
  });

  test(`at most ${LATER_STEPS_MAX}, and the rest counted`, () => {
    const later = laterSteps({ next: 'Step one', checklist: items(' :Step one| :Write two| :Make three| :Send four| :Check five| :File six'), steps: [] });
    assert.deepEqual(later, { steps: ['Write two', 'Make three', 'Send four'], more: 2 });
  });

  test('the checklist is the one source when there is one; the brief steps only without it', () => {
    const steps = items(' :Read chapter seven| :Write the summary| :Send it to Sam');
    assert.deepEqual(laterSteps({ next: 'Open the form', checklist: items(' :Open the form| :Fill in the dates'), steps }).steps, ['Fill in the dates']);
    assert.deepEqual(laterSteps({ next: 'Read chapter seven', checklist: [], steps }).steps, ['Write the summary', 'Send it to Sam']);
  });

  test('markdown in a checklist line is read as words', () => {
    assert.deepEqual(workChecklist([{ kind: 'checklist', id: 'c', label: 'C', body: '- [x] Open the [form](<https://x.test>)\n- [ ] **Submit** it' }]),
      [{ text: 'Open the form', done: true }, { text: 'Submit it', done: false }]);
  });
});

describe('when his part is done', () => {
  const items = (done: boolean[]) => done.map((one, index) => ({ text: `Step ${index}`, done: one }));
  test('no wait, never', () => assert.equal(hisPartDone(null, items([true, true])), false));
  test('an earlier box open, never, even when OpenClaw said so', () => assert.equal(hisPartDone({ partDone: true }, items([true, false, false])), false));
  test('OpenClaw said so and nothing earlier is open', () => assert.equal(hisPartDone({ partDone: true }, []), true));
  test('without the flag: every box but the last ticked, of at least two', () => {
    assert.equal(hisPartDone({}, items([true, true, false])), true);
    assert.equal(hisPartDone({}, items([false])), false);
    assert.equal(hisPartDone({}, []), false);
  });
});

describe('the brief is filled again when where it stands moves on', () => {
  const at = new Date('2026-12-08T18:00:00.000Z');
  const done = (fingerprint: string, startedAt: string): QueuedAgentRecord => ({
    taskId: STEP, fingerprint, status: 'done', queuedAt: startedAt, startedAt, finishedAt: startedAt, error: null, failures: 0,
    layer: { summary: '', stakes: null, where: null, next: null, steps: [], facts: [], links: [], flags: [], related: [], sections: [] },
    doneActions: [], rank: 0, promptVersion: 99, layerOf: { fingerprint, at: startedAt },
  });
  const open = new Map([[STEP, task]]);

  test('a thread progress that changed queues a fill, once', () => {
    const records = { [STEP]: done(fillFingerprint(task, 'old progress'), '2026-12-08T17:00:00.000Z') };
    queueFills(records, { open, background: [STEP], now: at, progress: new Map([[STEP, progress]]) });
    assert.equal(records[STEP].status, 'queued');
    // Filled from that progress, it is not queued again.
    const after = { [STEP]: done(fillFingerprint(task, progress), '2026-12-08T18:00:00.000Z') };
    queueFills(after, { open, background: [STEP], now: new Date(at.getTime() + 3 * WORK_SETTLE_MS), progress: new Map([[STEP, progress]]) });
    assert.equal(after[STEP].status, 'done');
  });

  test('work written after the fill queues one once it has settled, and not before', () => {
    const fp = fillFingerprint(task, progress);
    const wrote = '2026-12-08T17:30:00.000Z';
    const early = { [STEP]: done(fp, '2026-12-08T17:00:00.000Z') };
    queueFills(early, { open, background: [STEP], now: new Date(Date.parse(wrote) + 60_000), progress: new Map([[STEP, progress]]), workAt: new Map([[STEP, wrote]]) });
    assert.equal(early[STEP].status, 'done');
    const settled = { [STEP]: done(fp, '2026-12-08T17:00:00.000Z') };
    queueFills(settled, { open, background: [STEP], now: new Date(Date.parse(wrote) + WORK_SETTLE_MS), progress: new Map([[STEP, progress]]), workAt: new Map([[STEP, wrote]]) });
    assert.equal(settled[STEP].status, 'queued');
    // A fill that started after that work does not queue another.
    const later = { [STEP]: done(fp, '2026-12-08T17:45:00.000Z') };
    queueFills(later, { open, background: [STEP], now: new Date(Date.parse(wrote) + 2 * WORK_SETTLE_MS), progress: new Map([[STEP, progress]]), workAt: new Map([[STEP, wrote]]) });
    assert.equal(later[STEP].status, 'done');
  });
});
