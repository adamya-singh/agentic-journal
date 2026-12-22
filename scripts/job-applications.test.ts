import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { JobApplicationQuestion, JobEmailUpdatesState } from '../src/lib/types';

const testRoot = mkdtempSync(path.join(tmpdir(), 'agentic-journal-applications-'));
const jobsDir = path.join(testRoot, 'jobs');
const resumeDir = path.join(testRoot, 'resumes');
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = resumeDir;
// Employer stage changes can write journal tasks (online assessments).
process.env.BACKEND_DATA_DIR = path.join(testRoot, 'backend');
process.env.OPENCLAW_CLI_PATH = path.join(testRoot, 'missing-openclaw-cli.mjs');

let store: typeof import('../src/app/api/jobs/application-store-utils');
let jobStore: typeof import('../src/app/api/jobs/job-store-utils');
let answersRoute: typeof import('../src/app/api/jobs/applications/answers/route');
let preferencesRoute: typeof import('../src/app/api/jobs/applications/preferences/route');
let controlRoute: typeof import('../src/app/api/jobs/applications/control/route');
let updateRoute: typeof import('../src/app/api/jobs/applications/update/route');
let autopilotRoute: typeof import('../src/app/api/jobs/applications/autopilot/route');
let emailUpdatesRoute: typeof import('../src/app/api/jobs/applications/email-updates/route');
let trackerSyncRoute: typeof import('../src/app/api/jobs/applications/tracker-sync/route');
let reviewsRoute: typeof import('../src/app/api/jobs/applications/reviews/route');
let screenshotsRoute: typeof import('../src/app/api/jobs/applications/screenshots/route');
let questionScreenshotsRoute: typeof import('../src/app/api/jobs/applications/question-screenshots/route');
let questionScreenshotReadRoute: typeof import('../src/app/api/jobs/applications/question-screenshots/[listingId]/[screenshotId]/route');
let screenshotReadRoute: typeof import('../src/app/api/jobs/applications/screenshots/[listingId]/[screenshotId]/route');
const now = '2026-07-20T12:00:00.000Z';
const listings = [
  listing('saved-old', 'Software Engineer', 'saved', '2026-07-01T12:00:00.000Z'),
  listing('saved-new', 'Machine Learning Engineer', 'saved', '2026-07-19T12:00:00.000Z'),
  listing('starred', 'Platform Engineer', 'starred', '2026-06-01T12:00:00.000Z'),
  listing('applied', 'Applied Engineer', 'applied', '2026-05-01T12:00:00.000Z'),
  listing('archived', 'Archived Engineer', 'archived', '2026-04-01T12:00:00.000Z'),
];

before(async () => {
  store = await import('../src/app/api/jobs/application-store-utils');
  jobStore = await import('../src/app/api/jobs/job-store-utils');
  answersRoute = await import('../src/app/api/jobs/applications/answers/route');
  preferencesRoute = await import('../src/app/api/jobs/applications/preferences/route');
  controlRoute = await import('../src/app/api/jobs/applications/control/route');
  updateRoute = await import('../src/app/api/jobs/applications/update/route');
  autopilotRoute = await import('../src/app/api/jobs/applications/autopilot/route');
  emailUpdatesRoute = await import('../src/app/api/jobs/applications/email-updates/route');
  trackerSyncRoute = await import('../src/app/api/jobs/applications/tracker-sync/route');
  reviewsRoute = await import('../src/app/api/jobs/applications/reviews/route');
  screenshotsRoute = await import('../src/app/api/jobs/applications/screenshots/route');
  questionScreenshotsRoute = await import('../src/app/api/jobs/applications/question-screenshots/route');
  questionScreenshotReadRoute =
    await import('../src/app/api/jobs/applications/question-screenshots/[listingId]/[screenshotId]/route');
  screenshotReadRoute =
    await import('../src/app/api/jobs/applications/screenshots/[listingId]/[screenshotId]/route');
  mkdirSync(jobsDir, { recursive: true });
  mkdirSync(resumeDir, { recursive: true });
  writeFileSync(path.join(resumeDir, 'Adamya_Singh_Resume_SWE.pdf'), '%PDF-test');
  writeFileSync(path.join(resumeDir, 'Adamya_Singh_Resume_MLE.pdf'), '%PDF-test');
  writeFileSync(
    path.join(jobsDir, 'listings.json'),
    `${JSON.stringify({ schemaVersion: 1, listings })}\n`,
    'utf8',
  );
  store.writeJobApplicationsStore({
    schemaVersion: 3,
    workerEnabled: true,
    enabledApplicationCategories: ['spring-internship', 'new-grad'],
    applications: {},
    answerBank: [],
    documents: {},
    reviewItems: [],
    emailUpdates: { enabled: true, pending: [], processed: {} },
  });
});

after(() => rmSync(testRoot, { recursive: true, force: true }));

describe('job application state', () => {
  test('normalizes legacy and explicit multi-season listing categories', () => {
    assert.equal(jobStore.readJobListings().schemaVersion, 2);
    assert.deepEqual(
      jobStore.normalizeApplicationCategories({
        positionTitle: 'Software Engineering Internship - Fall 2026 / Summer 2027',
        jobType: 'new-grad',
      }),
      ['fall-internship', 'summer-internship'],
    );
    assert.deepEqual(
      jobStore.normalizeApplicationCategories({
        positionTitle: 'Agent Engineer (New Grad, Summer 2026)',
        jobType: 'new-grad',
      }),
      ['new-grad'],
    );
    assert.deepEqual(jobStore.normalizeApplicationCategories({ jobType: 'spring-coop' }), [
      'spring-internship',
    ]);
  });

  test('validates and persists category preferences without overriding pause', async () => {
    const invalid = await postPreferences({ enabledApplicationCategories: ['invalid'] });
    assert.equal(invalid.status, 400);

    await store.mutateJobApplicationsStore((data) => {
      data.workerEnabled = false;
    });
    const empty = await postPreferences({ enabledApplicationCategories: [] });
    assert.equal(empty.status, 200);
    const blockedStart = await postControl({ action: 'start' });
    assert.equal(blockedStart.status, 409);
    const paused = await postPreferences({
      enabledApplicationCategories: ['spring-internship', 'new-grad'],
    });
    const pausedBody = await paused.json();
    assert.equal(paused.status, 200);
    assert.equal(pausedBody.worker, undefined);
    assert.deepEqual(pausedBody.enabledApplicationCategories, ['spring-internship', 'new-grad']);
    await store.mutateJobApplicationsStore((data) => {
      data.workerEnabled = true;
    });
  });

  test('projects virtual statuses without rewriting listings', () => {
    const beforeValue = readFileSync(path.join(jobsDir, 'listings.json'), 'utf8');
    const view = store.buildJobApplicationsView();
    assert.deepEqual(view.counts, {
      unstarted: 3,
      inProgress: 0,
      awaitingInput: 0,
      submitted: 1,
      closed: 0,
    });
    assert.equal(view.applications.archived, undefined);
    assert.equal(view.applications.applied.status, 'submitted');
    assert.equal(view.applications['saved-new'].resumeVariant, 'mle');
    assert.equal(view.categoryCounts['new-grad'], 3);
    assert.equal(view.eligibleBacklog, 3);
    assert.equal(readFileSync(path.join(jobsDir, 'listings.json'), 'utf8'), beforeValue);
  });

  test('wakes an active worker when a newly enabled category has actionable work', async () => {
    await store.mutateJobApplicationsStore((data) => {
      data.enabledApplicationCategories = ['spring-internship'];
    });
    const response = await postPreferences({
      enabledApplicationCategories: ['spring-internship', 'new-grad'],
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.ok(body.worker);
  });

  test('shows archived listings only when their application is closed or the employer wrote back', async () => {
    await store.mutateJobApplicationsStore((data) => {
      data.applications.archived = {
        listingId: 'archived',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 1,
        statusHistory: [],
        questions: [],
        createdAt: now,
        updatedAt: now,
      };
    });
    assert.equal(store.buildJobApplicationsView().applications.archived, undefined);
    await store.mutateJobApplicationsStore((data) => {
      data.applications.archived.employerStage = 'received';
    });
    assert.equal(store.buildJobApplicationsView().applications.archived, undefined);
    await store.mutateJobApplicationsStore((data) => {
      data.applications.archived.employerStage = 'assessment';
    });
    assert.equal(store.buildJobApplicationsView().applications.archived.employerStage, 'assessment');
    await store.mutateJobApplicationsStore((data) => {
      delete data.applications.archived.employerStage;
    });
    await store.mutateJobApplicationsStore((data) => {
      store.setApplicationStatus(data.applications.archived, 'closed', now);
    });
    assert.equal(store.buildJobApplicationsView().applications.archived.status, 'closed');
  });

  test('prioritizes starred and prevents overlapping claims', async () => {
    const first = await store.claimNextJobApplication();
    assert.equal(first?.listing.id, 'starred');
    await store.mutateJobApplicationsStore((data) => {
      data.enabledApplicationCategories = ['spring-internship'];
    });
    assert.equal(await store.claimNextJobApplication(), null);
    await store.mutateJobApplicationsStore((data) => {
      store.releaseApplicationLease(data.applications.starred);
      store.setApplicationStatus(data.applications.starred, 'awaiting-user-input');
    });
    assert.equal(await store.claimNextJobApplication(), null);
    await store.mutateJobApplicationsStore((data) => {
      data.enabledApplicationCategories = ['new-grad'];
    });
    // While Adamya drives OpenClaw's browser from the Journal, nothing new starts.
    const browser = await import('../src/lib/openclaw-browser');
    browser.touchManualBrowserSession();
    assert.equal(await store.claimNextJobApplication(), null);
    browser.endManualBrowserSession();
    const second = await store.claimNextJobApplication();
    assert.equal(second?.listing.id, 'saved-new');
  });

  test('recovers stale leases', async () => {
    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-new'];
      if (!application.lease) throw new Error('expected active lease');
      application.lease.expiresAt = '2020-01-01T00:00:00.000Z';
    });
    const recovered = await store.claimNextJobApplication();
    assert.equal(recovered?.listing.id, 'saved-new');
    assert.equal(recovered?.application.attemptCount, 2);
  });

  test('a blocker reported again updates the one waiting instead of stacking copies', () => {
    const at = (minute: number) => `2026-09-19T05:${String(minute).padStart(2, '0')}:00.000Z`;
    const signIn = (minute: number) => store.createActionQuestion({
      prompt: 'Sign in to LinkedIn',
      // Each challenge page has a one-time URL, so ids never match.
      pageUrl: `https://www.linkedin.com/checkpoint/challenge/${minute}`,
      now: at(minute),
    });
    const field = { id: 'q-email', prompt: 'Email', kind: 'text' as const, required: true, resolution: 'pending' as const, discoveredAt: at(0) };
    let questions = store.mergeApplicationQuestions([field], [signIn(1)]);
    questions = store.mergeApplicationQuestions(questions, [signIn(2)]);
    questions = store.mergeApplicationQuestions(questions, [
      store.createActionQuestion({ prompt: 'Complete the CAPTCHA', now: at(3) }),
    ]);
    const blockers = questions.filter((question) => question.kind === 'action');
    assert.equal(blockers.length, 1);
    assert.equal(blockers[0].prompt, 'Complete the CAPTCHA');
    assert.equal(blockers[0].id, signIn(1).id);
    assert.equal(blockers[0].occurrences, 3);
    assert.equal(blockers[0].firstDiscoveredAt, at(1));
    assert.ok(questions.some((question) => question.id === 'q-email'));

    // A submit confirmation is its own step, and an answered blocker is history.
    questions = store.mergeApplicationQuestions(
      questions.map((question) => question.kind === 'action' ? { ...question, resolution: 'answered' as const } : question),
      [store.createActionQuestion({ prompt: 'Confirm whether this application was submitted', now: at(4) }), signIn(5)],
    );
    assert.deepEqual(
      questions.filter((question) => question.kind === 'action').map((question) => [question.resolution, question.occurrences ?? 1]),
      [['pending', 1], ['pending', 1], ['answered', 3]],
    );

    // Copies already on disk collapse when read.
    const stacked = [1, 2, 3, 4].map(signIn);
    const collapsed = store.collapseRepeatedActionQuestions([field, ...stacked]);
    assert.equal(collapsed.length, 2);
    assert.equal(collapsed[1].discoveredAt, at(4));
    assert.equal(collapsed[1].occurrences, 4);
    assert.equal(collapsed[1].firstDiscoveredAt, at(1));
  });

  test('creates deterministic question IDs and confirmed answer entries', async () => {
    const params = {
      prompt: 'Are you authorized to work?',
      kind: 'single-select' as const,
      pageUrl: 'https://example.com/apply#question',
      options: [
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No' },
      ],
    };
    assert.equal(
      store.createApplicationQuestionId(params),
      store.createApplicationQuestionId({ ...params, pageUrl: 'https://example.com/apply' }),
    );
    await store.mutateJobApplicationsStore((data) => {
      store.upsertConfirmedAnswer({
        store: data,
        listingId: 'saved-new',
        question: {
          id: store.createApplicationQuestionId(params),
          ...params,
          required: true,
          resolution: 'answered',
          discoveredAt: now,
        },
        answer: 'yes',
        confirmedAt: now,
      });
    });
    assert.equal(store.readJobApplicationsStore().answerBank.length, 1);
  });

  test('file answers: sanitize, parse, magic bytes, existence-gated bank matches', () => {
    assert.equal(store.sanitizeUploadFileName('../..//weird name!.pdf'), 'weird-name-.pdf');

    const uploadId = '12345678-1234-4123-8123-123456789abc';
    const ref = store.buildFileAnswer(uploadId, 'transcript.pdf');
    assert.deepEqual(store.parseFileAnswer(ref), { uploadId, fileName: 'transcript.pdf' });
    assert.equal(store.parseFileAnswer('file:not-a-uuid/x.pdf'), null);
    assert.equal(store.parseFileAnswer('file:12345678-1234-4123-8123-123456789abc/../x'), null);

    assert.equal(store.validateUploadBytes('a.pdf', Buffer.from('%PDF-1.4')), true);
    assert.equal(store.validateUploadBytes('a.pdf', Buffer.from('nope')), false);
    assert.equal(store.validateUploadBytes('a.jpg', Buffer.from([0xff, 0xd8, 0xff, 0x00])), true);
    assert.equal(store.validateUploadBytes('a.exe', Buffer.from('MZ')), false);

    assert.equal(store.applicationFileExists(ref), false);
    const filePath = store.getApplicationFilePath(uploadId, 'transcript.pdf');
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, '%PDF-1.4');
    assert.equal(store.applicationFileExists(ref), true);

    const question = {
      id: 'file-q1',
      prompt: 'Transcript',
      kind: 'file' as const,
      required: true,
      resolution: 'pending' as const,
      discoveredAt: now,
    };
    const bank = [
      {
        id: 'bank-file-1',
        normalizedPrompt: 'transcript',
        prompt: 'Transcript',
        kind: 'file' as const,
        answer: ref,
        confirmedAt: now,
        sourceListingId: 'saved-new',
        scope: 'general' as const,
      },
    ];
    assert.equal(store.findAnswerBankMatch(question, bank)?.usable, true);
    rmSync(path.dirname(filePath), { recursive: true, force: true });
    assert.equal(store.findAnswerBankMatch(question, bank)?.usable, false);
  });

  test('screenshot dimension gates reject over-tall and too-narrow images', () => {
    const syntheticPng = (width: number, height: number): Buffer => {
      const buffer = Buffer.alloc(60);
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0);
      buffer.write('IHDR', 12, 'ascii');
      buffer.writeUInt32BE(width, 16);
      buffer.writeUInt32BE(height, 20);
      buffer.write('IEND', buffer.length - 8, 'ascii');
      return buffer;
    };

    const good = syntheticPng(1900, 1800);
    assert.equal(store.isPng(good), true);
    assert.deepEqual(store.getPngDimensions(good), { width: 1900, height: 1800 });
    assert.equal(1800 <= store.JOB_APPLICATION_SCREENSHOT_MAX_HEIGHT_PX, true);
    assert.equal(1900 >= store.JOB_APPLICATION_SCREENSHOT_MIN_WIDTH_PX, true);

    const tall = store.getPngDimensions(syntheticPng(1900, 9800));
    assert.equal(tall.height > store.JOB_APPLICATION_SCREENSHOT_MAX_HEIGHT_PX, true);

    // The downscaled-sliver signature the OpenClaw tool produces for long pages.
    const sliver = store.getPngDimensions(syntheticPng(380, 2000));
    assert.equal(sliver.width < store.JOB_APPLICATION_SCREENSHOT_MIN_WIDTH_PX, true);
  });

  test('uses retry delays and validates both resume PDFs', () => {
    const hour = 60 * 60 * 1000;
    assert.deepEqual(store.JOB_APPLICATION_RETRY_DELAYS_MS, [hour / 12, hour / 2, 2 * hour, 8 * hour, 12 * hour, 24 * hour]);
    // Every failure before the limit has a wait of its own.
    assert.equal(store.JOB_APPLICATION_RETRY_DELAYS_MS.length, store.JOB_APPLICATION_FAILURE_LIMIT - 1);
    const total = store.JOB_APPLICATION_RETRY_DELAYS_MS.reduce((sum, wait) => sum + wait, 0);
    assert.ok(total > 44 * hour && total <= 48 * hour, 'Adamya is asked after about two days of failing');
    assert.deepEqual(store.getJobApplicationReadiness().missingFiles, []);
    assert.equal(store.getJobApplicationReadiness().ready, true);
  });

  test('validates partial answers, explicit skips, and exactly-once wake decisions', async () => {
    const discoveredAt = new Date().toISOString();
    await store.mutateJobApplicationsStore((data) => {
      data.applications['saved-old'] = {
        listingId: 'saved-old',
        status: 'awaiting-user-input',
        resumeVariant: 'swe',
        attemptCount: 1,
        statusHistory: [{ status: 'awaiting-user-input', changedAt: discoveredAt }],
        questions: [
          {
            id: 'required-text',
            prompt: 'Why this role?',
            kind: 'text',
            required: true,
            resolution: 'pending',
            discoveredAt,
          },
          {
            id: 'optional-choice',
            prompt: 'Preferred office?',
            kind: 'single-select',
            required: false,
            options: [{ value: 'boston', label: 'Boston' }],
            resolution: 'pending',
            discoveredAt,
          },
        ],
        createdAt: discoveredAt,
        updatedAt: discoveredAt,
      };
    });

    const invalid = await postAnswers({
      listingId: 'saved-old',
      responses: [{ questionId: 'required-text', skip: true }],
    });
    assert.equal(invalid.status, 400);

    const partial = await postAnswers({
      listingId: 'saved-old',
      responses: [{ questionId: 'required-text', answer: 'I like the mission.' }],
    });
    assert.equal(partial.status, 200);
    assert.equal(
      store.readJobApplicationsStore().applications['saved-old'].status,
      'awaiting-user-input',
    );

    const final = await postAnswers({
      listingId: 'saved-old',
      resumeVariant: 'mle',
      responses: [{ questionId: 'optional-choice', skip: true }],
    });
    const finalBody = await final.json();
    assert.equal(final.status, 200);
    assert.ok(finalBody.worker, 'the final pending answer should make one wake attempt');
    assert.equal(finalBody.application.status, 'in-progress');
    assert.equal(finalBody.application.resumeOverride, 'mle');

    const duplicate = await postAnswers({
      listingId: 'saved-old',
      responses: [{ questionId: 'optional-choice', skip: true }],
    });
    const duplicateBody = await duplicate.json();
    assert.equal(duplicate.status, 200);
    assert.equal(duplicateBody.worker, undefined);
    assert.equal(store.readJobApplicationsStore().answerBank.length, 2);
  });

  test('guards submission and changes application and lead status once', async () => {
    const leaseToken = 'submission-lease';
    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-old'];
      application.lease = {
        token: leaseToken,
        claimedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      };
    });
    const missingCapture = await postUpdate({
      action: 'submission-attempted',
      listingId: 'saved-old',
      leaseToken,
    });
    assert.equal(missingCapture.status, 409);
    const started = await postUpdate({
      action: 'start-screenshot-capture',
      listingId: 'saved-old',
      leaseToken,
    });
    const startedBody = await started.json();
    const captureId = startedBody.application.incompleteScreenshotCapture.id as string;
    const invalidLeaseUpload = await postScreenshot({
      listingId: 'saved-old',
      leaseToken: 'wrong-lease',
      captureId,
      pageNumber: 1,
      segmentNumber: 1,
      label: 'Application',
      bytes: pngFixture(),
    });
    assert.equal(invalidLeaseUpload.status, 409);
    const invalidImage = await postScreenshot({
      listingId: 'saved-old',
      leaseToken,
      captureId,
      pageNumber: 1,
      segmentNumber: 1,
      label: 'Application',
      bytes: Buffer.from('not a png'),
    });
    assert.equal(invalidImage.status, 400);
    const uploaded = await postScreenshot({
      listingId: 'saved-old',
      leaseToken,
      captureId,
      pageNumber: 1,
      segmentNumber: 1,
      label: 'Application',
      bytes: pngFixture(),
    });
    assert.equal(uploaded.status, 201);
    const uploadedBody = await uploaded.json();
    const screenshotResponse = await screenshotReadRoute.GET(
      new Request('http://localhost/screenshot'),
      {
        params: Promise.resolve({
          listingId: 'saved-old',
          screenshotId: uploadedBody.screenshot.id,
        }),
      },
    );
    assert.equal(screenshotResponse.status, 200);
    assert.equal(screenshotResponse.headers.get('cache-control'), 'private, no-store, max-age=0');
    assert.deepEqual(Buffer.from(await screenshotResponse.arrayBuffer()), pngFixture());
    const duplicate = await postScreenshot({
      listingId: 'saved-old',
      leaseToken,
      captureId,
      pageNumber: 1,
      segmentNumber: 1,
      label: 'Duplicate',
      bytes: pngFixture(),
    });
    assert.equal(duplicate.status, 409);
    const completed = await postUpdate({
      action: 'complete-screenshot-capture',
      listingId: 'saved-old',
      leaseToken,
      captureId,
    });
    assert.equal(completed.status, 200);
    const premature = await postUpdate({
      action: 'submitted',
      listingId: 'saved-old',
      leaseToken,
    });
    assert.equal(premature.status, 409);
    assert.equal(
      (
        await postUpdate({
          action: 'submission-attempted',
          listingId: 'saved-old',
          leaseToken,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await postUpdate({
          action: 'submitted',
          listingId: 'saved-old',
          leaseToken,
          message: 'Thank you for applying',
        })
      ).status,
      200,
    );
    const saved = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(saved.status, 'submitted');
    assert.equal(saved.screenshotCapture?.screenshots.length, 1);
    assert.equal(saved.incompleteScreenshotCapture, undefined);
    assert.equal(saved.submissionEvidence?.message, 'Thank you for applying');
    assert.equal(
      JSON.parse(readFileSync(path.join(jobsDir, 'listings.json'), 'utf8')).listings.find(
        (candidate: { id: string }) => candidate.id === 'saved-old',
      ).status,
      'applied',
    );
  });

  test('retains partial screenshots and blocks submission after capture failure', async () => {
    const leaseToken = 'failed-capture-lease';
    await store.mutateJobApplicationsStore((data) => {
      data.applications.starred = {
        listingId: 'starred',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 1,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        lease: {
          token: leaseToken,
          claimedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
        createdAt: now,
        updatedAt: now,
      };
    });
    const started = await postUpdate({
      action: 'start-screenshot-capture',
      listingId: 'starred',
      leaseToken,
    });
    const captureId = (await started.json()).application.incompleteScreenshotCapture.id as string;
    assert.throws(() =>
      store.getApplicationScreenshotFilePath('../unsafe', '00000000-0000-4000-8000-000000000000'),
    );
    assert.equal(
      (
        await postScreenshot({
          listingId: 'starred',
          leaseToken,
          captureId,
          pageNumber: 1,
          segmentNumber: 1,
          label: 'Contact information',
          bytes: pngFixture(),
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await postUpdate({
          action: 'screenshot-capture-failed',
          listingId: 'starred',
          leaseToken,
          captureId,
          error: 'The review page remained blank after three capture attempts.',
        })
      ).status,
      200,
    );
    // A page that would not capture is retried like any failed run, not handed to Adamya at once.
    const application = store.readJobApplicationsStore().applications.starred;
    assert.equal(application.status, 'in-progress');
    assert.equal(application.lease, undefined);
    assert.equal(application.incompleteScreenshotCapture?.screenshots.length, 1);
    assert.match(application.incompleteScreenshotCapture?.error ?? '', /three capture attempts/);
    assert.equal(application.failureStreak, 1);
    assert.equal(application.lastError?.code, 'screenshot-capture-failed');
    assert.ok(application.nextRetryAt && Date.parse(application.nextRetryAt) > Date.now());
    assert.equal(application.questions.length, 0);
    assert.equal(store.isSubmissionBlockedByReview(store.readJobApplicationsStore(), application, new Date()), false);
  });

  test('serializes concurrent atomic application updates', async () => {
    const increments = 12;
    await Promise.all(
      Array.from({ length: increments }, () =>
        store.mutateJobApplicationsStore((data) => {
          data.applications.starred.attemptCount += 1;
        }),
      ),
    );
    assert.equal(store.readJobApplicationsStore().applications.starred.attemptCount, 13);
  });

  test('progress heartbeats persist, require the lease, and clear on the next claim', async () => {
    const leaseToken = 'progress-lease';
    // The submission test above moved saved-old's lead to 'applied'; bring it
    // back into the claimable pool for this scenario.
    const listingsPath = path.join(jobsDir, 'listings.json');
    const storedListings = JSON.parse(readFileSync(listingsPath, 'utf8'));
    storedListings.listings.find(
      (candidate: { id: string; status: string }) => candidate.id === 'saved-old',
    ).status = 'saved';
    writeFileSync(listingsPath, `${JSON.stringify(storedListings)}\n`, 'utf8');
    await store.mutateJobApplicationsStore((data) => {
      data.workerEnabled = true;
      data.enabledApplicationCategories = ['spring-internship', 'new-grad'];
      for (const [id, application] of Object.entries(data.applications)) {
        store.releaseApplicationLease(application);
        if (id !== 'saved-old' && !store.isApplicationFinished(application)) {
          store.setApplicationStatus(application, 'awaiting-user-input', now);
          application.autoCompleteEligibleAt = '2100-01-01T00:00:00.000Z';
        }
      }
      data.applications['saved-old'] = {
        listingId: 'saved-old',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 1,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        lease: {
          token: leaseToken,
          claimedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
        createdAt: now,
        updatedAt: now,
      };
    });

    const posted = await postUpdate({
      action: 'progress',
      listingId: 'saved-old',
      leaseToken,
      step: 'answer-questions',
      label: 'Answering questions',
      detail: 'question 5 of 12',
    });
    assert.equal(posted.status, 200);
    // Round-trips the normalization whitelist (a dropped field would vanish here).
    const persisted = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(persisted.progress?.step, 'answer-questions');
    assert.equal(persisted.progress?.label, 'Answering questions');
    assert.equal(persisted.progress?.detail, 'question 5 of 12');
    assert.ok(persisted.progress?.updatedAt);

    const rejected = await postUpdate({
      action: 'progress',
      listingId: 'saved-old',
      leaseToken: 'wrong-token',
      step: 'submit',
      label: 'Submitting',
    });
    assert.equal(rejected.status, 409);

    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-old'];
      if (!application.lease) throw new Error('expected active lease');
      application.lease.expiresAt = '2020-01-01T00:00:00.000Z';
    });
    const reclaimed = await store.claimNextJobApplication();
    assert.equal(reclaimed?.listing.id, 'saved-old');
    assert.equal(reclaimed?.application.progress, undefined);
  });

  test('reconciles stale leases into the retry ladder without touching live runs', async () => {
    const staleLease = (expiresAt: string) => ({
      token: 'stale-token',
      claimedAt: '2026-07-20T11:00:00.000Z',
      expiresAt,
    });
    await store.mutateJobApplicationsStore((data) => {
      data.workerEnabled = true;
      // First-attempt dead run -> synthesized retry with backoff.
      data.applications['saved-new'] = {
        listingId: 'saved-new',
        status: 'in-progress',
        resumeVariant: 'mle',
        attemptCount: 1,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        lease: staleLease('2020-01-01T00:00:00.000Z'),
        progress: { step: 'navigate', label: 'Navigating', updatedAt: now },
        incompleteScreenshotCapture: {
          id: '00000000-0000-4000-8000-00000000aaaa',
          attemptCount: 1,
          startedAt: now,
          screenshots: [],
        },
        createdAt: now,
        updatedAt: now,
      };
      // The last dead run the retries allow -> escalates to the user.
      data.applications.starred = {
        listingId: 'starred',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 8,
        failureStreak: 6,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        lease: staleLease('2020-01-01T00:00:00.000Z'),
        createdAt: now,
        updatedAt: now,
      };
      // Died after submission-attempted -> ambiguous, never auto-retried.
      data.applications.applied = {
        listingId: 'applied',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 1,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        submissionAttemptedAt: now,
        lease: staleLease('2020-01-01T00:00:00.000Z'),
        createdAt: now,
        updatedAt: now,
      };
      // Resumed by Adamya long after its last run: waiting to be claimed, not dead.
      data.applications.archived = {
        listingId: 'archived',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 4,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        lastAttemptAt: '2026-07-01T00:00:00.000Z',
        resumeRequestedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      // Reported `retry` after clicking Submit, before that asked him (Dec 2026): no lease, a retry time no claim
      // honours -> asked whether it went in.
      data.applications.stranded = {
        listingId: 'stranded',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 1,
        failureStreak: 1,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        submissionAttemptedAt: now,
        nextRetryAt: '2020-01-01T00:00:00.000Z',
        lastError: { code: 'page-load', message: 'Greenhouse returned 422.', occurredAt: now, retryable: true },
        createdAt: now,
        updatedAt: now,
      };
      // The same, but its last error is an older run's, from before Submit was clicked: it is not repeated to him.
      data.applications['stranded-old'] = {
        ...data.applications.stranded,
        listingId: 'stranded-old',
        lastError: { code: 'page-load', message: 'An older timeout.', occurredAt: '2020-01-01T00:00:00.000Z', retryable: true },
      };
      // Live run -> untouched.
      data.applications['saved-old'] = {
        listingId: 'saved-old',
        status: 'in-progress',
        resumeVariant: 'swe',
        attemptCount: 1,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [],
        lease: staleLease('2100-01-01T00:00:00.000Z'),
        progress: { step: 'capture', label: 'Capturing', updatedAt: now },
        createdAt: now,
        updatedAt: now,
      };
    });

    const result = await store.reconcileStaleJobApplicationLeases();
    assert.deepEqual(result.reconciled.map((entry) => entry.listingId).sort(), [
      'applied',
      'saved-new',
      'starred',
      'stranded',
      'stranded-old',
    ]);

    const data = store.readJobApplicationsStore();
    const retried = data.applications['saved-new'];
    assert.equal(retried.status, 'in-progress');
    assert.equal(retried.lastError?.code, 'run-interrupted');
    assert.equal(retried.lastError?.retryable, true);
    assert.equal(retried.lease, undefined);
    assert.equal(retried.progress, undefined);
    assert.ok(retried.nextRetryAt && Date.parse(retried.nextRetryAt) > Date.now());
    assert.match(retried.incompleteScreenshotCapture?.error ?? '', /Run interrupted/);
    assert.match(retried.lastError?.message ?? '', /claimed at 11:00 UTC.*“Navigating”/);
    assert.deepEqual(
      retried.errorHistory?.map((event) => [event.source, event.attempt, event.lastStep]),
      [['recovery', 1, 'Navigating']],
    );
    assert.equal(retried.failureStreak, 1);

    const waiting = data.applications.archived;
    assert.equal(waiting.lastError, undefined);
    assert.equal(waiting.nextRetryAt, undefined);

    const escalated = data.applications.starred;
    assert.equal(escalated.status, 'awaiting-user-input');
    assert.equal(escalated.lastError?.code, 'run-interrupted');
    assert.equal(escalated.lastError?.retryable, false);
    assert.equal(escalated.lease, undefined);
    assert.equal(escalated.nextRetryAt, undefined);
    assert.ok(
      escalated.questions.some(
        (question) => question.prompt === 'Automation needs help with this application',
      ),
    );

    const ambiguous = data.applications.applied;
    assert.equal(ambiguous.status, 'awaiting-user-input');
    assert.equal(ambiguous.lease, undefined);
    assert.equal(ambiguous.nextRetryAt, undefined);
    assert.ok(
      ambiguous.questions.some(
        (question) => question.prompt === 'Confirm whether this application was submitted',
      ),
    );

    const stranded = data.applications.stranded;
    assert.equal(stranded.status, 'awaiting-user-input');
    const asked = (id: string) => data.applications[id].questions.find((question) => question.prompt === 'Confirm whether this application was submitted');
    assert.match(asked('stranded')?.helpText ?? '', /^Submit was clicked .+ and no confirmation was seen\. That run then reported: Greenhouse returned 422\. /);
    assert.equal(data.applications['stranded-old'].status, 'awaiting-user-input');
    assert.match(asked('stranded-old')?.helpText ?? '', /^Submit was clicked .+ and no confirmation was seen\. The worker did not try again/);

    const live = data.applications['saved-old'];
    assert.equal(live.status, 'in-progress');
    assert.equal(live.lease?.token, 'stale-token');
    assert.equal(live.lastError, undefined);
    assert.equal(live.progress?.step, 'capture');

    // With no stale leases left, the reconcile is a byte-identical no-op.
    const before = readFileSync(path.join(jobsDir, 'applications.json'), 'utf8');
    const second = await store.reconcileStaleJobApplicationLeases();
    assert.deepEqual(second.reconciled, []);
    assert.equal(readFileSync(path.join(jobsDir, 'applications.json'), 'utf8'), before);
    await store.mutateJobApplicationsStore((data) => {
      delete data.applications.stranded;
      delete data.applications['stranded-old'];
    });
  });

  test('queue preview mirrors claim ordering and exclusions', () => {
    const futureIso = '2100-01-01T00:00:00.000Z';
    const record = (
      listingId: string,
      overrides: Partial<import('../src/lib/types').JobApplicationRecord> = {},
    ) => ({
      listingId,
      status: 'unstarted' as const,
      resumeVariant: 'swe' as const,
      attemptCount: 0,
      statusHistory: [],
      questions: [],
      createdAt: now,
      updatedAt: now,
      ...overrides,
    });
    const previewListing = (id: string, status: string, savedAt: string) => ({
      ...listing(id, 'Software Engineer', status, savedAt),
      applicationCategories: ['new-grad' as const],
    });
    const preview = store.buildClaimQueuePreview(
      {
        schemaVersion: 2,
        workerEnabled: true,
        enabledApplicationCategories: ['new-grad'],
        applications: {
          'resume-req': record('resume-req', { resumeRequestedAt: now }),
          'blocked-awaiting': record('blocked-awaiting', { status: 'awaiting-user-input' }),
          'blocked-lease': record('blocked-lease', {
            status: 'in-progress',
            lease: { token: 'live', claimedAt: now, expiresAt: futureIso },
          }),
          'blocked-backoff': record('blocked-backoff', {
            status: 'in-progress',
            nextRetryAt: futureIso,
          }),
        },
        answerBank: [],
        reviewItems: [],
      } as never,
      [
        previewListing('saved-older', 'saved', '2026-07-01T12:00:00.000Z'),
        previewListing('blocked-awaiting', 'saved', '2026-07-18T12:00:00.000Z'),
        previewListing('blocked-lease', 'saved', '2026-07-18T12:00:00.000Z'),
        previewListing('blocked-backoff', 'saved', '2026-07-18T12:00:00.000Z'),
        previewListing('saved-newer', 'saved', '2026-07-19T12:00:00.000Z'),
        previewListing('starred-a', 'starred', '2026-06-01T12:00:00.000Z'),
        previewListing('resume-req', 'saved', '2026-07-05T12:00:00.000Z'),
        previewListing('archived-x', 'archived', '2026-07-18T12:00:00.000Z'),
      ] as never,
    );
    assert.deepEqual(
      preview.map((entry) => [entry.listingId, entry.rank, entry.reason]),
      [
        ['resume-req', 1, 'resume-requested'],
        ['starred-a', 2, 'starred'],
        ['saved-newer', 3, 'saved'],
        ['saved-older', 4, 'saved'],
      ],
    );
  });

  test('an application that blocks on questions is draftable at once, and partial work does not move that', () => {
    const application: import('../src/lib/types').JobApplicationRecord = {
      listingId: 'boundary', status: 'in-progress' as const, resumeVariant: 'swe' as const,
      attemptCount: 1, statusHistory: [], createdAt: now, updatedAt: now,
      questions: [{ id: 'open', prompt: 'Why us?', kind: 'text', required: true, resolution: 'pending', discoveredAt: now }],
    };
    store.setApplicationStatus(application, 'awaiting-user-input', now);
    assert.equal(application.awaitingInputSince, now);
    assert.equal(application.autoCompleteEligibleAt, now);
    store.setApplicationStatus(application, 'awaiting-user-input', '2026-07-20T18:00:00.000Z');
    assert.equal(application.autoCompleteEligibleAt, now);
    assert.equal(store.isApplicationClaimable(application, new Date(now)), true);
    // "+1 day" still holds a draft back.
    application.autoCompleteEligibleAt = '2026-07-21T12:00:00.000Z';
    assert.equal(store.isApplicationClaimable(application, new Date('2026-07-21T11:59:59.999Z')), false);
    assert.equal(store.isApplicationClaimable(application, new Date('2026-07-21T12:00:00.000Z')), true);
    assert.equal(store.JOB_APPLICATION_REVIEW_WINDOW_MS, 24 * 60 * 60 * 1000);
  });

  test('formats and deduplicates exact prefixed Google Doc entries', () => {
    const entry = store.buildGoogleDocAutoAnswerEntry({
      question: 'Which phone type?', company: 'Example', role: 'Engineer', answer: 'Home Cellular',
    });
    assert.equal(entry, 'openclaw - Which phone type? (Example — Engineer) Home Cellular');
    assert.equal(store.googleDocContainsExactEntry(`older\n${entry}\n`, entry), true);
    assert.equal(store.googleDocContainsExactEntry('openclaw - Which phone type? other', entry), false);
  });

  test('rejects wrong employment dates atomically and preserves refreshed source metadata', async () => {
    const dateSource = { experienceId: 'moodys', field: 'end' as const, value: '2026-08', attemptCount: 2 };
    const question = { id: 'employment-date', prompt: "Moody's Analytics (Intern) - End Date", kind: 'text' as const,
      required: true, resolution: 'pending' as const, discoveredAt: now, employmentDateField: 'end' as const, dateSource };
    await store.mutateJobApplicationsStore((data) => {
      data.applications['saved-new'] = {
        listingId: 'saved-new', status: 'in-progress', resumeVariant: 'mle', attemptCount: 2,
        statusHistory: [], questions: [question],
        lease: { token: 'date-lease', claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' }, createdAt: now, updatedAt: now,
      };
    });
    assert.deepEqual(store.readJobApplicationsStore().applications['saved-new'].questions[0].dateSource, dateSource);
    const { dateSource: _source, ...withoutSource } = question;
    const merged = store.mergeApplicationQuestions([question], [withoutSource])[0];
    assert.equal(merged.dateSource, undefined);
    assert.equal(merged.employmentDateField, 'end');
    const payload = (answer: string) => ({ action: 'record-auto-answers', listingId: 'saved-new', leaseToken: 'date-lease',
      answers: [{ questionId: question.id, answer, confidence: 0.98, assumptions: ['Simplify date'],
        docAppend: { status: 'failed', entry: store.buildGoogleDocAutoAnswerEntry({ question: question.prompt, company: 'Example', role: 'Machine Learning Engineer', answer }), attemptedAt: now, error: 'unavailable' } }] });
    const reviewsBefore = store.readJobApplicationsStore().reviewItems.length;
    assert.equal((await postUpdate(payload('08/2025'))).status, 400);
    const data = store.readJobApplicationsStore();
    assert.equal(data.applications['saved-new'].questions[0].resolution, 'pending');
    assert.equal(data.reviewItems.length, reviewsBefore);
    assert.equal((await postUpdate({ action: 'record-questions', listingId: 'saved-new', leaseToken: 'date-lease', retainLease: true,
      questions: [{ ...question, dateSource: { ...dateSource, attemptCount: 1 } }] })).status, 400);
    assert.equal((await postUpdate({ action: 'record-questions', listingId: 'saved-new', leaseToken: 'date-lease', retainLease: true,
      questions: [withoutSource] })).status, 200);
    assert.equal((await postUpdate(payload('08/2026'))).status, 400);
    assert.equal((await postUpdate({ action: 'record-questions', listingId: 'saved-new', leaseToken: 'date-lease', retainLease: true, questions: [question] })).status, 200);
    assert.equal(store.readJobApplicationsStore().applications['saved-new'].lease?.token, 'date-lease');
    assert.equal((await postUpdate(payload('08/2026'))).status, 200);
  });

  test('records generated provenance, tolerates Doc failure, and confirms through review', async () => {
    const leaseToken = 'auto-answer-lease';
    await store.mutateJobApplicationsStore((data) => {
      data.applications['saved-new'] = {
        listingId: 'saved-new', status: 'in-progress', resumeVariant: 'mle', attemptCount: 2,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        questions: [{ id: 'phone-type', prompt: 'Which phone type?', kind: 'single-select', required: true,
          options: [{ value: 'Home Cellular', label: 'Home Cellular' }], resolution: 'pending', discoveredAt: now }],
        lease: { token: leaseToken, claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' },
        createdAt: now, updatedAt: now,
      };
    });
    const response = await postUpdate({
      action: 'record-auto-answers', listingId: 'saved-new', leaseToken,
      answers: [{ questionId: 'phone-type', answer: 'Home Cellular', confidence: 0.62,
        assumptions: ['Phone type was not in confirmed sources.'],
        clarificationPrompt: 'I selected Home Cellular. Which phone type should I use in future?',
        docAppend: { status: 'failed', entry: 'openclaw - Which phone type? (Example — Machine Learning Engineer) Home Cellular', attemptedAt: now, error: 'Google Docs unavailable' } }],
    });
    assert.equal(response.status, 200);
    let data = store.readJobApplicationsStore();
    assert.equal(data.applications['saved-new'].questions[0].resolution, 'auto-resolved');
    assert.equal(data.applications['saved-new'].questions[0].generatedAnswer?.docAppend.status, 'failed');
    assert.equal(data.answerBank.some((entry) => entry.sourceListingId === 'saved-new' && entry.prompt === 'Which phone type?'), false);
    const review = data.reviewItems.find((item) => item.questionId === 'phone-type');
    assert.ok(review);
    await store.mutateJobApplicationsStore((store) => {
      store.applications['saved-new'].questions.push(
        { id: 'matching-phone', prompt: 'Which phone type?', kind: 'single-select', required: true,
          resolution: 'pending', discoveredAt: now, options: [{ value: 'Home Cellular', label: 'Home Cellular' }] },
        { id: 'different-options', prompt: 'Which phone type?', kind: 'single-select', required: true,
          resolution: 'pending', discoveredAt: now, options: [{ value: 'Work', label: 'Work' }] },
        { id: 'unrelated', prompt: 'Other question?', kind: 'text', required: true,
          resolution: 'pending', discoveredAt: now },
      );
    });
    const confirmed = await postReview({ reviewId: review.id, action: 'confirm' });
    assert.equal(confirmed.status, 200);
    const savedResult = await confirmed.json();
    assert.equal(savedResult.reviews[0].status, 'confirmed');
    assert.ok(savedResult.answerBank.some((entry: { prompt: string }) => entry.prompt === 'Which phone type?'));
    assert.ok(Array.isArray(savedResult.bankMatches));
    assert.deepEqual(savedResult.bankMatches.map((match: { questionId: string }) => match.questionId),
      ['matching-phone', 'different-options']);
    assert.equal(savedResult.bankMatches[0].bankMatch.usable, true);
    assert.equal(savedResult.bankMatches[1].bankMatch.usable, false);
    assert.match(confirmed.headers.get('Server-Timing')!, /review-save;dur=/);
    data = store.readJobApplicationsStore();
    assert.equal(data.reviewItems.find((item) => item.id === review.id)?.status, 'confirmed');
    assert.equal(data.answerBank.some((entry) => entry.prompt === 'Which phone type?'), true);
  });

  const draftEntry = (question: string, answer: string) =>
    `openclaw - ${question} (Example — Machine Learning Engineer) ${answer}`;
  const draftAnswer = (questionId: string, question: string, answer: string) => ({
    questionId, answer, confidence: 0.95, assumptions: [],
    docAppend: { status: 'saved' as const, entry: draftEntry(question, answer), attemptedAt: now },
  });
  async function seedDraft(leaseToken: string, overrides: Record<string, unknown> = {}) {
    // A test that cancelled the application archived its posting; each draft starts from a saved one.
    const listings = jobStore.readJobListings();
    const seeded = listings.listings.find((candidate) => candidate.id === 'saved-new');
    if (seeded && seeded.status !== 'saved') {
      seeded.status = 'saved';
      jobStore.writeJobListings(listings);
    }
    await store.mutateJobApplicationsStore((data) => {
      data.reviewItems = data.reviewItems.filter((item) => item.listingId !== 'saved-new');
      data.answerBank = [];
      data.applications['saved-new'] = {
        listingId: 'saved-new', status: 'in-progress', resumeVariant: 'mle', attemptCount: 2,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        awaitingInputSince: now, autoCompleteEligibleAt: now,
        questions: [
          { id: 'phone-type', prompt: 'Which phone type?', kind: 'single-select', required: true,
            options: [{ value: 'cell', label: 'Home Cellular' }, { value: 'work', label: 'Work' }],
            resolution: 'pending', discoveredAt: now },
          { id: 'why', prompt: 'Why this team?', kind: 'text', required: false, resolution: 'pending', discoveredAt: now },
        ],
        lease: { token: leaseToken, claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' },
        createdAt: now, updatedAt: now,
        ...overrides,
      } as import('../src/lib/types').JobApplicationRecord;
    });
    return postUpdate({
      action: 'record-auto-answers', listingId: 'saved-new', leaseToken,
      answers: [draftAnswer('phone-type', 'Which phone type?', 'cell'), draftAnswer('why', 'Why this team?', 'I like it.')],
    });
  }

  test('leaving an optional draft blank persists through rediscovery and releases the final review', async () => {
    await seedDraft('blank-lease');
    let data = store.readJobApplicationsStore();
    const optionalReview = data.reviewItems.find((item) => item.listingId === 'saved-new' && item.questionId === 'why')!;
    const requiredReview = data.reviewItems.find((item) => item.listingId === 'saved-new' && item.questionId === 'phone-type')!;
    await store.mutateJobApplicationsStore((mutable) => {
      const question = mutable.applications['saved-new'].questions.find((q) => q.id === 'why')!;
      question.eligibilityReviewedAnswer = 'I like it.';
      question.suggestion = { answer: 'Old suggestion', confidence: 1, sourceAnswerId: 'old' };
    });
    const response = await postReview({ reviewId: optionalReview.id, action: 'leave-blank' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.reviews[0].status, 'left-blank');
    assert.deepEqual(body.answerBank, []);
    data = store.readJobApplicationsStore();
    const application = data.applications['saved-new'];
    const question = application.questions.find((q) => q.id === 'why')!;
    assert.equal(question.resolution, 'skipped');
    assert.equal(question.answer, undefined);
    assert.equal(question.suggestion, undefined);
    assert.equal(question.eligibilityReviewedAnswer, undefined);
    assert.ok(question.answeredAt);
    assert.equal(application.status, 'awaiting-user-input');
    assert.equal(data.reviewItems.find((item) => item.id === optionalReview.id)!.status, 'left-blank');
    const merged = store.mergeApplicationQuestions(application.questions, [{ ...question, resolution: 'pending', answer: 'Autofilled again' }]);
    assert.equal(merged.find((q) => q.id === 'why')!.resolution, 'skipped');
    assert.equal(merged.find((q) => q.id === 'why')!.answer, undefined);
    assert.equal((await postReview({ reviewId: requiredReview.id, action: 'confirm' })).status, 200);
    data = store.readJobApplicationsStore();
    assert.equal(data.applications['saved-new'].status, 'in-progress');
    assert.ok(data.applications['saved-new'].resumeRequestedAt);
    assert.equal(data.applications['saved-new'].questions.find((q) => q.id === 'why')!.resolution, 'skipped');
    assert.equal(data.answerBank.length, 1);
    // A blank can also be the final review that releases a hold.
    await seedDraft('final-blank-lease');
    data = store.readJobApplicationsStore();
    const reviews = data.reviewItems.filter((item) => item.listingId === 'saved-new');
    await postReview({ reviewId: reviews.find((item) => item.questionId === 'phone-type')!.id, action: 'confirm' });
    const finalBlank = await postReview({ reviewId: reviews.find((item) => item.questionId === 'why')!.id, action: 'leave-blank' });
    assert.equal(finalBlank.status, 200);
    assert.equal((await finalBlank.json()).application.status, 'in-progress');
  });

  test('leave blank rejects required fields and finished or actively submitting applications atomically', async () => {
    await seedDraft('required-blank-lease');
    let data = store.readJobApplicationsStore();
    const required = data.reviewItems.find((item) => item.listingId === 'saved-new' && item.questionId === 'phone-type')!;
    const before = JSON.stringify(data);
    assert.equal((await postReview({ reviewId: required.id, action: 'leave-blank' })).status, 400);
    assert.equal(JSON.stringify(store.readJobApplicationsStore()), before);
    for (const overrides of [
      { status: 'submitted', submittedAt: now },
      { status: 'closed' },
      { submissionAttemptedAt: new Date().toISOString(),
        lease: { token: 'live', claimedAt: '2020-01-01T00:00:00.000Z', expiresAt: '2100-01-01T00:00:00.000Z' } },
    ]) {
      await seedDraft('blocked-blank-lease');
      await store.mutateJobApplicationsStore((mutable) => Object.assign(mutable.applications['saved-new'], overrides));
      data = store.readJobApplicationsStore();
      const review = data.reviewItems.find((item) => item.listingId === 'saved-new' && item.questionId === 'why')!;
      const snapshot = JSON.stringify(data);
      assert.equal((await postReview({ reviewId: review.id, action: 'leave-blank' })).status, 409);
      assert.equal(JSON.stringify(store.readJobApplicationsStore()), snapshot);
    }
  });

  test('eligibility review cannot expire and confirmation survives rediscovery', async () => {
    await seedDraft('eligibility-lease');
    const prompt = "This role is only open to candidates who have already completed their bachelor's degree and are no longer enrolled. Does this apply to you?";
    await store.mutateJobApplicationsStore((data) => {
      data.reviewItems = data.reviewItems.filter((item) => item.listingId !== 'saved-new');
      const application = data.applications['saved-new'];
      application.status = 'in-progress';
      application.questions = [{ id: 'eligibility', prompt, kind: 'single-select', required: true,
        options: [{ value: 'Yes', label: 'Yes' }, { value: 'No', label: 'No' }],
        resolution: 'pending', discoveredAt: now }];
      application.autoSubmitEligibleAt = '2026-01-01T00:00:00.000Z';
      application.lease = { token: 'eligibility-lease', claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' };
    });
    const drafted = await postUpdate({ action: 'record-auto-answers', listingId: 'saved-new',
      leaseToken: 'eligibility-lease', answers: [draftAnswer('eligibility', prompt, 'No')] });
    assert.equal(drafted.status, 200);
    assert.ok((await drafted.json()).reviewHold, 'eligibility holds persist past the deadline');
    let data = store.readJobApplicationsStore();
    let application = data.applications['saved-new'];
    assert.equal(store.isApplicationClaimable(application, new Date('2099-01-01')), false);
    assert.equal(store.isSubmissionBlockedByReview(data, application, new Date('2099-01-01')), true);
    await store.mutateJobApplicationsStore((mutable) => {
      mutable.applications['saved-new'].lease = { token: 'rogue', claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' };
    });
    const blocked = await postUpdate({ action: 'submission-attempted', listingId: 'saved-new', leaseToken: 'rogue' });
    assert.equal(blocked.status, 409);
    assert.match((await blocked.json()).error, /eligibility answers require explicit human review/);
    const review = data.reviewItems.find((item) => item.questionId === 'eligibility')!;
    const confirmed = await postReview({ reviewId: review.id, action: 'confirm' });
    assert.equal(confirmed.status, 200);
    data = store.readJobApplicationsStore();
    application = data.applications['saved-new'];
    assert.equal(application.questions[0].eligibilityReviewedAnswer, 'No');
    assert.equal(store.isSubmissionBlockedByReview(data, application, new Date('2099-01-01')), false);
    assert.equal(store.isApplicationClaimable(application, new Date()), true);
    const rediscovered = store.mergeApplicationQuestions(application.questions, [{ ...application.questions[0],
      eligibilityReviewedAnswer: undefined, resolution: 'pending' }]);
    assert.equal(rediscovered[0].eligibilityReviewedAnswer, 'No');
    rediscovered[0].answer = 'Yes';
    assert.equal(store.isApplicationClaimable({ ...application, questions: rediscovered }, new Date()), false);
  });

  test('refreshes stale graduation context without changing submitted evidence', async () => {
    const route = await import('../src/app/api/jobs/applications/candidate-context/route');
    await seedDraft('context-lease');
    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-new'];
      delete application.lease;
      application.questions = [{ id: 'grad', prompt: 'Graduation Date', kind: 'text', required: true,
        resolution: 'answered', answer: '05/01/27', discoveredAt: now }];
      data.applications['applied'] = { ...application, listingId: 'applied', status: 'submitted',
        questions: [{ ...application.questions[0] }] };
      data.answerBank = [{ id: 'old-grad', prompt: 'Graduation Date', normalizedPrompt: 'graduation date',
        kind: 'text', answer: '05/01/27', confirmedAt: now, sourceListingId: 'saved-new', scope: 'general' }];
    });
    const response = await route.POST(new NextRequest('http://localhost/api/jobs/applications/candidate-context', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'refresh' }),
    }));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.candidateContext.expectedGraduation, '2027-01');
    assert.equal(body.removedStaleBankAnswers, 1);
    assert.equal(body.invalidated.length, 1);
    const data = store.readJobApplicationsStore();
    assert.equal(data.applications['saved-new'].questions[0].resolution, 'pending');
    assert.equal(data.applications['saved-new'].questions[0].answer, undefined);
    assert.equal(data.applications['applied'].questions[0].answer, '05/01/27');
  });

  test('holds a fully drafted application for review and blocks submission until the deadline', async () => {
    const before = Date.now();
    const response = await seedDraft('hold-lease');
    assert.equal(response.status, 200);
    const body = await response.json();
    const data = store.readJobApplicationsStore();
    const application = data.applications['saved-new'];
    // Confident answers without assumptions are queued for review too.
    assert.equal(data.reviewItems.filter((item) => item.listingId === 'saved-new' && item.status === 'pending').length, 2);
    assert.equal(application.status, 'awaiting-user-input');
    assert.equal(application.lease, undefined);
    assert.ok(application.reviewHoldSince);
    assert.equal(body.reviewHold.until, application.autoSubmitEligibleAt);
    const until = Date.parse(application.autoSubmitEligibleAt!);
    assert.ok(until >= before + store.JOB_APPLICATION_REVIEW_WINDOW_MS);
    assert.ok(until <= Date.now() + store.JOB_APPLICATION_REVIEW_WINDOW_MS);
    assert.equal(store.isApplicationClaimable(application, new Date(until - 1)), false);
    assert.equal(store.isApplicationClaimable(application, new Date(until)), true);
    assert.equal(store.isSubmissionBlockedByReview(data, application, new Date(until - 1)), true);
    assert.equal(store.isSubmissionBlockedByReview(data, application, new Date(until)), false);

    // An agent that kept going anyway cannot reach the Submit click.
    await store.mutateJobApplicationsStore((mutable) => {
      mutable.applications['saved-new'].lease = { token: 'rogue', claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' };
    });
    const blocked = await postUpdate({ action: 'submission-attempted', listingId: 'saved-new', leaseToken: 'rogue' });
    assert.equal(blocked.status, 409);
    assert.match((await blocked.json()).error, /awaiting review/);
    assert.equal(store.readJobApplicationsStore().applications['saved-new'].submissionAttemptedAt, undefined);
  });

  test('never extends a review deadline that was already stamped', async () => {
    const passed = '2026-01-01T00:00:00.000Z';
    const response = await seedDraft('redraft-lease', { autoSubmitEligibleAt: passed });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).reviewHold, undefined);
    const application = store.readJobApplicationsStore().applications['saved-new'];
    assert.equal(application.autoSubmitEligibleAt, passed);
    assert.equal(application.reviewHoldSince, undefined);
    assert.equal(application.status, 'in-progress');
    assert.equal(application.lease?.token, 'redraft-lease');
  });

  test('corrections rewrite the drafted answer and the last review releases the hold', async () => {
    await seedDraft('correct-lease');
    let data = store.readJobApplicationsStore();
    const [phone, why] = ['phone-type', 'why'].map((id) => data.reviewItems.find(
      (item) => item.listingId === 'saved-new' && item.questionId === id)!);

    const invalid = await postReview({ reviewId: phone.id, action: 'correct', answer: 'Fax' });
    assert.equal(invalid.status, 400);
    data = store.readJobApplicationsStore();
    assert.equal(data.reviewItems.find((item) => item.id === phone.id)?.status, 'pending');
    assert.equal(data.applications['saved-new'].questions[0].answer, 'cell');

    const corrected = await postReview({ reviewId: phone.id, action: 'correct', answer: 'work' });
    assert.equal(corrected.status, 200);
    const correctedBody = await corrected.json();
    assert.equal(correctedBody.reviews[0].status, 'corrected');
    assert.equal(correctedBody.released, undefined);
    assert.equal(correctedBody.application.status, 'awaiting-user-input');
    data = store.readJobApplicationsStore();
    assert.equal(data.applications['saved-new'].questions[0].answer, 'work');
    assert.equal(data.applications['saved-new'].questions[0].resolution, 'answered');
    assert.ok(data.applications['saved-new'].reviewHoldSince);

    const confirmed = await postReview({ reviewId: why.id, action: 'confirm' });
    assert.equal(confirmed.status, 200);
    assert.equal((await confirmed.json()).application.status, 'in-progress');
    const application = store.readJobApplicationsStore().applications['saved-new'];
    assert.equal(application.status, 'in-progress');
    assert.equal(application.reviewHoldSince, undefined);
    assert.ok(application.resumeRequestedAt);
    assert.equal(application.questions[1].resolution, 'auto-resolved');
    assert.equal(store.isApplicationClaimable(application, new Date()), true);
    assert.equal(store.isSubmissionBlockedByReview(store.readJobApplicationsStore(), application, new Date()), false);
  });

  test('confirm-all resolves one application in a single transaction and releases it', async () => {
    await seedDraft('confirm-all-lease');
    const response = await postReview({ listingId: 'saved-new', action: 'confirm-all' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.reviews.length, 2);
    assert.equal(body.application.status, 'in-progress');
    const data = store.readJobApplicationsStore();
    assert.equal(data.reviewItems.some((item) => item.listingId === 'saved-new' && item.status === 'pending'), false);
    assert.ok(data.applications['saved-new'].resumeRequestedAt);
    assert.equal((await postReview({ listingId: 'saved-new', action: 'confirm-all' })).status, 409);
  });

  test('a redo sends the draft back with instructions and its redraft needs explicit review', async () => {
    await seedDraft('redo-lease');
    let data = store.readJobApplicationsStore();
    const [phone, why] = ['phone-type', 'why'].map((id) => data.reviewItems.find(
      (item) => item.listingId === 'saved-new' && item.questionId === id)!);

    assert.equal((await postReview({ reviewId: why.id, action: 'redo', instructions: '   ' })).status, 400);
    const response = await postReview({ reviewId: why.id, action: 'redo', instructions: 'Mention the infra team.' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.reviews[0].status, 'redo-requested');
    assert.equal(body.reviews[0].redoInstructions, 'Mention the infra team.');
    assert.equal((await postReview({ reviewId: why.id, action: 'redo', instructions: 'Again' })).status, 409);
    data = store.readJobApplicationsStore();
    let application = data.applications['saved-new'];
    let question = application.questions.find((candidate) => candidate.id === 'why')!;
    assert.equal(question.resolution, 'pending');
    assert.equal(question.answer, undefined);
    assert.equal(question.generatedAnswer, undefined);
    assert.deepEqual(question.redoRequest?.previousAnswer, 'I like it.');
    assert.equal(question.redoRequest?.instructions, 'Mention the infra team.');
    assert.equal(application.status, 'awaiting-user-input');
    assert.equal(application.reviewHoldSince, undefined);
    assert.ok(application.resumeRequestedAt);
    assert.equal(store.isApplicationClaimable(application, new Date()), true);
    assert.deepEqual(data.answerBank, []);

    // Reviewing the rest does not release a submission while the redo is outstanding.
    const confirmed = await postReview({ reviewId: phone.id, action: 'confirm' });
    assert.equal((await confirmed.json()).application.questions.find((q: { id: string }) => q.id === 'why').resolution, 'pending');

    // Rediscovery cannot resolve the redo outside record-auto-answers.
    await store.mutateJobApplicationsStore((mutable) => {
      mutable.applications['saved-new'].lease = { token: 'redo-run', claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' };
    });
    const rediscovered = await postUpdate({
      action: 'record-questions', listingId: 'saved-new', leaseToken: 'redo-run', retainLease: true,
      questions: [{ id: 'why', prompt: 'Why this team?', kind: 'text', required: false, answer: 'Bank answer', resolution: 'answered' }],
    });
    assert.equal(rediscovered.status, 200);
    question = store.readJobApplicationsStore().applications['saved-new'].questions.find((candidate) => candidate.id === 'why')!;
    assert.equal(question.resolution, 'pending');
    assert.equal(question.answer, undefined);
    assert.ok(question.redoRequest);

    // The redraft is a new review even after the deadline has passed.
    await store.mutateJobApplicationsStore((mutable) => {
      mutable.applications['saved-new'].autoSubmitEligibleAt = '2026-01-01T00:00:00.000Z';
    });
    const redrafted = await postUpdate({
      action: 'record-auto-answers', listingId: 'saved-new', leaseToken: 'redo-run',
      answers: [draftAnswer('why', 'Why this team?', 'The infra team builds what I use.')],
    });
    assert.equal(redrafted.status, 200);
    assert.ok((await redrafted.json()).reviewHold);
    data = store.readJobApplicationsStore();
    application = data.applications['saved-new'];
    const items = data.reviewItems.filter((item) => item.listingId === 'saved-new' && item.questionId === 'why');
    assert.deepEqual(items.map((item) => item.status), ['redo-requested', 'pending']);
    assert.deepEqual(items[1].redoneFrom, { instructions: 'Mention the infra team.', previousAnswer: 'I like it.' });
    assert.equal(application.status, 'awaiting-user-input');
    assert.equal(application.lease, undefined);
    assert.equal(store.isApplicationClaimable(application, new Date()), false);
    assert.equal(store.isSubmissionBlockedByReview(data, application, new Date()), true);

    const released = await postReview({ reviewId: items[1].id, action: 'confirm' });
    assert.equal(released.status, 200);
    data = store.readJobApplicationsStore();
    application = data.applications['saved-new'];
    question = application.questions.find((candidate) => candidate.id === 'why')!;
    assert.equal(question.redoRequest, undefined);
    assert.equal(question.answer, 'The infra team builds what I use.');
    assert.equal(application.status, 'in-progress');
    assert.equal(store.isApplicationClaimable(application, new Date()), true);
    assert.equal(store.isSubmissionBlockedByReview(data, application, new Date()), false);
  });

  test('a redo retires a submit attempt the employer stopped, but never one that may have landed', async () => {
    const captcha = (discoveredAt: string) => ({
      id: 'captcha', prompt: 'Please complete the hCaptcha puzzle.', kind: 'action', required: true,
      resolution: 'pending', discoveredAt,
    });
    const confirm = { id: 'confirm', prompt: 'Confirm whether this application was submitted', kind: 'action',
      required: true, resolution: 'pending', discoveredAt: '2026-07-21T00:00:00.000Z' };
    const attemptedAt = '2026-07-20T13:00:00.000Z';
    for (const [label, extra, lease] of [
      ['confirmation pending', [captcha('2026-07-20T13:05:00.000Z'), confirm], undefined],
      ['blocker predates the attempt', [captcha('2026-07-20T12:30:00.000Z')], undefined],
      ['run still leased', [captcha('2026-07-20T13:05:00.000Z')], { token: 't', claimedAt: now, expiresAt: '2000-01-01T00:00:00.000Z' }],
    ] as const) {
      await seedDraft('stalled-refused-lease');
      await store.mutateJobApplicationsStore((data) => {
        const application = data.applications['saved-new'];
        application.submissionAttemptedAt = attemptedAt;
        application.questions.push(...(extra as unknown as import('../src/lib/types').JobApplicationQuestion[]));
        if (lease) application.lease = lease;
      });
      const item = store.readJobApplicationsStore().reviewItems.find(
        (candidate) => candidate.listingId === 'saved-new' && candidate.questionId === 'why')!;
      const response = await postReview({ reviewId: item.id, action: 'redo', instructions: 'Shorter' });
      assert.equal(response.status, 409, label);
      assert.equal(store.readJobApplicationsStore().applications['saved-new'].submissionAttemptedAt, attemptedAt, label);
    }

    await seedDraft('stalled-lease');
    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-new'];
      application.submissionAttemptedAt = attemptedAt;
      application.questions.push(captcha('2026-07-20T13:05:00.000Z') as import('../src/lib/types').JobApplicationQuestion);
    });
    let data = store.readJobApplicationsStore();
    assert.equal(store.isApplicationClaimable(data.applications['saved-new'], new Date()), false);
    const item = data.reviewItems.find((candidate) => candidate.listingId === 'saved-new' && candidate.questionId === 'why')!;
    const response = await postReview({ reviewId: item.id, action: 'redo', instructions: 'Shorter' });
    assert.equal(response.status, 200);
    data = store.readJobApplicationsStore();
    const application = data.applications['saved-new'];
    assert.equal(application.submissionAttemptedAt, undefined);
    assert.equal(application.questions.some((question) => question.id === 'captcha'), false);
    assert.equal(application.questions.find((question) => question.id === 'why')?.resolution, 'pending');
    assert.equal(store.isApplicationClaimable(application, new Date()), true);
  });

  test('a redo is refused once submission has started or the application is finished', async () => {
    for (const overrides of [
      { submissionAttemptedAt: now },
      { status: 'submitted', submittedAt: now },
    ]) {
      await seedDraft('redo-refused-lease');
      await store.mutateJobApplicationsStore((data) => {
        Object.assign(data.applications['saved-new'], overrides);
      });
      const item = store.readJobApplicationsStore().reviewItems.find(
        (candidate) => candidate.listingId === 'saved-new' && candidate.questionId === 'why')!;
      const response = await postReview({ reviewId: item.id, action: 'redo', instructions: 'Shorter' });
      assert.equal(response.status, 409);
      const data = store.readJobApplicationsStore();
      assert.equal(data.reviewItems.find((candidate) => candidate.id === item.id)?.status, 'pending');
      assert.equal(data.applications['saved-new'].questions.find((q) => q.id === 'why')?.redoRequest, undefined);
    }
  });

  test('cancelling a review records the reason, dismisses drafts, and invalidates worker updates', async () => {
    await seedDraft('cancel-lease');
    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-new'];
      application.lease = { token: 'cancel-lease', claimedAt: now, expiresAt: '2099-01-01T00:00:00.000Z' };
      application.submissionAttemptedAt = '2026-07-19T12:00:00.000Z';
      application.nextRetryAt = now;
      application.resumeRequestedAt = now;
      store.startApplicationScreenshotCapture(application);
    });
    const bankBefore = store.readJobApplicationsStore().answerBank;
    assert.equal((await postReview({ listingId: 'saved-new', action: 'cancel-application', reason: '  ' })).status, 400);
    // A reason is at most 2000 characters; a longer one is refused and nothing is cancelled.
    assert.equal((await postReview({ listingId: 'saved-new', action: 'cancel-application', reason: 'x'.repeat(2001) })).status, 400);
    assert.equal(store.readJobApplicationsStore().applications['saved-new'].status, 'awaiting-user-input');
    const response = await postReview({ listingId: 'saved-new', action: 'cancel-application', reason: '  Outside the US — Canada only  ' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.reviews.length, 2);
    assert.ok(body.reviews.every((item: { status: string }) => item.status === 'dismissed'));
    const saved = store.readJobApplicationsStore();
    const application = saved.applications['saved-new'];
    assert.equal(application.status, 'closed');
    assert.equal(application.closedReason, 'Outside the US — Canada only');
    assert.ok(application.cancelledAt);
    assert.equal(application.statusHistory.at(-1)?.status, 'closed');
    assert.equal(application.lease, undefined);
    assert.equal(application.nextRetryAt, undefined);
    assert.equal(application.resumeRequestedAt, undefined);
    assert.equal(application.reviewHoldSince, undefined);
    assert.equal(application.autoSubmitEligibleAt, undefined);
    assert.ok(application.incompleteScreenshotCapture?.failedAt);
    assert.equal(store.isApplicationClaimable(application, new Date('2099-01-01')), false);
    // The posting is archived with it, and is not handed to the worker again.
    const listing = jobStore.readJobListings().listings.find((candidate) => candidate.id === 'saved-new');
    assert.equal(listing?.status, 'archived');
    assert.equal(listing?.statusHistory.at(-1)?.status, 'archived');
    assert.notEqual((await store.claimNextJobApplication())?.listing.id, 'saved-new');
    assert.deepEqual(saved.answerBank, bankBefore);
    assert.ok(saved.reviewItems.filter((item) => item.listingId === 'saved-new').every((item) => item.status === 'dismissed'));
    assert.equal((await postUpdate({ listingId: 'saved-new', leaseToken: 'cancel-lease', action: 'submission-attempted' })).status, 409);
    assert.equal((await postReview({ listingId: 'saved-new', action: 'confirm-all' })).status, 409);
    assert.equal((await postReview({ listingId: 'saved-new', action: 'cancel-application', reason: 'PhD only' })).status, 409);
  });

  test('a stalled historical submission attempt without a lease can be cancelled', async () => {
    await seedDraft('historical-attempt');
    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-new'];
      application.submissionAttemptedAt = '2026-09-19T01:40:50.549Z';
      delete application.lease;
    });
    const response = await postReview({ listingId: 'saved-new', action: 'cancel-application', reason: 'Outside the US' });
    assert.equal(response.status, 200);
    assert.equal(store.readJobApplicationsStore().applications['saved-new'].closedReason, 'Outside the US');
  });

  test('cancellation rejects submitted applications and applications whose submission started', async () => {
    await seedDraft('cannot-cancel');
    await store.mutateJobApplicationsStore((data) => {
      const application = data.applications['saved-new'];
      application.submissionAttemptedAt = now;
      application.lease = { token: 'cannot-cancel', claimedAt: now, expiresAt: '2099-01-01T00:00:00.000Z' };
    });
    assert.equal((await postReview({ listingId: 'saved-new', action: 'cancel-application', reason: 'PhD only' })).status, 409);
    await store.mutateJobApplicationsStore((data) => { data.applications['saved-new'].status = 'submitted'; });
    assert.equal((await postReview({ listingId: 'saved-new', action: 'cancel-application', reason: 'PhD only' })).status, 409);
    assert.equal(store.readJobApplicationsStore().applications['saved-new'].cancelledAt, undefined);
  });

  test('claiming after the review deadline clears the hold but keeps the deadline', async () => {
    await seedDraft('deadline-lease');
    const passed = '2026-01-01T00:00:00.000Z';
    await store.mutateJobApplicationsStore((data) => {
      for (const [id, application] of Object.entries(data.applications)) {
        store.releaseApplicationLease(application);
        if (id !== 'saved-new' && application.status !== 'submitted' && application.status !== 'closed') {
          store.setApplicationStatus(application, 'awaiting-user-input', now);
          application.autoCompleteEligibleAt = '2100-01-01T00:00:00.000Z';
        }
      }
      data.applications['saved-new'].autoSubmitEligibleAt = passed;
    });
    const claim = await store.claimNextJobApplication();
    assert.equal(claim?.listing.id, 'saved-new');
    assert.equal(claim?.application.reviewHoldSince, undefined);
    assert.equal(claim?.application.autoSubmitEligibleAt, passed);
    assert.equal(claim?.application.questions.every((question) => question.resolution !== 'pending'), true);
  });

  test('stores one replaceable form screenshot per drafted question without gating the review hold', async () => {
    const leaseToken = 'question-shot-lease';
    await store.mutateJobApplicationsStore((data) => {
      data.reviewItems = data.reviewItems.filter((item) => item.listingId !== 'saved-new');
      data.applications['saved-new'] = {
        listingId: 'saved-new', status: 'in-progress', resumeVariant: 'mle', attemptCount: 4,
        statusHistory: [{ status: 'in-progress', changedAt: now }],
        awaitingInputSince: now, autoCompleteEligibleAt: now,
        questions: [
          { id: 'why', prompt: 'Why this team?', kind: 'text', required: true, resolution: 'pending', discoveredAt: now },
          { id: 'transcript', prompt: 'Upload transcript', kind: 'file', required: false, resolution: 'skipped', discoveredAt: now },
        ],
        lease: { token: leaseToken, claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' },
        createdAt: now, updatedAt: now,
      };
    });
    const base = { listingId: 'saved-new', leaseToken, questionId: 'why' };

    assert.equal((await postQuestionScreenshot({ ...base, leaseToken: 'wrong', bytes: pngFixture(800, 240) })).status, 409);
    assert.equal((await postQuestionScreenshot({ ...base, questionId: 'missing', bytes: pngFixture(800, 240) })).status, 409);
    assert.equal((await postQuestionScreenshot({ ...base, questionId: 'transcript', bytes: pngFixture(800, 240) })).status, 409);
    assert.equal((await postQuestionScreenshot({ ...base, bytes: Buffer.from('not a png') })).status, 400);
    assert.equal((await postQuestionScreenshot({ ...base, bytes: pngFixture(800, 240), type: 'image/jpeg' })).status, 413);
    assert.equal((await postQuestionScreenshot({ ...base, bytes: pngFixture(800, 2400) })).status, 413);
    assert.equal((await postQuestionScreenshot({ ...base, bytes: pngFixture(60, 40) })).status, 413);
    assert.equal((await postQuestionScreenshot({ ...base, bytes: pngFixture(2600, 400) })).status, 413);
    assert.equal(store.readJobApplicationsStore().applications['saved-new'].questions[0].answerScreenshot, undefined);

    const firstBytes = pngFixture(800, 240, 1);
    const first = await postQuestionScreenshot({ ...base, bytes: firstBytes });
    assert.equal(first.status, 201);
    const firstShot = (await first.json()).screenshot;
    assert.deepEqual(
      { width: firstShot.width, height: firstShot.height, attemptCount: firstShot.attemptCount, byteSize: firstShot.byteSize },
      { width: 800, height: 240, attemptCount: 4, byteSize: firstBytes.length },
    );
    const served = await readQuestionScreenshot('saved-new', firstShot.id);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('cache-control'), 'private, max-age=31536000, immutable');
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), firstBytes);
    // A screenshot is only served through the application that owns it.
    assert.equal((await readQuestionScreenshot('saved-old', firstShot.id)).status, 404);
    assert.throws(() => store.getQuestionScreenshotFilePath('../unsafe'), /Invalid screenshot identifier/);

    const second = await postQuestionScreenshot({ ...base, bytes: pngFixture(640, 300, 2) });
    const secondShot = (await second.json()).screenshot;
    assert.notEqual(secondShot.id, firstShot.id);
    assert.equal((await readQuestionScreenshot('saved-new', firstShot.id)).status, 404);
    assert.throws(() => readFileSync(store.getQuestionScreenshotFilePath(firstShot.id)));
    assert.equal((await readQuestionScreenshot('saved-new', secondShot.id)).status, 200);

    // Rediscovering the question keeps its screenshot, and drafting still holds for review.
    const rediscovered = await postUpdate({
      action: 'record-questions', listingId: 'saved-new', leaseToken, retainLease: true,
      questions: [{ id: 'why', prompt: 'Why this team?', kind: 'text', required: true }],
    });
    assert.equal(rediscovered.status, 200);
    const drafted = await postUpdate({
      action: 'record-auto-answers', listingId: 'saved-new', leaseToken,
      answers: [draftAnswer('why', 'Why this team?', 'I like it.')],
    });
    assert.equal(drafted.status, 200);
    assert.ok((await drafted.json()).reviewHold);
    const question = store.readJobApplicationsStore().applications['saved-new'].questions[0];
    assert.equal(question.resolution, 'auto-resolved');
    assert.equal(question.answerScreenshot?.id, secondShot.id);
    const view = store.buildJobApplicationsView();
    assert.equal(view.applications['saved-new'].questions[0].answerScreenshot?.width, 640);
  });

  test('upgrades schema 2 autopilot stamps to the current draft delay exactly once', () => {
    const file = path.join(jobsDir, 'applications.json');
    const original = readFileSync(file, 'utf8');
    try {
      const raw = JSON.parse(original);
      raw.applications['saved-new'] = {
        ...raw.applications['saved-new'], status: 'awaiting-user-input',
        awaitingInputSince: now, autoCompleteEligibleAt: '2026-07-23T12:00:00.000Z',
      };
      writeFileSync(file, JSON.stringify({ ...raw, schemaVersion: 2 }), 'utf8');
      assert.equal(store.readJobApplicationsStore().schemaVersion, 3);
      assert.equal(store.readJobApplicationsStore().applications['saved-new'].autoCompleteEligibleAt, now);
      writeFileSync(file, JSON.stringify({ ...raw, schemaVersion: 3 }), 'utf8');
      assert.equal(store.readJobApplicationsStore().applications['saved-new'].autoCompleteEligibleAt, '2026-07-23T12:00:00.000Z');
    } finally {
      writeFileSync(file, original, 'utf8');
    }
  });

  test('extends the draft date while waiting and the auto-submit deadline while under review', async () => {
    const hour = 3600_000;
    await store.mutateJobApplicationsStore((data) => {
      for (const application of Object.values(data.applications)) store.releaseApplicationLease(application);
      data.applications['saved-old'] = {
        listingId: 'saved-old', status: 'awaiting-user-input', resumeVariant: 'swe', attemptCount: 1,
        statusHistory: [{ status: 'awaiting-user-input', changedAt: now }],
        awaitingInputSince: now, autoCompleteEligibleAt: '2026-01-01T00:00:00.000Z',
        questions: [{ id: 'open', prompt: 'Why us?', kind: 'text', required: true, resolution: 'pending', discoveredAt: now }],
        createdAt: now, updatedAt: now,
      };
    });
    // A date that already passed restarts from now, so the extra day is a real day.
    const before = Date.now();
    const drafted = await (await postAutopilot({ action: 'extend', listingId: 'saved-old' })).json();
    assert.equal(drafted.field, 'autoCompleteEligibleAt');
    assert.ok(Date.parse(drafted.extendedTo) >= before + 24 * hour);
    let application = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(store.isApplicationClaimable(application, new Date()), false);
    // A second press stacks on the first.
    const again = await (await postAutopilot({ action: 'extend', listingId: 'saved-old', hours: 48 })).json();
    assert.equal(Date.parse(again.extendedTo), Date.parse(drafted.extendedTo) + 48 * hour);

    await seedDraft('extend-hold-lease');
    const held = store.readJobApplicationsStore().applications['saved-new'];
    const extended = await (await postAutopilot({ action: 'extend', listingId: 'saved-new' })).json();
    assert.equal(extended.field, 'autoSubmitEligibleAt');
    assert.equal(Date.parse(extended.extendedTo), Date.parse(held.autoSubmitEligibleAt!) + 24 * hour);
    application = store.readJobApplicationsStore().applications['saved-new'];
    assert.equal(application.autoCompleteEligibleAt, held.autoCompleteEligibleAt);
    assert.equal(store.isApplicationClaimable(application, new Date(Date.parse(held.autoSubmitEligibleAt!))), false);
    assert.equal(store.isApplicationClaimable(application, new Date(Date.parse(extended.extendedTo))), true);

    // Never under a run that already claimed it, and never for unknown or finished applications.
    await store.mutateJobApplicationsStore((data) => {
      data.applications['saved-new'].lease = { token: 'live', claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' };
    });
    assert.equal((await postAutopilot({ action: 'extend', listingId: 'saved-new' })).status, 409);
    assert.equal((await postAutopilot({ action: 'extend', listingId: 'missing' })).status, 404);
    assert.equal((await postAutopilot({ action: 'extend', listingId: 'saved-new', hours: 0 })).status, 400);
    await store.mutateJobApplicationsStore((data) => {
      store.releaseApplicationLease(data.applications['saved-new']);
    });
  });

  const email = (id: string, overrides: Record<string, unknown> = {}) => ({
    gmailMessageId: id, gmailThreadId: `thread-${id}`, receivedAt: '2026-07-21T09:00:00.000Z',
    from: 'Example Recruiting <no-reply@example.com>', subject: `Update ${id}`,
    summary: 'One-sentence summary.', relevant: true, stage: 'interview', listingId: 'applied',
    confidence: 0.95, reason: 'Company and role named in the subject.', ...overrides,
  });
  async function seedSubmitted() {
    await store.mutateJobApplicationsStore((data) => {
      data.emailUpdates = { enabled: true, pending: [], processed: {} };
      for (const application of Object.values(data.applications)) delete application.simplifySync;
      const submitted = (listingId: string) => ({
        listingId, status: 'submitted' as const, resumeVariant: 'swe' as const, attemptCount: 1,
        statusHistory: [{ status: 'submitted' as const, changedAt: now }], questions: [],
        submittedAt: now, createdAt: now, updatedAt: now,
      });
      data.applications.applied = {
        ...submitted('applied'),
        simplifySync: { status: 'synced', attemptCount: 1, updatedAt: now, cardId: 'card-applied' },
      };
      // A second posting at the same company, applied for by hand: no Simplify card yet.
      data.applications.starred = submitted('starred');
    });
  }

  test('gives the email agent a bounded window, handled ids, and only applied postings', async () => {
    await seedSubmitted();
    const before = Date.now();
    const context = await (await emailUpdatesRoute.GET(new NextRequest('http://localhost/api/jobs/applications/email-updates'))).json();
    assert.equal(context.enabled, true);
    assert.equal(context.autoApplyConfidence, 0.85);
    assert.deepEqual(context.listings.map((entry: { listingId: string }) => entry.listingId).sort(), ['applied', 'starred']);
    assert.equal(context.listings[0].linkHost.length > 0, true);
    // First pass backfills 45 days.
    assert.ok(Math.abs(Date.parse(context.since) - (before - 45 * 24 * 3600_000)) < 60_000);
    await postEmailUpdates({ action: 'record', emails: [email('seen', { relevant: false })] });
    const next = await (await emailUpdatesRoute.GET(new NextRequest('http://localhost/api/jobs/applications/email-updates'))).json();
    assert.deepEqual(next.knownMessageIds, ['seen']);
    // Later passes overlap the previous one by six hours.
    assert.ok(Math.abs(Date.parse(next.since) - (Date.now() - 6 * 3600_000)) < 60_000);
  });

  test('applies confident emails (even with alternatives) and queues the rest for confirmation', async () => {
    await seedSubmitted();
    const response = await postEmailUpdates({
      action: 'record',
      emails: [
        email('confident'),
        email('confident-alt', { alternatives: ['starred', 'saved-old'] }),
        email('low', { confidence: 0.6, stage: 'rejected' }),
        email('ambiguous', { confidence: 0.6, alternatives: ['starred', 'saved-old'] }),
        email('no-stage', { stage: undefined }),
        email('unknown-posting', { listingId: 'saved-old' }),
        email('newsletter', { relevant: false }),
      ],
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.summary, { applied: 2, queued: 4, ignored: 1, skipped: 0 });
    assert.equal(body.applications.length, 1);
    assert.equal(body.emailUpdates.processed, undefined);
    let data = store.readJobApplicationsStore();
    assert.equal(data.applications.applied.employerStage, 'interview');
    assert.equal(data.applications.applied.employerUpdates?.[0].gmailMessageId, 'confident');
    assert.equal(data.applications.applied.employerUpdates?.[1].gmailMessageId, 'confident-alt');
    assert.equal(data.applications.starred.employerStage, undefined);
    assert.ok(data.emailUpdates.lastPolledAt);
    const pending = Object.fromEntries(data.emailUpdates.pending.map((entry) => [entry.gmailMessageId, entry]));
    assert.deepEqual(Object.keys(pending).sort(), ['ambiguous', 'low', 'no-stage', 'unknown-posting']);
    // Suggestions only ever name postings that were actually applied for.
    assert.deepEqual(pending.ambiguous.suggestedListingIds, ['applied', 'starred']);
    assert.deepEqual(pending['unknown-posting'].suggestedListingIds, []);
    assert.equal(pending.low.suggestedStage, 'rejected');

    // The mailbox is never modified, so the ledger is what makes a second pass harmless.
    const repeat = await (await postEmailUpdates({
      action: 'record', emails: [email('confident'), email('low', { confidence: 0.99 })],
    })).json();
    assert.deepEqual(repeat.summary, { applied: 0, queued: 0, ignored: 0, skipped: 2 });
    data = store.readJobApplicationsStore();
    assert.equal(data.applications.applied.employerUpdates?.length, 2);
    assert.equal(data.emailUpdates.pending.length, 4);
    // The browser never receives the ledger.
    assert.equal('processed' in store.buildJobApplicationsView().emailUpdates, false);
    assert.equal(store.buildJobApplicationsView().emailUpdates.pending.length, 4);

    // An acknowledgement is harmless, so it needs less certainty than a real stage change.
    const lenient = await (await postEmailUpdates({ action: 'record', emails: [
      email('ack-80', { listingId: 'starred', stage: 'received', confidence: 0.8 }),
      email('ack-79', { listingId: 'starred', stage: 'received', confidence: 0.79 }),
      email('reject-80', { listingId: 'starred', stage: 'rejected', confidence: 0.8 }),
    ] })).json();
    assert.deepEqual(lenient.summary, { applied: 1, queued: 2, ignored: 0, skipped: 0 });
    assert.equal(store.readJobApplicationsStore().applications.starred.employerStage, 'received');

    const invalid = await postEmailUpdates({ action: 'record', emails: [email('long', { summary: 'x'.repeat(301) })] });
    assert.equal(invalid.status, 400);
  });

  test('follows the newest employer email and re-arms the Simplify card move', async () => {
    await seedSubmitted();
    await postEmailUpdates({ action: 'record', emails: [email('ack', { stage: 'received', receivedAt: '2026-07-21T08:00:00.000Z' })] });
    let application = store.readJobApplicationsStore().applications.applied;
    assert.equal(application.employerStage, 'received');
    // "Received" already matches the Applied column: nothing to move.
    assert.equal(application.simplifySync?.status, 'synced');

    await postEmailUpdates({ action: 'record', emails: [email('oa', { stage: 'assessment', receivedAt: '2026-07-22T08:00:00.000Z' })] });
    application = store.readJobApplicationsStore().applications.applied;
    assert.equal(application.employerStage, 'assessment');
    assert.deepEqual(
      { status: application.simplifySync?.status, target: application.simplifySync?.targetStatus, cardId: application.simplifySync?.cardId, attempts: application.simplifySync?.attemptCount },
      { status: 'pending', target: 'Screen', cardId: 'card-applied', attempts: 0 },
    );
    assert.equal(store.hasActionableJobApplications(), true);

    // A late acknowledgement and an older email never pull the stage backwards.
    await postEmailUpdates({ action: 'record', emails: [
      email('late-ack', { stage: 'received', receivedAt: '2026-07-23T08:00:00.000Z' }),
      email('older-interview', { stage: 'interview', receivedAt: '2026-07-21T20:00:00.000Z' }),
    ] });
    application = store.readJobApplicationsStore().applications.applied;
    assert.equal(application.employerStage, 'assessment');
    assert.equal(application.employerUpdates?.length, 4);

    await postEmailUpdates({ action: 'record', emails: [email('no', { stage: 'rejected', receivedAt: '2026-07-25T08:00:00.000Z' })] });
    application = store.readJobApplicationsStore().applications.applied;
    assert.equal(application.employerStage, 'rejected');
    assert.equal(application.simplifySync?.targetStatus, 'Rejected');
    // The posting itself keeps its four-value status; the stage lives on the application.
    assert.equal(jobStore.readJobListings().listings.find((entry) => entry.id === 'applied')?.status, 'applied');
  });

  test('an online assessment becomes a have-to-do task at the top of Current', async () => {
    await seedSubmitted();
    const tasksDir = path.join(testRoot, 'backend', 'tasks');
    const readTasks = () => JSON.parse(readFileSync(path.join(tasksDir, 'have-to-do.json'), 'utf-8')).tasks as Array<Record<string, string>>;
    const readCurrent = () => JSON.parse(readFileSync(path.join(tasksDir, 'current', 'have-to-do.json'), 'utf-8')).taskIds as string[];
    // Earlier tests in this suite moved postings into assessment too.
    rmSync(path.join(testRoot, 'backend'), { recursive: true, force: true });
    const deadline = '2026-07-24T20:00:00.000Z';
    const local = new Date(deadline);
    const dueDate = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;

    // Only a web link is kept, and only in its own field.
    assert.equal((await postEmailUpdates({ action: 'record', emails: [email('oa-ftp', {
      stage: 'assessment', assessmentUrl: 'ftp://example.com/oa',
    })] })).status, 400);

    process.env.JOB_EMAIL_GMAIL_ACCOUNT = 'me@example.edu';
    await postEmailUpdates({ action: 'record', emails: [email('oa-task', {
      stage: 'assessment', assessmentType: 'Coding assessment', provider: 'HackerRank', deadline,
      assessmentUrl: 'https://hackerrank.com/test/abc(1)',
    })] });
    let application = store.readJobApplicationsStore().applications.applied;
    const taskId = application.assessmentTask?.taskId;
    assert.ok(taskId);
    let task = readTasks().find((entry) => entry.id === taskId);
    assert.equal(task?.text, 'Complete Example OA (Applied Engineer)');
    assert.equal(task?.dueDate, dueDate);
    const notes = task?.notesMarkdown ?? '';
    assert.match(notes, /\*\*Start the assessment:\*\* \[open the OA\]\(<https:\/\/hackerrank\.com\/test\/abc\(1\)>\)/);
    assert.match(notes, /\*\*Platform:\*\* HackerRank/);
    assert.match(notes, /\*\*Type:\*\* Coding assessment/);
    assert.match(notes, /\[job posting\]\(<https:\/\/example\.com\/applied>\)/);
    assert.match(notes, /\/jobs\?application=applied/);
    assert.match(notes, /"Update oa-task" · from Example Recruiting/);
    assert.match(notes, /mail\/\?authuser=me%40example\.edu#all\/thread-oa-task/);
    assert.match(notes, /One-sentence summary\./);
    assert.equal(readCurrent()[0], taskId);
    delete process.env.JOB_EMAIL_GMAIL_ACCOUNT;

    // A reminder refreshes the open task (keeping what Adamya wrote below the marker) instead of duplicating it.
    const tasks = readTasks();
    tasks[0].notesMarkdown += '\n\nUse Python.';
    writeFileSync(path.join(tasksDir, 'have-to-do.json'), JSON.stringify({ _comment: '', tasks }));
    await postEmailUpdates({ action: 'record', emails: [email('oa-reminder', {
      stage: undefined, eventKind: 'assessment-reminder', receivedAt: '2026-07-23T09:00:00.000Z',
      assessmentUrl: 'http://url1234.hackerrank.com/ls/click?upn=new',
    })] });
    task = readTasks().find((entry) => entry.id === taskId);
    assert.match(task?.notesMarkdown ?? '', /open the OA\]\(<http:\/\/url1234\.hackerrank\.com\/ls\/click\?upn=new>\)/);
    assert.match(task?.notesMarkdown ?? '', /\*\*Reminder\*\* · "Update oa-reminder"/);
    assert.ok(task?.notesMarkdown?.endsWith('kept._\n\nUse Python.'));

    // Bouncing through another stage never duplicates an open OA task.

    await postEmailUpdates({ action: 'set-stage', listingId: 'applied', stage: 'interview' });
    await postEmailUpdates({ action: 'set-stage', listingId: 'applied', stage: 'assessment' });
    assert.equal(readTasks().filter((entry) => entry.text.includes('OA')).length, 1);

    // Once that task is gone (done or removed), a new OA gets a new task.
    writeFileSync(path.join(tasksDir, 'have-to-do.json'), JSON.stringify({ _comment: '', tasks: [] }));
    await postEmailUpdates({ action: 'set-stage', listingId: 'applied', stage: 'interview' });
    await postEmailUpdates({ action: 'set-stage', listingId: 'applied', stage: 'assessment' });
    application = store.readJobApplicationsStore().applications.applied;
    assert.notEqual(application.assessmentTask?.taskId, taskId);
    assert.deepEqual(readTasks().map((entry) => entry.id), [application.assessmentTask?.taskId]);
    assert.equal(readCurrent()[0], application.assessmentTask?.taskId);

    // The link found later by historical enrichment reaches the open task.
    await postEmailUpdates({ action: 'record', emails: [email('oa-late', {
      listingId: 'starred', stage: 'assessment', receivedAt: '2026-07-26T09:00:00.000Z',
    })] });
    const starredTask = () => readTasks().find((entry) =>
      entry.id === store.readJobApplicationsStore().applications.starred.assessmentTask?.taskId);
    assert.match(starredTask()?.notesMarkdown ?? '', /use the link in the invitation email/);
    assert.equal((await postEmailUpdates({ action: 'enrich', emails: [{
      gmailMessageId: 'oa-late', assessmentUrl: 'https://codesignal.com/invite/xyz', deadline,
    }] })).status, 200);
    assert.match(starredTask()?.notesMarkdown ?? '', /\[open the OA\]\(<https:\/\/codesignal\.com\/invite\/xyz>\)/);
    assert.equal(starredTask()?.dueDate, dueDate);
  });

  test('folds repeated OA mail and shares one task across roles without losing application stages', async () => {
    await seedSubmitted();
    const invitation = { stage: 'assessment', subject: 'Your Example assessment', gmailThreadId: 'shared-oa-thread', provider: 'Coderbyte' };
    const result = await (await postEmailUpdates({ action: 'record', emails: [
      email('oa-first', invitation),
      email('oa-copy', { ...invitation, receivedAt: '2026-07-21T09:01:00.000Z' }),
      email('oa-other-role', { ...invitation, listingId: 'starred', receivedAt: '2026-07-21T09:32:00.000Z' }),
    ] })).json();
    assert.equal(result.success, true);
    let data = store.readJobApplicationsStore();
    assert.equal(data.applications.applied.employerUpdates!.length, 1);
    assert.equal(data.applications.starred.employerStage, 'assessment');
    assert.equal(data.applications.applied.assessmentTask!.taskId, data.applications.starred.assessmentTask!.taskId);
    assert.deepEqual([...data.applications.applied.employerUpdates![0].emailMessageIds!].sort(), ['oa-first', 'oa-copy', 'oa-other-role'].sort());
    const taskId = data.applications.applied.assessmentTask!.taskId;
    const todayStore = await import('../src/app/api/tasks/today/today-store-utils');
    const general = todayStore.readGeneralTasks('have-to-do');
    const task = general.tasks.find(item => item.id === taskId)!;
    assert.match(task.notesMarkdown!, /Received 3 emails/);
    assert.match(task.notesMarkdown!, /Applications sharing this assessment/);
    task.notesMarkdown += '\n\nKeep my preparation notes.';
    todayStore.writeGeneralTasks(general, 'have-to-do');
    await postEmailUpdates({ action: 'fold-duplicates' });
    await postEmailUpdates({ action: 'fold-duplicates' });
    data = store.readJobApplicationsStore();
    assert.equal(data.applications.applied.assessmentTask!.taskId, taskId);
    assert.match(todayStore.readGeneralTasks('have-to-do').tasks.find(item => item.id === taskId)!.notesMarkdown!, /Keep my preparation notes/);
    const context = await (await emailUpdatesRoute.GET(new NextRequest('http://localhost/api/jobs/applications/email-updates'))).json();
    for (const id of ['oa-first', 'oa-copy', 'oa-other-role']) assert.ok(context.knownMessageIds.includes(id));
  });

  test('tracker sync hands the agent the target column and parks a permanent failure', async () => {
    await seedSubmitted();
    await postEmailUpdates({ action: 'record', emails: [email('invite')] });
    const claim = (await (await postTrackerSync({ action: 'claim' })).json()).sync;
    assert.equal(claim.listing.id, 'applied');
    assert.equal(claim.targetStatus, 'Interviewing');
    assert.equal(claim.cardId, 'card-applied');
    assert.equal((await (await postTrackerSync({ action: 'claim' })).json()).sync, null);
    assert.equal((await postTrackerSync({ action: 'complete', listingId: 'applied', leaseToken: 'wrong', cardId: 'x' })).status, 409);

    const failed = await postTrackerSync({
      action: 'fail', listingId: 'applied', leaseToken: claim.leaseToken,
      error: 'Tracker has no Interviewing column', retryable: false,
    });
    assert.equal(failed.status, 200);
    assert.equal(store.readJobApplicationsStore().applications.applied.simplifySync?.status, 'failed');
    assert.equal((await (await postTrackerSync({ action: 'claim' })).json()).sync, null);
    assert.equal(store.hasActionableJobApplications(), false);

    // The next stage change re-arms it, and completing records the card again.
    await postEmailUpdates({ action: 'set-stage', listingId: 'applied', stage: 'offer' });
    const second = (await (await postTrackerSync({ action: 'claim' })).json()).sync;
    assert.equal(second.targetStatus, 'Offer');
    await postTrackerSync({ action: 'complete', listingId: 'applied', leaseToken: second.leaseToken, cardId: 'card-applied' });
    const sync = store.readJobApplicationsStore().applications.applied.simplifySync;
    assert.deepEqual({ status: sync?.status, target: sync?.targetStatus, cardId: sync?.cardId }, { status: 'synced', target: 'Offer', cardId: 'card-applied' });

    // A retryable failure backs off instead.
    await postEmailUpdates({ action: 'set-stage', listingId: 'applied', stage: 'rejected' });
    const third = (await (await postTrackerSync({ action: 'claim' })).json()).sync;
    await postTrackerSync({ action: 'fail', listingId: 'applied', leaseToken: third.leaseToken, error: 'Tracker timed out' });
    const retry = store.readJobApplicationsStore().applications.applied.simplifySync;
    assert.ok(Date.parse(retry!.nextRetryAt!) > Date.now() + 4 * 60_000);
  });

  test('confirming, dismissing, and manually correcting employer updates', async () => {
    await seedSubmitted();
    await postEmailUpdates({ action: 'record', emails: [
      email('pick-me', { confidence: 0.6, alternatives: ['starred'], stage: 'rejected' }),
      email('not-mine', { listingId: undefined, confidence: 0.2 }),
    ] });
    const [pick, other] = store.readJobApplicationsStore().emailUpdates.pending;

    assert.equal((await postEmailUpdates({ action: 'resolve', candidateId: pick.id, resolution: { kind: 'apply', listingId: 'saved-old', stage: 'rejected' } })).status, 404);
    const applied = await postEmailUpdates({ action: 'resolve', candidateId: pick.id, resolution: { kind: 'apply', listingId: 'starred', stage: 'rejected' } });
    assert.equal(applied.status, 200);
    const appliedBody = await applied.json();
    assert.equal(appliedBody.applications[0].listingId, 'starred');
    assert.equal(appliedBody.emailUpdates.pending.length, 1);
    let data = store.readJobApplicationsStore();
    assert.equal(data.applications.starred.employerStage, 'rejected');
    assert.equal(data.applications.starred.employerUpdates?.[0].subject, 'Update pick-me');
    // Applied for by hand, so the Simplify task starts without a card to look up.
    assert.deepEqual(
      { status: data.applications.starred.simplifySync?.status, target: data.applications.starred.simplifySync?.targetStatus, cardId: data.applications.starred.simplifySync?.cardId },
      { status: 'pending', target: 'Rejected', cardId: undefined },
    );
    assert.equal(data.emailUpdates.processed['pick-me'].outcome, 'applied');

    assert.equal((await postEmailUpdates({ action: 'resolve', candidateId: other.id, resolution: { kind: 'dismiss' } })).status, 200);
    data = store.readJobApplicationsStore();
    assert.equal(data.emailUpdates.pending.length, 0);
    assert.equal(data.emailUpdates.processed['not-mine'].outcome, 'ignored');
    assert.equal((await postEmailUpdates({ action: 'resolve', candidateId: other.id, resolution: { kind: 'dismiss' } })).status, 404);

    // Undoing a wrong rejection by hand puts the card back in Applied.
    await postEmailUpdates({ action: 'set-stage', listingId: 'starred', stage: null });
    data = store.readJobApplicationsStore();
    assert.equal(data.applications.starred.employerStage, undefined);
    assert.equal(data.applications.starred.employerUpdates?.at(-1)?.source, 'manual');
    assert.equal(data.applications.starred.simplifySync?.targetStatus, 'Applied');

    await postEmailUpdates({ action: 'poll-failed', error: 'gog: token expired' });
    assert.equal(store.readJobApplicationsStore().emailUpdates.lastError?.message, 'gog: token expired');
    await postEmailUpdates({ action: 'set-enabled', enabled: false });
    assert.equal(store.readJobApplicationsStore().emailUpdates.enabled, false);
    assert.equal((await (await emailUpdatesRoute.GET(new NextRequest('http://localhost/api/jobs/applications/email-updates'))).json()).enabled, false);
  });

  test('an employer email after an unconfirmed Submit answers "was it submitted?"', async () => {
    await seedSubmitted();
    const attemptedAt = '2026-07-21T10:00:00.000Z';
    await store.mutateJobApplicationsStore((data) => {
      data.emailUpdates.enabled = true;
      data.applications['saved-old'] = {
        listingId: 'saved-old', status: 'awaiting-user-input', resumeVariant: 'swe', attemptCount: 1,
        statusHistory: [{ status: 'awaiting-user-input', changedAt: attemptedAt }],
        questions: [store.createActionQuestion({ prompt: 'Confirm whether this application was submitted', now: attemptedAt })],
        submissionAttemptedAt: attemptedAt, createdAt: now, updatedAt: attemptedAt,
      };
      // Read before the posting was trackable, so it was set aside.
      data.emailUpdates.processed['early-ack'] = { at: attemptedAt, outcome: 'ignored' };
      data.emailUpdates.processed['set-aside'] = { at: attemptedAt, outcome: 'ignored', sawUnconfirmedSubmits: true };
      data.emailUpdates.processed['before-click'] = { at: '2026-07-21T09:00:00.000Z', outcome: 'ignored' };
    });

    const context = await (await emailUpdatesRoute.GET(new NextRequest('http://localhost/api/jobs/applications/email-updates'))).json();
    const entry = context.listings.find((item: { listingId: string }) => item.listingId === 'saved-old');
    assert.equal(entry.awaitingSubmissionConfirmation, true);
    assert.equal(entry.submittedAt, attemptedAt);
    // Only mail set aside after the click, before this kind of posting was matchable, gets a second look.
    assert.deepEqual(context.knownMessageIds.sort(), ['before-click', 'set-aside']);

    // Mail from before the click proves nothing about this attempt.
    await postEmailUpdates({ action: 'record', emails: [
      email('stale', { listingId: 'saved-old', stage: 'received', receivedAt: '2026-07-20T09:00:00.000Z' }),
    ] });
    assert.equal(store.readJobApplicationsStore().applications['saved-old'].status, 'awaiting-user-input');

    const body = await (await postEmailUpdates({ action: 'record', emails: [
      email('early-ack', { listingId: 'saved-old', stage: 'received', confidence: 0.9, receivedAt: '2026-07-21T10:02:00.000Z', subject: 'Thanks for applying' }),
      // Already seen alongside the unconfirmed Submit: stays handled.
      email('set-aside', { listingId: 'applied' }),
    ] })).json();
    assert.deepEqual(body.summary, { applied: 1, queued: 0, ignored: 0, skipped: 1 });
    const application = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(application.status, 'submitted');
    assert.equal(application.submittedAt, attemptedAt);
    assert.match(application.submissionEvidence?.message ?? '', /Thanks for applying/);
    assert.equal(application.questions[0].resolution, 'auto-resolved');
    assert.equal(application.questions[0].answer, 'submitted');
    assert.equal(application.simplifySync?.status, 'pending');
    assert.equal(jobStore.readJobListings().listings.find((item) => item.id === 'saved-old')?.status, 'applied');
    // Nothing left unconfirmed, so nothing is offered again.
    const after = await (await emailUpdatesRoute.GET(new NextRequest('http://localhost/api/jobs/applications/email-updates'))).json();
    assert.ok(after.knownMessageIds.includes('early-ack'));
    restoreListingStatus('saved-old', 'saved');
  });

  test('every email the pass records is marked as seen alongside unconfirmed Submits, whatever its outcome', async () => {
    // Intentional: once recorded, an email never gets the second look that older set-aside mail gets.
    const { markEmailProcessed } = await import('../src/app/api/jobs/email-update-utils');
    const state: JobEmailUpdatesState = { enabled: true, pending: [], processed: {} };
    for (const outcome of ['applied', 'queued', 'ignored'] as const) {
      markEmailProcessed(state, outcome, { at: now, outcome });
      assert.deepEqual(state.processed[outcome], { at: now, outcome, sawUnconfirmedSubmits: true });
    }
  });

  test('submitted by hand in OpenClaw\'s browser closes out every blocker', async () => {
    await store.mutateJobApplicationsStore((data) => {
      data.applications['saved-old'] = {
        listingId: 'saved-old', status: 'awaiting-user-input', resumeVariant: 'swe', attemptCount: 2,
        statusHistory: [{ status: 'awaiting-user-input', changedAt: now }],
        questions: [
          store.createActionQuestion({ prompt: 'Solve the CAPTCHA', now }),
          { id: 'q-why', prompt: 'Why us?', kind: 'text', required: true, resolution: 'pending', discoveredAt: now },
        ],
        createdAt: now, updatedAt: now,
      };
    });
    const response = await postAnswers({ listingId: 'saved-old', resumeVariant: 'swe', responses: [], submittedByHand: true });
    assert.equal(response.status, 200);
    const application = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(application.status, 'submitted');
    assert.equal(application.submissionEvidence?.message, 'Submitted by hand in OpenClaw’s browser');
    assert.deepEqual(application.questions.map((question) => question.resolution), ['answered', 'skipped']);
    assert.equal(application.simplifySync?.status, 'pending');
    assert.equal(jobStore.readJobListings().listings.find((item) => item.id === 'saved-old')?.status, 'applied');
    assert.equal((await postAnswers({ listingId: 'saved-old', resumeVariant: 'swe', responses: [], submittedByHand: true })).status, 400);
    restoreListingStatus('saved-old', 'saved');
  });

  test('fields are questions, saved answers are not asked again, and stopping is not a capture failure', async () => {
    const leaseToken = 'guard-lease';
    const authOptions = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
    await store.mutateJobApplicationsStore((data) => {
      data.answerBank = [
        { id: 'bank-name', normalizedPrompt: store.normalizePrompt('Full Name*'), prompt: 'Full Name*', kind: 'text', answer: 'Adamya Singh', confirmedAt: now, sourceListingId: 'applied', scope: 'general' },
        { id: 'bank-auth', normalizedPrompt: store.normalizePrompt('Are you legally authorized to work in the US?'), prompt: 'Are you legally authorized to work in the US?', kind: 'single-select', optionsFingerprint: store.optionsFingerprint(authOptions), answer: 'yes', confirmedAt: now, sourceListingId: 'applied', scope: 'general' },
        { id: 'bank-sponsor', normalizedPrompt: store.normalizePrompt('Will you require visa sponsorship?'), prompt: 'Will you require visa sponsorship?', kind: 'text', answer: 'No', confirmedAt: now, sourceListingId: 'applied', scope: 'general' },
        { id: 'bank-why', normalizedPrompt: store.normalizePrompt('Why us?'), prompt: 'Why us?', kind: 'text', answer: 'Because of your mission.', confirmedAt: now, sourceListingId: 'applied', scope: 'general' },
      ];
      data.applications['saved-old'] = {
        listingId: 'saved-old', status: 'in-progress', resumeVariant: 'swe', attemptCount: 1,
        statusHistory: [{ status: 'in-progress', changedAt: now }], questions: [],
        lease: { token: leaseToken, claimedAt: now, expiresAt: '2100-01-01T00:00:00.000Z' }, createdAt: now, updatedAt: now,
      };
    });
    const base = { listingId: 'saved-old', leaseToken };

    // A form field is never a blocker; a real blocker still is.
    const misfiled = await postUpdate({ ...base, action: 'awaiting-action', prompt: 'Please complete the remaining application fields' });
    assert.equal(misfiled.status, 400);
    assert.match((await misfiled.json()).error, /own text, single-select/);
    assert.equal((await postUpdate({ ...base, action: 'record-questions', retainLease: true, questions: [
      { prompt: 'Demographic survey - Choose your location', kind: 'action', required: true },
    ] })).status, 400);
    assert.equal(store.misfiledBlockerReason('Complete reCAPTCHA verification on the application page'), null);
    assert.equal(store.misfiledBlockerReason('Sign in to LinkedIn or verify LinkedIn credentials'), null);

    // Giving up on screenshots to ask questions keeps the run going.
    const captureId = (await (await postUpdate({ ...base, action: 'start-screenshot-capture' })).json())
      .application.incompleteScreenshotCapture.id as string;
    assert.equal((await postUpdate({ ...base, action: 'screenshot-capture-failed', captureId, error: 'Stopping for unresolved question: Why us?' })).status, 200);
    let application = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(application.status, 'in-progress');
    assert.equal(application.lease?.token, leaseToken);
    assert.equal(application.questions.length, 0);

    assert.equal((await postUpdate({ ...base, action: 'record-questions', questions: [
      { prompt: 'Full Name', kind: 'text', required: true },
      { prompt: 'Are you legally authorized to work in the US?', kind: 'single-select', required: true, options: authOptions },
      // Matched on wording only, and it decides eligibility: Adamya still checks it.
      { prompt: 'Will you require visa sponsorship?', kind: 'single-select', required: true, options: authOptions },
      { prompt: 'Why us?', kind: 'text', multiline: true, required: true },
    ] })).status, 200);
    application = store.readJobApplicationsStore().applications['saved-old'];
    const byPrompt = Object.fromEntries(application.questions.map((question) => [question.prompt, question]));
    assert.deepEqual([byPrompt['Full Name'].resolution, byPrompt['Full Name'].answer, byPrompt['Full Name'].fromAnswerBank], ['answered', 'Adamya Singh', true]);
    assert.equal(byPrompt['Are you legally authorized to work in the US?'].answer, 'yes');
    assert.equal(byPrompt['Will you require visa sponsorship?'].resolution, 'pending');
    assert.equal(byPrompt['Why us?'].resolution, 'pending');
    assert.equal(application.status, 'awaiting-user-input');
    assert.equal(application.lease, undefined);
    assert.ok(!application.questions.some((question) => question.kind === 'action'));

    // Answering the rest elsewhere releases it: one saved answer unblocks every application waiting on it.
    await store.mutateJobApplicationsStore((data) => {
      data.answerBank.push(
        { id: 'bank-sponsor-select', normalizedPrompt: store.normalizePrompt('Will you require visa sponsorship?'), prompt: 'Will you require visa sponsorship?', kind: 'single-select', optionsFingerprint: store.optionsFingerprint(authOptions), answer: 'no', confirmedAt: now, sourceListingId: 'applied', scope: 'general' },
      );
      data.applications['saved-old'].questions = data.applications['saved-old'].questions.filter((question) => question.prompt !== 'Why us?');
      assert.deepEqual(store.releaseApplicationsAnsweredByBank(data, now), ['saved-old']);
    });
    application = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(application.status, 'in-progress');
    assert.equal(application.resumeRequestedAt, now);
    await store.mutateJobApplicationsStore((data) => {
      data.answerBank = [];
      delete data.applications['saved-old'];
    });
  });

  test('a live run reports its own outcome, then an earlier email settles it', async () => {
    await seedSubmitted();
    const attemptedAt = '2026-07-21T10:00:00.000Z';
    await store.mutateJobApplicationsStore((data) => {
      data.applications['saved-old'] = {
        listingId: 'saved-old', status: 'in-progress', resumeVariant: 'swe', attemptCount: 1,
        statusHistory: [{ status: 'in-progress', changedAt: attemptedAt }], questions: [],
        submissionAttemptedAt: attemptedAt, createdAt: now, updatedAt: attemptedAt,
        lease: { token: 'live', claimedAt: attemptedAt, expiresAt: '2999-01-01T00:00:00.000Z' },
      };
    });
    await postEmailUpdates({ action: 'record', emails: [
      email('ack-during-run', { listingId: 'saved-old', stage: 'received', receivedAt: '2026-07-21T10:01:00.000Z' }),
    ] });
    assert.equal(store.readJobApplicationsStore().applications['saved-old'].status, 'in-progress');

    // The run then dies without reporting: recovery uses the email instead of asking.
    await store.mutateJobApplicationsStore((data) => {
      data.applications['saved-old'].lease!.expiresAt = '2000-01-01T00:00:00.000Z';
    });
    await store.reconcileStaleJobApplicationLeases();
    const application = store.readJobApplicationsStore().applications['saved-old'];
    assert.equal(application.status, 'submitted');
    assert.equal(application.questions.length, 0);
    restoreListingStatus('saved-old', 'saved');
  });
});

describe('answer scopes', () => {
  const hear = (id: string, options = [{ value: 'linkedin', label: 'LinkedIn' }, { value: 'site', label: 'Company website' }]): JobApplicationQuestion => ({
    id, prompt: 'How did you hear about this opportunity?', kind: 'single-select' as const, required: true,
    options, resolution: 'pending' as const, discoveredAt: now,
  });

  test('saved answers without a scope are sorted once, with the job they were given for', () => {
    writeFileSync(path.join(jobsDir, 'applications.json'), `${JSON.stringify({
      schemaVersion: 3, workerEnabled: false, applications: {}, reviewItems: [],
      answerBank: [
        { id: 'legacy-hear', normalizedPrompt: 'how did you hear about this opportunity select all that apply',
          prompt: 'How did you hear about this opportunity? (select all that apply)', kind: 'multi-select',
          answer: ['Example Website'], confirmedAt: now, sourceListingId: 'saved-new' },
        { id: 'legacy-auth', normalizedPrompt: 'are you authorized to work in the us', prompt: 'Are you authorized to work in the US?',
          kind: 'single-select', answer: 'Yes', confirmedAt: now, sourceListingId: 'saved-new' },
        { id: 'legacy-gone', normalizedPrompt: 'email', prompt: 'Email', kind: 'text', answer: 'a@b.c', confirmedAt: now,
          sourceListingId: 'deleted-listing' },
      ],
    })}\n`);
    const [hearEntry, auth, gone] = store.readJobApplicationsStore().answerBank;
    assert.equal(hearEntry.scope, 'context');
    assert.deepEqual(hearEntry.context, { company: 'Example', role: 'Machine Learning Engineer' });
    assert.equal(auth.scope, 'general');
    assert.equal(auth.context?.company, 'Example');
    assert.equal(gone.scope, 'general');
    assert.equal(gone.context, undefined);
    assert.equal(hearEntry.scopeSetBy, undefined);
  });

  test('context answers are kept per company and never fill a question on their own', async () => {
    await store.mutateJobApplicationsStore((data) => {
      data.answerBank = [];
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-new', question: hear('q1'), answer: 'site', confirmedAt: now,
        context: { company: 'Notion' } });
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-old', question: hear('q2'), answer: 'linkedin',
        confirmedAt: '2026-07-21T12:00:00.000Z', context: { company: 'Stripe' } });
      // Confirming it again for Notion replaces Notion's answer only.
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-new', question: hear('q1'), answer: 'linkedin', confirmedAt: now,
        context: { company: 'Notion' } });
    });
    const bank = store.readJobApplicationsStore().answerBank;
    assert.deepEqual(bank.map((entry) => [entry.scope, entry.context?.company, entry.answer]),
      [['context', 'Notion', 'linkedin'], ['context', 'Stripe', 'linkedin']]);

    const pending = hear('q3');
    const match = store.findAnswerBankMatch(pending, bank, 'Notion');
    assert.equal(match?.scope, 'context');
    assert.equal(match?.context?.company, 'Notion');
    assert.equal(store.findAnswerBankMatch(pending, bank)?.context?.company, 'Stripe', 'most recent without a company');
    assert.equal(store.answerFromBank(pending, bank, now), false);
    assert.equal(pending.resolution, 'pending');

    // Adamya makes it general: it fills in everywhere, and his choice sticks for the next confirmation.
    await store.mutateJobApplicationsStore((data) => {
      data.answerBank = [];
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-new', question: hear('q1'), answer: 'linkedin', confirmedAt: now,
        context: { company: 'Notion' } });
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-new', question: hear('q1'), answer: 'linkedin', confirmedAt: now,
        context: { company: 'Notion' }, scope: 'general' });
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-old', question: hear('q2'), answer: 'site', confirmedAt: now,
        context: { company: 'Stripe' } });
    });
    const after = store.readJobApplicationsStore().answerBank;
    assert.deepEqual(after.map((entry) => [entry.scope, entry.scopeSetBy, entry.context?.company, entry.answer]),
      [['general', 'adamya', 'Stripe', 'site']], 'the Notion context copy is superseded; Stripe replaced the general answer');
    const filled = hear('q4');
    assert.equal(store.answerFromBank(filled, after, now), true);
    assert.equal(filled.answer, 'site');
  });

  test('review confirms save with the shown scope unless Adamya changed it', async () => {
    await store.mutateJobApplicationsStore((data) => {
      data.answerBank = [];
      data.reviewItems = [];
      data.applications['saved-new'] = {
        listingId: 'saved-new', status: 'submitted', resumeVariant: 'mle', attemptCount: 1,
        statusHistory: [{ status: 'submitted', changedAt: now }], submittedAt: now,
        questions: [
          { ...hear('hear'), resolution: 'auto-resolved', answer: 'site' },
          { id: 'auth', prompt: 'Are you authorized to work in the US?', kind: 'text', required: true,
            resolution: 'auto-resolved', answer: 'Yes', discoveredAt: now },
          { id: 'why', prompt: 'Why Example?', kind: 'text', required: true, resolution: 'auto-resolved', answer: 'Because.', discoveredAt: now },
        ],
        createdAt: now, updatedAt: now,
      };
      data.reviewItems = ['hear', 'auth', 'why'].map((questionId) => ({
        id: `review-${questionId}`, listingId: 'saved-new', questionId, question: questionId,
        answerUsed: data.applications['saved-new'].questions.find((question) => question.id === questionId)!.answer!,
        clarificationPrompt: 'Check this', confidence: 0.9, company: 'Example', role: 'Machine Learning Engineer',
        createdAt: now, status: 'pending' as const,
      }));
    });
    const view = store.buildJobApplicationsView();
    assert.deepEqual(view.reviewItems.map((item) => item.answerScope), ['context', 'general', 'context']);
    assert.equal(store.readJobApplicationsStore().reviewItems[0].answerScope, undefined, 'view-only');

    assert.equal((await postReview({ reviewId: 'review-hear', action: 'confirm' })).status, 200);
    const response = await postReview({ listingId: 'saved-new', action: 'confirm-all', scopes: { 'review-why': 'general' } });
    assert.equal(response.status, 200);
    const bank = store.readJobApplicationsStore().answerBank;
    const scopeOf = (prompt: string) => bank.find((entry) => entry.prompt === prompt);
    assert.equal(scopeOf('How did you hear about this opportunity?')?.scope, 'context');
    assert.equal(scopeOf('How did you hear about this opportunity?')?.context?.company, 'Example');
    assert.equal(scopeOf('Are you authorized to work in the US?')?.scope, 'general');
    assert.equal(scopeOf('Why Example?')?.scope, 'general');
    assert.equal(scopeOf('Why Example?')?.scopeSetBy, 'adamya');
    assert.equal((await postReview({ listingId: 'saved-new', action: 'confirm-all', scopes: { x: 'everywhere' } })).status, 400);
  });

  test('moving a saved answer between scopes keeps one general answer per question', async () => {
    const answerBankRoute = await import('../src/app/api/jobs/applications/answer-bank/route');
    const post = (body: unknown) => answerBankRoute.POST(new NextRequest('http://localhost/api/jobs/applications/answer-bank', {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    }));
    await store.mutateJobApplicationsStore((data) => {
      data.answerBank = [];
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-new', question: hear('q1'), answer: 'site', confirmedAt: now,
        context: { company: 'Notion' }, scope: 'general' });
      store.upsertConfirmedAnswer({ store: data, listingId: 'saved-old', question: hear('q2'), answer: 'linkedin', confirmedAt: now,
        context: { company: 'Stripe' }, scope: 'context' });
    });
    const [notion, stripe] = store.readJobApplicationsStore().answerBank;
    assert.equal((await post({ action: 'scope', id: stripe.id, scope: 'everywhere' })).status, 400);
    assert.equal((await post({ action: 'scope', id: 'missing', scope: 'general' })).status, 404);
    assert.equal((await post({ action: 'scope', id: stripe.id, scope: 'general' })).status, 200);
    const bank = store.readJobApplicationsStore().answerBank;
    assert.deepEqual(bank.map((entry) => [entry.id, entry.scope]), [[notion.id, 'context'], [stripe.id, 'general']]);
    assert.equal(bank[1].scopeSetBy, 'adamya');
  });
});

function restoreListingStatus(listingId: string, status: string) {
  const data = jobStore.readJobListings();
  const entry = data.listings.find((item) => item.id === listingId)!;
  entry.status = status as typeof entry.status;
  jobStore.writeJobListings(data);
}

function postAnswers(body: unknown) {
  return answersRoute.POST(
    new NextRequest('http://localhost/api/jobs/applications/answers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function postUpdate(body: unknown) {
  return updateRoute.POST(
    new NextRequest('http://localhost/api/jobs/applications/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function postAutopilot(body: unknown) {
  return autopilotRoute.POST(new NextRequest('http://localhost/api/jobs/applications/autopilot', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

function postEmailUpdates(body: unknown) {
  return emailUpdatesRoute.POST(new NextRequest('http://localhost/api/jobs/applications/email-updates', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

function postTrackerSync(body: unknown) {
  return trackerSyncRoute.POST(new NextRequest('http://localhost/api/jobs/applications/tracker-sync', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

function postReview(body: unknown) {
  return reviewsRoute.POST(new NextRequest('http://localhost/api/jobs/applications/reviews', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

function postScreenshot(params: {
  listingId: string;
  leaseToken: string;
  captureId: string;
  pageNumber: number;
  segmentNumber: number;
  label: string;
  bytes: Buffer;
}) {
  const form = new FormData();
  form.set('listingId', params.listingId);
  form.set('leaseToken', params.leaseToken);
  form.set('captureId', params.captureId);
  form.set('pageNumber', String(params.pageNumber));
  form.set('segmentNumber', String(params.segmentNumber));
  form.set('label', params.label);
  form.set('image', new Blob([params.bytes], { type: 'image/png' }), 'application.png');
  return screenshotsRoute.POST(
    new NextRequest('http://localhost/api/jobs/applications/screenshots', {
      method: 'POST',
      body: form,
    }),
  );
}

function postQuestionScreenshot(params: {
  listingId: string; leaseToken: string; questionId: string; bytes: Buffer; type?: string;
}) {
  const form = new FormData();
  form.set('listingId', params.listingId);
  form.set('leaseToken', params.leaseToken);
  form.set('questionId', params.questionId);
  form.set('image', new Blob([params.bytes], { type: params.type ?? 'image/png' }), 'question.png');
  return questionScreenshotsRoute.POST(
    new NextRequest('http://localhost/api/jobs/applications/question-screenshots', { method: 'POST', body: form }),
  );
}

function readQuestionScreenshot(listingId: string, screenshotId: string) {
  return questionScreenshotReadRoute.GET(new Request('http://localhost/'), {
    params: Promise.resolve({ listingId, screenshotId }),
  });
}

function pngFixture(width = 1900, height = 1600, filler = 0): Buffer {
  // Synthetic PNG header/trailer with viewport-plausible dimensions (the
  // upload route validates structure + dimensions, not decodability).
  const buffer = Buffer.alloc(60, filler);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  buffer.write('IEND', buffer.length - 8, 'ascii');
  return buffer;
}

function postPreferences(body: unknown) {
  return preferencesRoute.POST(
    new NextRequest('http://localhost/api/jobs/applications/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function postControl(body: unknown) {
  return controlRoute.POST(
    new NextRequest('http://localhost/api/jobs/applications/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function listing(id: string, positionTitle: string, status: string, savedAt: string) {
  return {
    id,
    company: 'Example',
    companySummary: 'Example company',
    positionTitle,
    location: 'Remote',
    jobType: 'new-grad',
    status,
    salary: 'not listed',
    link: `https://example.com/${id}`,
    source: { name: 'fixture', link: 'https://example.com' },
    notes: 'Pros: fit. Cons: unknown.',
    savedAt,
    statusHistory: [],
    createdAt: savedAt,
    updatedAt: savedAt,
  };
}
