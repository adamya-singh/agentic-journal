import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { JobApplicationRecord, Task } from '../src/lib/types';

// Employer emails that cannot wait: "verify your email" after a submit (verification-utils.ts, verification-settle.ts),
// an assessment, interview or offer whose posting is a guess (posting-guess.ts), and the message about each
// (urgent-email-notify.ts).

const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-urgent-email-'));
const jobsDir = path.join(root, 'jobs');
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = path.join(root, 'resumes');
process.env.BACKEND_DATA_DIR = path.join(root, 'backend');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');

let store: typeof import('../src/app/api/jobs/application-store-utils');
let settle: typeof import('../src/app/api/jobs/verification-settle');
let guess: typeof import('../src/app/api/jobs/posting-guess');
let notify: typeof import('../src/app/api/jobs/applications/urgent-email-notify');
let tasks: typeof import('../src/app/api/tasks/today/today-store-utils');
let brief: typeof import('../src/app/api/tasks/brief/build');
let claimRoute: { POST: () => Promise<Response> };
let updateRoute: { POST: (r: NextRequest) => Promise<Response> };
let emailRoute: typeof import('../src/app/api/jobs/applications/email-updates/route');

const MIN = 60_000;
const HOUR = 60 * MIN;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const listing = (id: string, company: string, positionTitle: string, status = 'applied') => ({
  id, company, positionTitle, status, location: 'New York, NY', salary: '', link: `https://jobs.example.com/${id}`,
  source: { name: 'Test', link: 'https://example.com' }, notes: '', jobType: 'new-grad', applicationCategories: ['new-grad'],
  createdAt: '2026-06-01T12:00:00.000Z', updatedAt: '2026-06-01T12:00:00.000Z',
});
const submitted = (listingId: string, sentAgo: number): JobApplicationRecord => ({
  listingId, status: 'submitted', resumeVariant: 'swe', attemptCount: 1,
  statusHistory: [{ status: 'submitted', changedAt: ago(sentAgo) }], questions: [],
  submissionAttemptedAt: ago(sentAgo), submittedAt: ago(sentAgo), createdAt: ago(sentAgo), updatedAt: ago(sentAgo),
});
const post = async (route: { POST: (r: NextRequest) => Promise<Response> }, body: unknown) => {
  const res = await route.POST(new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
let n = 0;
const email = (over: Record<string, unknown>) => ({
  gmailMessageId: `m${++n}`, gmailThreadId: `t${n}`, receivedAt: ago(5 * MIN), from: 'Roblox <no-reply@roblox.example>',
  subject: `Email ${n}`, summary: 'The employer wrote.', relevant: true, confidence: 0.95, ...over,
});
const record = async (...emails: Record<string, unknown>[]) => (await post(emailRoute, { action: 'record', emails: emails.map(email) })).body;
const verify = (over: Record<string, unknown> = {}) => ({ listingId: 'rb-b', eventKind: 'verification-needed', subject: 'Verify Your Email Address', ...over });
const claim = async () => (await (await claimRoute.POST()).json()).claim;
const app = (id: string) => store.readJobApplicationsStore().applications[id];
const open = () => tasks.readGeneralTasks('have-to-do').tasks as Task[];
const notices = () => {
  const file = path.join(jobsDir, 'urgent-email-notify.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')).notices as { kind: string; listingId: string; href: string; guess?: boolean; reminder?: boolean; suspicious?: boolean }[]) : [];
};
const holds = (value: object) => writeFileSync(path.join(jobsDir, 'review-holds.json'), JSON.stringify(value));

before(async () => {
  store = await import('../src/app/api/jobs/application-store-utils');
  settle = await import('../src/app/api/jobs/verification-settle');
  guess = await import('../src/app/api/jobs/posting-guess');
  notify = await import('../src/app/api/jobs/applications/urgent-email-notify');
  tasks = await import('../src/app/api/tasks/today/today-store-utils');
  brief = await import('../src/app/api/tasks/brief/build');
  claimRoute = await import('../src/app/api/jobs/applications/claim/route');
  updateRoute = await import('../src/app/api/jobs/applications/update/route');
  emailRoute = await import('../src/app/api/jobs/applications/email-updates/route');
});
beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(jobsDir, { recursive: true });
  mkdirSync(path.join(root, 'resumes'), { recursive: true });
  for (const kind of ['SWE', 'MLE']) writeFileSync(path.join(root, 'resumes', `Adamya_Singh_Resume_${kind}.pdf`), '%PDF-test');
  writeFileSync(path.join(jobsDir, 'listings.json'), JSON.stringify({ schemaVersion: 2, listings: [
    listing('rb-a', 'Roblox', 'Backend Engineer'), listing('rb-b', 'Roblox Corporation', 'Game Engineer'),
    listing('rb-c', 'Roblox', 'Data Engineer'), listing('other', 'Bluefin', 'Software Engineer'), listing('new', 'Newco', 'Software Engineer', 'saved'),
    listing('rb-new', 'Roblox', 'Infra Engineer', 'saved'),
  ] }));
  store.writeJobApplicationsStore({
    schemaVersion: 3, workerEnabled: true, enabledApplicationCategories: ['new-grad'], answerBank: [], documents: {}, reviewItems: [],
    applications: { 'rb-a': submitted('rb-a', 3 * HOUR), 'rb-b': submitted('rb-b', 10 * MIN), 'rb-c': submitted('rb-c', 24 * HOUR), other: submitted('other', HOUR) },
    emailUpdates: { enabled: true, pending: [], processed: {} },
  });
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('verify your email, after the submit', () => {
  test('the worker gets a run that only verifies, first and through a cooldown and with no category enabled', async () => {
    holds({ companyCooldowns: { Roblox: { until: new Date(Date.now() + 24 * HOUR).toISOString() } } });
    const before = app('rb-b');
    assert.equal((await record(verify())).summary.applied, 1);
    assert.equal(app('rb-b').status, 'submitted');
    assert.equal(app('rb-b').employerStage, undefined, 'it changes no stage');
    assert.ok(!store.buildJobApplicationsView().queuePreview.some((entry) => entry.listingId === 'rb-b'), 'not in the queue of new applications');
    await store.mutateJobApplicationsStore((data) => { data.enabledApplicationCategories = []; });
    assert.equal(store.hasActionableJobApplications(), true);

    const got = await claim();
    assert.equal(got.listing.id, 'rb-b');
    assert.equal(got.verificationOnly.attempt, 1);
    assert.equal(got.verificationOnly.emailSubject, 'Verify Your Email Address');
    assert.match(got.verificationOnly.instructions, /VERIFICATION-ONLY/);
    const running = app('rb-b');
    assert.deepEqual([running.status, running.attemptCount, running.lastAttemptAt, running.submittedAt, running.statusHistory.length],
      ['submitted', before.attemptCount, before.lastAttemptAt, before.submittedAt, before.statusHistory.length], 'not counted as an application');
    assert.equal(await claim(), null, 'one run at a time');

    const lease = { listingId: 'rb-b', leaseToken: got.leaseToken };
    for (const action of [{ action: 'submission-attempted' }, { action: 'closed', reason: 'gone' }, { action: 'retry', code: 'x', message: 'y' }, { action: 'start-screenshot-capture' }]) {
      const refused = await post(updateRoute, { ...lease, ...action });
      assert.equal(refused.status, 409, action.action);
    }
    assert.equal((await post(updateRoute, { ...lease, action: 'progress', step: 'navigate', label: 'Opening the email' })).status, 200);
    assert.equal((await post(updateRoute, { ...lease, action: 'verified', evidence: 'The page says the address is verified.' })).status, 200);
    const done = app('rb-b');
    assert.deepEqual([done.status, done.lease, done.verification?.status, done.verification?.evidence], ['submitted', undefined, 'verified', 'The page says the address is verified.']);
    assert.equal(open().length, 0);
    assert.equal(notices().length, 0);
    // The second copy of the same request, and a later one, never mark it again.
    await record(verify({ subject: '[Action Required] Your Roblox Application' }));
    assert.equal(app('rb-b').verification?.status, 'verified');
  });

  test('a run for an application cannot report a verification', async () => {
    const got = await claim();
    assert.equal(got.verificationOnly, undefined);
    assert.equal((await post(updateRoute, { listingId: got.listing.id, leaseToken: got.leaseToken, action: 'verified' })).status, 409);
  });

  test('not verified: tried again later, three times in all, then a task and one message', async () => {
    await record(verify());
    for (const [i, wait] of [10, 60].entries()) {
      const got = await claim();
      assert.equal(got.verificationOnly.attempt, i + 1);
      await post(updateRoute, { listingId: 'rb-b', leaseToken: got.leaseToken, action: 'verification-failed', reason: 'The page did not load', tryAgain: true });
      const { verification } = app('rb-b');
      assert.equal(verification?.status, 'needed');
      assert.ok(Math.abs(Date.parse(verification!.nextRetryAt!) - Date.now() - wait * MIN) < 5000);
      assert.notEqual((await store.claimNextJobApplication())?.listing.id, 'rb-b', 'not before its time');
      await store.mutateJobApplicationsStore((data) => { data.applications['rb-b'].verification!.nextRetryAt = ago(1000); for (const one of Object.values(data.applications)) delete one.lease; });
    }
    const last = await claim();
    assert.equal(last.verificationOnly.attemptsLeft, 0);
    await post(updateRoute, { listingId: 'rb-b', leaseToken: last.leaseToken, action: 'release' });
    const { verification } = app('rb-b');
    assert.equal(verification?.status, 'failed');
    const [task] = open();
    assert.equal(task.id, verification?.taskId);
    assert.equal(task.text, 'Verify your email for Roblox Corporation (Game Engineer)');
    assert.ok(task.dueDate);
    assert.match(task.notesMarkdown!, /mail\.google\.com/);
    assert.deepEqual(notices().map((one) => one.kind), ['verification-failed']);
    // He does it himself, and the application says so.
    tasks.upsertCompletedTaskIndexSnapshot(task.id, { ...task, completedAt: new Date().toISOString() } as never, '2026-12-22');
    assert.equal(await settle.settleVerifications(), 1);
    assert.equal(app('rb-b').verification?.status, 'verified');
  });

  test('an email refused as suspicious is his at once, never tried again, and sends him to the employer’s site', async () => {
    await record(verify());
    const got = await claim();
    await post(updateRoute, { listingId: 'rb-b', leaseToken: got.leaseToken, action: 'verification-failed', reason: 'The sender is not the employer', suspicious: true, tryAgain: true });
    const { verification } = app('rb-b');
    assert.deepEqual([verification?.status, verification?.suspicious, verification?.nextRetryAt], ['failed', true, undefined]);
    const [task] = open();
    assert.match(task.notesMarkdown!, /looks suspicious[\s\S]*do not press anything in that email[\s\S]*own site[\s\S]*The sender is not the employer/);
    assert.doesNotMatch(task.notesMarkdown!, /press its verification button|open the email in Gmail/);
    assert.equal(notices()[0].suspicious, true);
  });

  test('a link that expired asks him at once; a run that died has used a try; a day without it asks him too', async () => {
    await record(verify());
    let got = await claim();
    await post(updateRoute, { listingId: 'rb-b', leaseToken: got.leaseToken, action: 'verification-failed', reason: 'The link has expired' });
    assert.equal(app('rb-b').verification?.status, 'failed');
    assert.match(open()[0].notesMarkdown!, /The link has expired/);
    assert.match(open()[0].notesMarkdown!, /press its verification button/);

    await record(verify({ listingId: 'other', from: 'Bluefin <x@bluefin.example>' }));
    got = await claim();
    assert.equal(got.listing.id, 'other');
    assert.equal(await settle.settleVerifications(new Date(Date.now() + 10 * MIN)), 0, 'a live run is left alone');
    assert.equal(await settle.settleVerifications(new Date(Date.now() + 40 * MIN)), 1);
    assert.deepEqual([app('other').verification?.status, app('other').lease], ['needed', undefined]);
    assert.equal(await settle.settleVerifications(new Date(Date.now() + 25 * HOUR)), 1);
    assert.equal(app('other').verification?.status, 'failed');
    assert.equal(open().length, 2);
  });

  test('sure of the company only: the application sent last before the email, and never one that was verified', async () => {
    const unsure = { listingId: 'rb-a', alternatives: ['rb-c', 'rb-b'], confidence: 0.7 };
    await record(verify(unsure));
    assert.equal(app('rb-b').verification?.status, 'needed');
    assert.equal(app('rb-a').verification, undefined);
    const got = await claim();
    await post(updateRoute, { listingId: 'rb-b', leaseToken: got.leaseToken, action: 'verified' });
    // The second email of the same request, seconds later.
    await record(verify({ ...unsure, subject: '[Action Required] Your Roblox Application', receivedAt: ago(4 * MIN) }));
    assert.equal(app('rb-b').verification?.status, 'verified');
    assert.equal(app('rb-a').verification, undefined);
    // Below the floor, or a posting of another company among them: it waits for him.
    const low = await record(verify({ ...unsure, confidence: 0.55 }), verify({ ...unsure, alternatives: ['other'] }));
    assert.deepEqual([low.summary.applied, low.summary.queued], [0, 2]);
  });
});

describe('an urgent email whose posting is a guess', () => {
  const oa = (over: Record<string, unknown> = {}) => ({
    listingId: 'rb-a', alternatives: ['rb-b', 'rb-c'], stage: 'assessment', confidence: 0.75, provider: 'HackerRank',
    subject: 'Your Roblox assessment', deadline: new Date(Date.now() + 5 * 24 * HOUR).toISOString(), ...over,
  });
  const interview = (over: Record<string, unknown> = {}) => ({
    listingId: 'rb-a', alternatives: ['rb-b'], stage: 'interview', confidence: 0.75, subject: 'Schedule your interview', interviewRound: 'recruiter screen', ...over,
  });

  test('acts at once and says what else it could be', async () => {
    const result = await record(oa());
    assert.deepEqual([result.summary.applied, result.summary.queued], [1, 0]);
    const update = app('rb-a').employerUpdates![0];
    assert.equal(app('rb-a').employerStage, 'assessment');
    assert.deepEqual(update.postingGuess, { others: ['rb-b', 'rb-c'] });
    const [task] = open();
    assert.ok(task.dueDate);
    assert.match(task.notesMarkdown!, /This could also be for: Game Engineer; Data Engineer/);
    const view = brief.loadTaskBrief(task.id)!.postingGuess!;
    assert.deepEqual([view.listingId, view.updateId, view.others.map((one) => one.listingId)], ['rb-a', update.id, ['rb-b', 'rb-c']]);
    assert.deepEqual(notices().map((one) => [one.kind, one.guess, one.href.includes(task.id)]), [['assessment', true, true]]);
  });

  test('waits as before: another company among them, below 0.6, received, rejected', async () => {
    const result = await record(
      oa({ alternatives: ['other'] }), oa({ confidence: 0.59 }), oa({ listingId: undefined, alternatives: [] }),
      oa({ stage: 'received', deadline: undefined, provider: undefined }), oa({ stage: 'rejected', deadline: undefined, provider: undefined }), oa({ alternatives: ['rb-new'] }),
    );
    assert.deepEqual([result.summary.applied, result.summary.queued], [0, 6]);
    assert.equal(open().length, 0);
    assert.equal(notices().length, 0);
    assert.equal(app('rb-a').employerStage, undefined);
  });

  test('confirmed: the question goes from the task, its notes and its workspace', async () => {
    await record(oa());
    const id = app('rb-a').employerUpdates![0].id;
    assert.equal((await post(emailRoute, { action: 'confirm-posting', listingId: 'rb-a', updateId: 'nope' })).status, 404);
    assert.equal((await post(emailRoute, { action: 'confirm-posting', listingId: 'rb-a', updateId: id, by: 'openclaw' })).status, 200);
    assert.equal(app('rb-a').employerUpdates![0].postingGuess?.settled?.by, 'openclaw');
    const [task] = open();
    assert.doesNotMatch(task.notesMarkdown!, /could also be for/);
    assert.equal(brief.loadTaskBrief(task.id)!.postingGuess, undefined);
  });

  test('moved: the assessment, its reminder, its task and both stages go to the other posting', async () => {
    await record(oa(), oa({ stage: undefined, eventKind: 'assessment-reminder', subject: 'Reminder' }));
    const [task] = open();
    const id = app('rb-a').employerUpdates![0].id;
    for (const [to, status] of [['rb-a', 409], ['other', 409], ['rb-new', 404]] as const) {
      assert.equal((await post(emailRoute, { action: 'move-posting', listingId: 'rb-a', updateId: id, toListingId: to })).status, status, to);
    }
    assert.equal((await post(emailRoute, { action: 'move-posting', listingId: 'rb-a', updateId: id, toListingId: 'rb-b', by: 'openclaw' })).status, 200);
    assert.deepEqual([app('rb-a').employerStage, app('rb-a').assessmentTask, app('rb-a').employerUpdates], [undefined, undefined, undefined]);
    assert.equal(app('rb-b').employerStage, 'assessment');
    assert.equal(app('rb-b').assessmentTask?.taskId, task.id);
    assert.equal(app('rb-b').employerUpdates!.length, 2);
    const after = open();
    assert.deepEqual(after.map((one) => [one.id, one.dueDate]), [[task.id, task.dueDate]], 'the same one task');
    assert.match(after[0].text, /\(Game Engineer\)$/);
    assert.match(after[0].notesMarkdown!, /Game Engineer at Roblox Corporation/);
    assert.doesNotMatch(after[0].notesMarkdown!, /could also be for/);
    assert.ok(Object.values(store.readJobApplicationsStore().emailUpdates.processed).every((one) => one.listingId === 'rb-b'));
  });

  test('moved: an interview step goes to the other job', async () => {
    await record(interview());
    const [task] = open();
    assert.match(task.notesMarkdown!, /This could also be for: Game Engineer/);
    const id = app('rb-a').employerUpdates![0].id;
    const moved = await post(emailRoute, { action: 'move-posting', listingId: 'rb-a', updateId: id, toListingId: 'rb-b' });
    assert.equal(moved.status, 200, JSON.stringify(moved.body.error));
    assert.deepEqual([app('rb-a').interviewTask, app('rb-a').stepTasks, app('rb-a').employerStage], [undefined, undefined, undefined]);
    assert.equal(app('rb-b').interviewTask?.taskId, task.id);
    assert.equal(app('rb-b').employerStage, 'interview');
    assert.deepEqual(open().map((one) => one.id), [task.id]);
    assert.match(open()[0].notesMarkdown!, /Game Engineer at Roblox Corporation/);
    assert.equal(guess.postingGuessOf(task.id), null);
  });
});

describe('the message', () => {
  const noon = () => { const d = new Date(); d.setHours(12, 0, 0, 0); return d; };
  const capture = () => {
    const sent: string[] = [];
    return { sent, deps: { available: () => true, target: async () => 'chat', send: async (args: string[]) => { sent.push(args.join(' ')); return ''; } } };
  };
  const notice = (over: object = {}) => ({ kind: 'assessment' as const, listingId: 'rb-a', company: 'Roblox', receivedAt: noon().toISOString(), href: '/?task=t1', ...over });
  const at = (h: number) => new Date(noon().getTime() + h * HOUR);

  test('one for each thing: a reminder, a repeat and a restart of the Journal send nothing more', async () => {
    const { sent, deps } = capture();
    assert.equal(notify.queueUrgentNotice(notice({ deadline: at(100).toISOString(), guess: true }), noon()), true);
    assert.equal((await notify.sendUrgentNotices(noon(), deps)).decision, 'sent');
    assert.equal(sent.length, 1);
    assert.match(sent[0], /Roblox sent you an online assessment/);
    assert.match(sent[0], /Due /);
    assert.match(sent[0], /\/\?task=t1/);
    assert.equal(notify.queueUrgentNotice(notice({ reminder: true }), at(3)), false);
    assert.equal(notify.queueUrgentNotice(notice(), at(3)), false);
    assert.equal((await notify.sendUrgentNotices(at(1), deps)).decision, 'nothing');
    assert.equal(sent.length, 1);
    assert.equal(notify.queueUrgentNotice(notice({ kind: 'interview' }), at(3)), true, 'something else is news');
    assert.equal(notify.queueUrgentNotice(notice({ kind: 'interview', interviewAt: at(50).toISOString() }), at(4)), true, 'and so is a time he was not told');
    assert.equal(notify.queueUrgentNotice(notice({ listingId: 'other', href: '/?task=t9', receivedAt: at(-100).toISOString() }), noon()), false, 'an old email is not');
  });

  test('held in the night, tried four times at most, and off with its switch', async () => {
    const { sent, deps } = capture();
    const night = new Date(noon().getTime() + 14 * HOUR);
    notify.queueUrgentNotice(notice({ receivedAt: night.toISOString() }), night);
    assert.equal((await notify.sendUrgentNotices(night, deps)).decision, 'quiet');
    const failing = { ...deps, send: async () => { throw new Error('no network'); } };
    const morning = new Date(night.getTime() + 8 * HOUR);
    process.env.JOB_URGENT_NOTIFY_DISABLED = '1';
    assert.equal((await notify.sendUrgentNotices(morning, deps)).decision, 'disabled');
    delete process.env.JOB_URGENT_NOTIFY_DISABLED;
    const quiet = console.error;
    console.error = () => {};
    try { for (let i = 0; i < 4; i += 1) assert.equal((await notify.sendUrgentNotices(morning, failing)).decision, 'failed'); } finally { console.error = quiet; }
    assert.equal((await notify.sendUrgentNotices(morning, deps)).decision, 'nothing');
    assert.equal(sent.length, 0);
  });

  test('a link in what the worker says does not reach it', async () => {
    await record(verify());
    const got = await claim();
    const refused = await post(updateRoute, { listingId: 'rb-b', leaseToken: got.leaseToken, action: 'verification-failed', reason: 'Dead link https://roblox.example/verify?x=1' });
    assert.equal(refused.status, 400);
  });
});
