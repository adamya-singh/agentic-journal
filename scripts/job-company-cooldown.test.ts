import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { JobApplicationRecord, JobApplicationsStoreData } from '../src/lib/types';

// "companyCooldowns" in review-holds.json: worker and wide-net skip companies on active cooldown.
const testRoot = mkdtempSync(path.join(tmpdir(), 'agentic-journal-company-cooldown-'));
const jobsDir = path.join(testRoot, 'jobs');
const resumeDir = path.join(testRoot, 'resumes');
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = resumeDir;
process.env.BACKEND_DATA_DIR = path.join(testRoot, 'backend');
process.env.OPENCLAW_CLI_PATH = path.join(testRoot, 'missing-openclaw-cli.mjs');
process.env.DEPLOY_QUEUE_DIR = path.join(testRoot, 'deploy');

let store: typeof import('../src/app/api/jobs/application-store-utils');
let wideNet: typeof import('../src/app/api/jobs/wide-net/store');
let updateRoute: typeof import('../src/app/api/jobs/applications/update/route');

const earlier = '2026-12-01T12:00:00.000Z';
const future = '2099-01-16T05:00:00.000Z';
const past = '2020-01-01T00:00:00.000Z';

const listing = (id: string, company: string, link: string, savedAt = earlier) => ({
  id, company, companySummary: 'Builds things.', positionTitle: 'Software Engineer', location: 'New York, NY',
  applicationCategories: ['new-grad'], track: 'wide', status: 'saved', salary: 'not listed', link,
  source: { name: 'SimplifyJobs', link }, notes: 'Wide net: fixture.', savedAt, statusHistory: [], createdAt: savedAt, updatedAt: savedAt,
});

const record = (listingId: string, fields: Partial<JobApplicationRecord>): JobApplicationRecord => ({
  listingId, status: 'unstarted', resumeVariant: 'swe', attemptCount: 1, statusHistory: [], questions: [],
  createdAt: earlier, updatedAt: earlier, ...fields,
});

const waited = [
  { status: 'in-progress' as const, changedAt: '2026-12-02T00:00:00.000Z' },
  { status: 'awaiting-user-input' as const, changedAt: '2026-12-02T01:00:00.000Z' },
];

const setHolds = (value: unknown) =>
  writeFileSync(path.join(jobsDir, 'review-holds.json'), typeof value === 'string' ? value : JSON.stringify(value));

before(async () => {
  store = await import('../src/app/api/jobs/application-store-utils');
  wideNet = await import('../src/app/api/jobs/wide-net/store');
  updateRoute = await import('../src/app/api/jobs/applications/update/route');
  mkdirSync(jobsDir, { recursive: true });
  mkdirSync(resumeDir, { recursive: true });
  writeFileSync(path.join(resumeDir, 'Adamya_Singh_Resume_SWE.pdf'), '%PDF-test');
  writeFileSync(path.join(resumeDir, 'Adamya_Singh_Resume_MLE.pdf'), '%PDF-test');

  const listings = [
    listing('plain', 'Acme Corp', 'https://jobs.example.com/acme/1', '2026-11-01T12:00:00.000Z'),
    listing('sx-new', 'SpaceX', 'https://boards.greenhouse.io/spacex/jobs/1'),
    listing('sx-case', '  spacex  ', 'https://boards.greenhouse.io/spacex/jobs/2'),
    listing('sx-bank', 'SpaceX', 'https://boards.greenhouse.io/spacex/jobs/3'),
    listing('sx-approved', 'SpaceX', 'https://boards.greenhouse.io/spacex/jobs/4'),
    listing('tt-indef', 'TikTok', 'https://careers.tiktok.com/position/1'),
  ];
  writeFileSync(path.join(jobsDir, 'listings.json'), `${JSON.stringify({ schemaVersion: 1, listings })}\n`);

  const applications: JobApplicationsStoreData['applications'] = {
    'sx-bank': record('sx-bank', {
      status: 'awaiting-user-input',
      statusHistory: waited,
      awaitingInputSince: earlier,
      questions: [{ id: 'q1', prompt: 'Favorite language?', kind: 'text', required: true, resolution: 'pending', discoveredAt: earlier }],
    }),
    'sx-approved': record('sx-approved', {
      status: 'in-progress',
      statusHistory: [...waited, { status: 'in-progress', changedAt: '2026-12-03T09:00:00.000Z' }],
      resumeRequestedAt: '2026-12-03T09:00:00.000Z',
    }),
  };

  store.writeJobApplicationsStore({
    schemaVersion: 3,
    workerEnabled: true,
    enabledApplicationCategories: ['new-grad'],
    applications,
    answerBank: [
      {
        id: 'ab-1',
        prompt: 'Favorite language?',
        normalizedPrompt: store.normalizePrompt('Favorite language?'),
        kind: 'text',
        answer: 'Python',
        scope: 'general',
        confirmedAt: earlier,
        sourceListingId: 'plain',
      },
    ],
    documents: {},
    reviewItems: [],
    emailUpdates: { enabled: true, pending: [], processed: {} },
  });
});

after(() => rmSync(testRoot, { recursive: true, force: true }));

const preview = () =>
  store
    .buildClaimQueuePreview(
      store.readJobApplicationsStore(),
      JSON.parse(readFileSync(path.join(jobsDir, 'listings.json'), 'utf-8')).listings,
    )
    .map((entry) => entry.listingId);

test('invalid, empty, or expired companyCooldowns entries are ignored', () => {
  for (const value of [
    '{not json',
    { companyCooldowns: null },
    { companyCooldowns: ['SpaceX'] },
    { companyCooldowns: { SpaceX: false, TikTok: 123, Acme: 'not-a-date', Expired: past, ExpiredObj: { until: past } } },
  ]) {
    setHolds(value);
    assert.equal(store.readActiveCompanyCooldowns().size, 0, JSON.stringify(value));
  }
  assert.equal(preview().length, 5); // all except sx-bank (pending question without autoCompleteEligibleAt)
});

test('active companyCooldowns block worker claims, queue preview, answer-bank release, and wide-net offers', async () => {
  setHolds({
    companyCooldowns: {
      SpaceX: { until: future, reason: '10 apps per 30 days' },
      TikTok: true,
    },
  });

  // Preview skips sx-new, sx-case, tt-indef, but keeps plain and manually resumed sx-approved.
  assert.deepEqual(preview(), ['sx-approved', 'plain']);

  // Answer-bank auto-release skips sx-bank while SpaceX is on cooldown.
  const data = store.readJobApplicationsStore();
  assert.deepEqual(store.releaseApplicationsAnsweredByBank(data, '2026-12-17T12:00:00.000Z'), []);

  // reviewHoldFor respects timed and indefinite company cooldowns.
  assert.deepEqual(store.reviewHoldFor('sx-new'), { notBefore: future, paused: false });
  assert.deepEqual(store.reviewHoldFor('tt-indef'), { notBefore: null, paused: true, companyCooldown: { company: 'TikTok' } });
  assert.deepEqual(store.reviewHoldFor('plain'), { notBefore: null, paused: false });

  // Wide-net waiting count excludes cooldown-paused listings (only plain counts).
  const listings = JSON.parse(readFileSync(path.join(jobsDir, 'listings.json'), 'utf-8')).listings;
  assert.equal(wideNet.countWideNetWaiting(listings), 1);

  // Wide-net offerPostings refuses cooldown companies as `paused`, accepts others.
  const offered = wideNet.offerPostings([
    {
      company: 'SpaceX',
      title: 'Software Engineer New Grad - Starfall',
      location: 'Hawthorne, CA',
      link: 'https://boards.greenhouse.io/spacex/jobs/999',
      source: 'SimplifyJobs',
    },
    {
      company: 'Stripe',
      title: 'Software Engineer New Grad',
      location: 'San Francisco, CA',
      link: 'https://stripe.com/jobs/listing/new-grad/999',
      source: 'SimplifyJobs',
    },
  ]);
  assert.deepEqual(offered.outcomes, ['paused', 'accepted']);

  // Claim only picks sx-approved (manual resume) and plain, never sx-new / sx-case / tt-indef.
  const first = await store.claimNextJobApplication();
  assert.equal(first?.listing.id, 'sx-approved');
  await store.mutateJobApplicationsStore((d) => {
    d.applications['sx-approved'].status = 'submitted';
    store.releaseApplicationLease(d.applications['sx-approved']);
  });
  const second = await store.claimNextJobApplication();
  assert.equal(second?.listing.id, 'plain');
  await store.mutateJobApplicationsStore((d) => {
    d.applications.plain.status = 'submitted';
    store.releaseApplicationLease(d.applications.plain);
  });
  assert.equal(store.hasActionableJobApplications(), false);
  assert.equal(await store.claimNextJobApplication(), null);

  // Once SpaceX cooldown expires, SpaceX listings become claimable and answer-bank release unblocks sx-bank.
  setHolds({ companyCooldowns: { SpaceX: { until: past }, TikTok: true } });
  assert.deepEqual(preview().sort(), ['sx-case', 'sx-new']);
  assert.equal(store.hasActionableJobApplications(), true);
  const data2 = store.readJobApplicationsStore();
  assert.deepEqual(store.releaseApplicationsAnsweredByBank(data2, '2026-12-17T12:00:00.000Z'), ['sx-bank']);
});

test('a draft held by an open-ended company cooldown says so, not that Y Combinator is paused', async () => {
  const prompt = 'Why TikTok?';
  const leaseToken = 'tt-lease';
  const draftHeld = async (holds: unknown) => {
    setHolds(holds);
    await store.mutateJobApplicationsStore((data) => {
      data.reviewItems = data.reviewItems.filter((item) => item.listingId !== 'tt-indef');
      data.applications['tt-indef'] = record('tt-indef', {
        status: 'in-progress',
        questions: [{ id: 'why', prompt, kind: 'text', required: true, resolution: 'pending', discoveredAt: earlier }],
        lease: { token: leaseToken, claimedAt: earlier, expiresAt: '2100-01-01T00:00:00.000Z' },
      });
    });
    const response = await updateRoute.POST(new NextRequest('http://localhost/api/jobs/applications/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'record-auto-answers', listingId: 'tt-indef', leaseToken,
        answers: [{
          questionId: 'why', answer: 'I like the product.', confidence: 0.9, assumptions: [],
          docAppend: {
            status: 'saved', attemptedAt: earlier,
            entry: `openclaw - ${prompt} (TikTok — Software Engineer) I like the product.`,
          },
        }],
      }),
    }));
    assert.equal(response.status, 200);
    return (await response.json()).reviewHold;
  };

  assert.deepEqual(
    await draftHeld({ companyCooldowns: { TikTok: { paused: true, reason: 'too many applications' } } }),
    { until: null, companyCooldown: { company: 'TikTok', reason: 'too many applications' } },
  );
  // The YC pause alone does not hold a TikTok draft with no time: it gets the usual review deadline.
  const ordinary = await draftHeld({ ycPaused: true });
  assert.equal(typeof ordinary?.until, 'string');
  assert.equal(ordinary.ycPaused, undefined);
  assert.equal(ordinary.companyCooldown, undefined);
});
