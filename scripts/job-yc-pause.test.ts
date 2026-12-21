import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { JobApplicationRecord, JobApplicationsStoreData } from '../src/lib/types';

// "ycPaused" in review-holds.json: the worker claims no Y Combinator application it was not handed back by hand.
const testRoot = mkdtempSync(path.join(tmpdir(), 'agentic-journal-yc-pause-'));
const jobsDir = path.join(testRoot, 'jobs');
const resumeDir = path.join(testRoot, 'resumes');
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = resumeDir;
process.env.BACKEND_DATA_DIR = path.join(testRoot, 'backend');
process.env.OPENCLAW_CLI_PATH = path.join(testRoot, 'missing-openclaw-cli.mjs');
process.env.DEPLOY_QUEUE_DIR = path.join(testRoot, 'deploy');

let store: typeof import('../src/app/api/jobs/application-store-utils');

const now = '2026-12-01T12:00:00.000Z';
const earlier = '2026-11-28T12:00:00.000Z';
const listing = (id: string, link: string, source = 'fixture', savedAt = earlier) => ({
  id, company: `Co ${id}`, companySummary: 'Makes things.', positionTitle: 'Software Engineer', location: 'New York, NY',
  applicationCategories: ['new-grad'], track: 'wide', status: 'saved', salary: 'not listed', link,
  source: { name: source, link }, notes: 'Wide net: fixture.', savedAt, statusHistory: [], createdAt: savedAt, updatedAt: savedAt,
});
const record = (listingId: string, fields: Partial<JobApplicationRecord>): JobApplicationRecord => ({
  listingId, status: 'unstarted', resumeVariant: 'swe', attemptCount: 1, statusHistory: [], questions: [],
  createdAt: earlier, updatedAt: earlier, ...fields,
});
const waited = [{ status: 'in-progress' as const, changedAt: '2026-11-29T00:00:00.000Z' }, { status: 'awaiting-user-input' as const, changedAt: '2026-11-29T01:00:00.000Z' }];

const setPaused = (value: unknown) =>
  writeFileSync(path.join(jobsDir, 'review-holds.json'), typeof value === 'string' ? value : JSON.stringify(value));

before(async () => {
  store = await import('../src/app/api/jobs/application-store-utils');
  mkdirSync(jobsDir, { recursive: true });
  mkdirSync(resumeDir, { recursive: true });
  writeFileSync(path.join(resumeDir, 'Adamya_Singh_Resume_SWE.pdf'), '%PDF-test');
  writeFileSync(path.join(resumeDir, 'Adamya_Singh_Resume_MLE.pdf'), '%PDF-test');
  // Newest first is claimed first among equals, so every YC listing is newer than the plain one.
  const listings = [
    listing('plain', 'https://jobs.example.com/plain', 'SimplifyJobs', '2026-11-01T12:00:00.000Z'),
    listing('yc-new', 'https://www.workatastartup.com/jobs/1'),
    listing('yc-source', 'https://jobs.ashbyhq.com/startup/1', 'Y Combinator'),
    listing('yc-held', 'https://www.ycombinator.com/companies/held/jobs/1'),
    listing('yc-questions', 'https://www.workatastartup.com/jobs/2'),
    listing('yc-retry', 'https://www.workatastartup.com/jobs/3'),
    listing('yc-approved', 'https://www.workatastartup.com/jobs/4'),
  ];
  writeFileSync(path.join(jobsDir, 'listings.json'), `${JSON.stringify({ schemaVersion: 1, listings })}\n`);
  const applications: JobApplicationsStoreData['applications'] = {
    // Drafted before the pause and held; its send time has passed.
    'yc-held': record('yc-held', {
      status: 'awaiting-user-input', statusHistory: waited, reviewHoldSince: '2026-11-29T01:00:00.000Z', autoCompleteEligibleAt: earlier,
      autoSubmitEligibleAt: '2026-11-30T01:00:00.000Z', resumeRequestedAt: '2026-11-28T20:00:00.000Z',
      questions: [{ id: 'q', prompt: 'Why us?', kind: 'text', required: true, resolution: 'auto-resolved', answer: 'Because.', discoveredAt: earlier }],
    }),
    // Blocked on a question autopilot may draft now.
    'yc-questions': record('yc-questions', {
      status: 'awaiting-user-input', statusHistory: waited, autoCompleteEligibleAt: earlier, awaitingInputSince: earlier,
      questions: [{ id: 'q', prompt: 'Full Name*', kind: 'text', required: true, resolution: 'pending', discoveredAt: earlier }],
    }),
    // A run the worker started on its own, between retries.
    'yc-retry': record('yc-retry', { status: 'in-progress', statusHistory: [{ status: 'in-progress', changedAt: earlier }], nextRetryAt: earlier }),
    // Adamya finished its review: handed back by hand after it last waited for him.
    'yc-approved': record('yc-approved', {
      status: 'in-progress', statusHistory: [...waited, { status: 'in-progress', changedAt: '2026-11-30T09:00:00.000Z' }],
      resumeRequestedAt: '2026-11-30T09:00:00.000Z',
    }),
  };
  store.writeJobApplicationsStore({
    schemaVersion: 3, workerEnabled: true, enabledApplicationCategories: ['new-grad'], applications,
    answerBank: [], documents: {}, reviewItems: [], emailUpdates: { enabled: true, pending: [], processed: {} },
  });
});

after(() => rmSync(testRoot, { recursive: true, force: true }));

const preview = () => store.buildClaimQueuePreview(
  store.readJobApplicationsStore(), JSON.parse(readFileSync(path.join(jobsDir, 'listings.json'), 'utf-8')).listings,
).map((entry) => entry.listingId);

test('not paused, every YC application is claimable as before', () => {
  assert.equal(store.isYcPaused(), false);
  assert.deepEqual(preview().sort(), ['plain', 'yc-approved', 'yc-held', 'yc-new', 'yc-questions', 'yc-retry', 'yc-source']);
  // A broken file or a value other than true is not a pause.
  for (const value of ['{not json', { ycPaused: 'yes' }, { ycPaused: 1 }, 'null', { yc: '2026-12-07T02:00:00.000Z' }]) {
    setPaused(value);
    assert.equal(store.isYcPaused(), false, JSON.stringify(value));
  }
  assert.equal(preview().length, 7);
});

test('paused, the worker claims no YC application except one Adamya handed back by hand', async () => {
  setPaused({ ycPaused: true, yc: '2026-12-07T02:00:00.000Z' });
  assert.equal(store.isYcPaused(), true);
  // The preview, the "anything to do" check and the claim agree.
  assert.deepEqual(preview(), ['yc-approved', 'plain']);
  assert.equal(store.hasActionableJobApplications(), true);
  const first = await store.claimNextJobApplication();
  assert.equal(first?.listing.id, 'yc-approved');
  await store.mutateJobApplicationsStore((data) => store.releaseApplicationLease(data.applications['yc-approved']));
  // Its run fails and waits to retry: still his, so it is retried.
  await store.mutateJobApplicationsStore((data) => {
    data.applications['yc-approved'].nextRetryAt = earlier;
  });
  assert.deepEqual(preview(), ['yc-approved', 'plain']);
  await store.mutateJobApplicationsStore((data) => {
    data.applications['yc-approved'].status = 'submitted';
  });
  const second = await store.claimNextJobApplication();
  assert.equal(second?.listing.id, 'plain');
  await store.mutateJobApplicationsStore((data) => {
    data.applications.plain.status = 'submitted';
    store.releaseApplicationLease(data.applications.plain);
  });
  // Only paused YC work is left: nothing to wake the worker for, nothing to claim.
  assert.equal(store.hasActionableJobApplications(), false);
  assert.equal(await store.claimNextJobApplication(), null);
  assert.deepEqual(preview(), []);
});

test('paused, approving the last review hands a held YC draft back to the worker', async () => {
  await store.mutateJobApplicationsStore((data) => {
    data.reviewItems.push({ id: 'r', listingId: 'yc-held', questionId: 'q', status: 'confirmed' } as never);
    assert.equal(store.releaseReviewHoldIfComplete(data, 'yc-held', now), true);
  });
  assert.deepEqual(preview(), ['yc-held']);
});

test('paused, the answer bank does not hand a YC application back; after the pause it does', async () => {
  await store.mutateJobApplicationsStore((data) => {
    data.answerBank.push({
      id: 'bank-name', normalizedPrompt: store.normalizePrompt('Full Name*'), prompt: 'Full Name*', kind: 'text',
      answer: 'Adamya Singh', confirmedAt: earlier, sourceListingId: 'plain', scope: 'general',
    });
  });
  const bankRelease = () => store.mutateJobApplicationsStore((data) => store.releaseApplicationsAnsweredByBank(data, now));
  assert.deepEqual(await bankRelease(), []);
  const waiting = store.readJobApplicationsStore().applications['yc-questions'];
  assert.deepEqual({ status: waiting.status, resolution: waiting.questions[0].resolution }, { status: 'awaiting-user-input', resolution: 'pending' });
  setPaused({ ycPaused: false });
  assert.deepEqual(await bankRelease(), ['yc-questions']);
  assert.equal(store.readJobApplicationsStore().applications['yc-questions'].resumeRequestedAt, now);
});

test('a finished YC draft is looked up as paused; other listings are not', () => {
  setPaused({ ycPaused: true, yc: '2026-12-07T02:00:00.000Z' });
  assert.deepEqual(store.reviewHoldFor('yc-new'), { notBefore: '2026-12-07T02:00:00.000Z', paused: true, ycPaused: true });
  assert.deepEqual(store.reviewHoldFor('plain'), { notBefore: null, paused: false });
  setPaused({ yc: '2026-12-07T02:00:00.000Z' });
  assert.deepEqual(store.reviewHoldFor('yc-new'), { notBefore: '2026-12-07T02:00:00.000Z', paused: false });
  rmSync(path.join(jobsDir, 'review-holds.json'));
  assert.deepEqual(store.reviewHoldFor('yc-new'), { notBefore: null, paused: false });
  assert.deepEqual(store.ycPausedListingIds(), new Set());
});
