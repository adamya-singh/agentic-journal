import { createHash, randomUUID } from 'crypto';
import { makeSnapshot } from '@/lib/job-overview';
import { isAwaitingSubmissionConfirmation } from '@/lib/job-email-updates';
import { DateSourceSchema } from '@/lib/employment-dates';
import { normalizeResumeMatch } from '@/lib/job-resume-match';
import { describeCandidateFacts, normalizeCandidateFacts, type CandidateFacts } from '@/lib/candidate-facts';
import { defaultAnswerScope, normalizeCompanyName } from '@/lib/job-answer-scope';
import {
  hasStaleGraduationContext,
  isEligibilityQuestion,
  JOB_APPLICATION_CANDIDATE_CONTEXT,
  needsExplicitReview,
} from '@/lib/application-eligibility';
import * as fs from 'fs';
import * as path from 'path';
import { jobsDataDir } from '@/lib/backend-data';
import { deployHoldsWorker } from '@/lib/deploy-hold';
import type {
  AssessmentPreview,
  JobApplicationCategory,
  JobApplicationCategoryCounts,
  JobApplicationAnswer,
  JobApplicationAnswerBankEntry,
  JobApplicationAnswerBankMatch,
  JobApplicationAnswerContext,
  JobApplicationAnswerScope,
  JobApplicationCounts,
  JobApplicationQuestion,
  JobApplicationQuestionKind,
  JobApplicationQueuePreviewEntry,
  JobApplicationReadiness,
  JobApplicationErrorEvent,
  JobApplicationRecord,
  JobApplicationSubmissionEvidence,
  JobApplicationReviewItem,
  JobApplicationScreenshotCapture,
  JobApplicationDocuments,
  JobApplicationsStoreData,
  JobApplicationsViewData,
  JobApplicationStatus,
  JobListing,
  JobSimplifyTrackerStatus,
} from '@/lib/types';
import { readJobListings, writeJobListings } from './job-store-utils';
import { isManualBrowserSessionActive } from '@/lib/openclaw-browser';
import { taskWorkLeaseLive } from '../tasks/work/store';
import {
  getEmptyEmailUpdatesState,
  isJobEmployerStage,
  isSimplifySyncClaimable,
  normalizeEmailUpdatesState,
  normalizeEmployerUpdates,
  toEmailUpdatesView,
} from './email-update-utils';
import { SUBMISSION_CONFIRM_PROMPT } from '@/lib/job-application-cancellation';
import {
  nextVerification,
  normalizeVerification,
  startVerificationRun,
  verificationOnly,
  type VerificationOnly,
} from './verification-utils';

const JOBS_DIR = jobsDataDir();
const APPLICATIONS_FILE = path.join(JOBS_DIR, 'applications.json');
const APPLICATIONS_LOCK_FILE = path.join(JOBS_DIR, '.applications.lock');
const SCREENSHOTS_DIR =
  process.env.JOB_APPLICATION_SCREENSHOTS_DIR || path.join(JOBS_DIR, 'application-screenshots');
const APPLICATION_FILES_DIR =
  process.env.JOB_APPLICATION_FILES_DIR || path.join(JOBS_DIR, 'application-files');
const DEFAULT_RESUME_DIR = '/home/openclaw/.openclaw/workspace/job-applications/resumes';
const RESUME_DIR = process.env.JOB_APPLICATION_RESUME_DIR || DEFAULT_RESUME_DIR;
const LEASE_DURATION_MS = 30 * 60 * 1000;
/**
 * Failed runs in a row before OpenClaw stops and asks for help. Was 3 (about two and a half hours),
 * which parked applications over a provider outage or one bad page; now the retries below run
 * first, about two days of them.
 */
export const JOB_APPLICATION_FAILURE_LIMIT = 7;
const ERROR_HISTORY_LIMIT = 10;
// Autopilot drafts the remaining answers as soon as an application blocks on questions it may answer
// (no waiting for Adamya first, since 2026-11-18), then holds the drafts in the review queue for at
// most a day before submitting. "+1 day" on a card still pushes either date back.
export const JOB_APPLICATION_AUTO_COMPLETE_DELAY_MS = 0;
export const JOB_APPLICATION_REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
const LOCK_STALE_MS = 2 * 60 * 1000;

export const JOB_APPLICATION_RESUME_FILES = {
  swe: 'Adamya_Singh_Resume_SWE.pdf',
  mle: 'Adamya_Singh_Resume_MLE.pdf',
} as const;

export const JOB_APPLICATION_CATEGORIES: JobApplicationCategory[] = [
  'fall-internship',
  'spring-internship',
  'summer-internship',
  'new-grad',
];
export const DEFAULT_ENABLED_APPLICATION_CATEGORIES: JobApplicationCategory[] = [
  'spring-internship',
  'new-grad',
];

/** The wait after each failure in a row: quick tries first, then spaced out. They add up to just under two days. */
export const JOB_APPLICATION_RETRY_DELAYS_MS = [
  5 * 60 * 1000,
  30 * 60 * 1000,
  2 * 60 * 60 * 1000,
  8 * 60 * 60 * 1000,
  12 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000,
] as const;
export const AUTOMATION_HELP_PROMPT = 'Automation needs help with this application';

export const JOB_APPLICATION_SCREENSHOT_MAX_BYTES = 25 * 1024 * 1024;
// Per-screenshot dimension gates: long pages must be uploaded as viewport
// segments (the OpenClaw browser tool downscales anything over 2000px on its
// longest side into an unreadable sliver, so over-tall or suspiciously narrow
// images are rejected outright).
export const JOB_APPLICATION_SCREENSHOT_MAX_HEIGHT_PX = 2200;
export const JOB_APPLICATION_SCREENSHOT_MIN_WIDTH_PX = 1000;
// Per-question element screenshots shown in the answer-review queue. They are
// crops of a single form field, so they are small and have no minimum page width.
export const JOB_APPLICATION_QUESTION_SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const JOB_APPLICATION_QUESTION_SCREENSHOT_MIN_WIDTH_PX = 120;
export const JOB_APPLICATION_QUESTION_SCREENSHOT_MAX_WIDTH_PX = 2000;
const OPAQUE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface ClaimedJobApplication {
  candidateContext: typeof JOB_APPLICATION_CANDIDATE_CONTEXT & { standingFacts?: string[] };
  listing: JobListing;
  application: JobApplicationRecord;
  leaseToken: string;
  answerBank: JobApplicationAnswerBankEntry[];
  /** Only on a verification-only run (verification-utils.ts): the application was sent, its email is to be verified. */
  verificationOnly?: VerificationOnly;
}

export function getEmptyJobApplicationsStore(): JobApplicationsStoreData {
  return {
    schemaVersion: 3,
    workerEnabled: false,
    enabledApplicationCategories: [...DEFAULT_ENABLED_APPLICATION_CATEGORIES],
    applications: {},
    answerBank: [],
    documents: {},
    reviewItems: [],
    emailUpdates: getEmptyEmailUpdatesState(),
  };
}

export function readJobApplicationsStore(): JobApplicationsStoreData {
  if (!fs.existsSync(APPLICATIONS_FILE)) {
    return getEmptyJobApplicationsStore();
  }

  const parsed = JSON.parse(
    fs.readFileSync(APPLICATIONS_FILE, 'utf-8'),
  ) as Partial<JobApplicationsStoreData>;
  // Schema 2 stamped autoCompleteEligibleAt at +72h. Re-derive it once from
  // awaitingInputSince; the next locked write persists schema 3.
  const upgradeAutopilotDelay = (parsed.schemaVersion as number | undefined) !== 3;
  const applications: Record<string, JobApplicationRecord> = {};
  if (parsed.applications && typeof parsed.applications === 'object') {
    for (const [listingId, value] of Object.entries(parsed.applications)) {
      const normalized = normalizeApplicationRecord(listingId, value);
      if (normalized) {
        if (upgradeAutopilotDelay && normalized.awaitingInputSince) {
          const since = Date.parse(normalized.awaitingInputSince);
          if (!Number.isNaN(since)) {
            normalized.autoCompleteEligibleAt = new Date(
              since + JOB_APPLICATION_AUTO_COMPLETE_DELAY_MS,
            ).toISOString();
          }
        }
        applications[listingId] = normalized;
      }
    }
  }

  // Answers saved before answer scopes existed are sorted once, with the job
  // they were given for; the next locked write persists it.
  let listingsById: Map<string, JobListing> | undefined;
  const contextFor = (listingId: string): JobApplicationAnswerContext | undefined => {
    listingsById ??= new Map(readJobListings().listings.map((listing) => [listing.id, listing]));
    return listingContext(listingsById.get(listingId));
  };
  const answerBank = Array.isArray(parsed.answerBank)
    ? parsed.answerBank.flatMap((entry) => normalizeAnswerBankEntry(entry, contextFor))
    : [];
  const reviewItems = Array.isArray(parsed.reviewItems)
    ? parsed.reviewItems.flatMap((item) => normalizeReviewItem(item))
    : [];

  return {
    schemaVersion: 3,
    ...(normalizeString(parsed.autopilotMigrationAt)
      ? { autopilotMigrationAt: normalizeString(parsed.autopilotMigrationAt) }
      : {}),
    workerEnabled: parsed.workerEnabled === true,
    enabledApplicationCategories: normalizeEnabledApplicationCategories(
      parsed.enabledApplicationCategories,
    ),
    applications,
    answerBank,
    documents: normalizeDocuments(parsed.documents),
    ...(normalizeCandidateFacts(parsed.candidateFacts) ? { candidateFacts: normalizeCandidateFacts(parsed.candidateFacts) } : {}),
    reviewItems,
    emailUpdates: normalizeEmailUpdatesState(parsed.emailUpdates),
  };
}

export function writeJobApplicationsStore(data: JobApplicationsStoreData): void {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
  const temporaryPath = `${APPLICATIONS_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');
  fs.renameSync(temporaryPath, APPLICATIONS_FILE);
}

export function captureSubmissionSnapshot(application: JobApplicationRecord, manual = false): void {
  if (application.submissionSnapshot) return;
  const listing = readJobListings().listings.find(l => l.id === application.listingId);
  if (!listing) return;
  const snapshot = makeSnapshot(application, listing, false, manual);
  if (!manual) {
    const file = path.join(RESUME_DIR, JOB_APPLICATION_RESUME_FILES[application.resumeOverride ?? application.resumeVariant]);
    if (fs.existsSync(file)) snapshot.resumeHash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  }
  application.submissionSnapshot = snapshot;
}

export async function mutateJobApplicationsStore<T>(
  mutator: (data: JobApplicationsStoreData) => T | Promise<T>,
): Promise<T> {
  await acquireStoreLock();
  try {
    const data = readJobApplicationsStore();
    const result = await mutator(data);
    writeJobApplicationsStore(data);
    return result;
  } finally {
    try {
      fs.unlinkSync(APPLICATIONS_LOCK_FILE);
    } catch {
      // The lock may already have been cleared after a process interruption.
    }
  }
}

export function getJobApplicationReadiness(): JobApplicationReadiness {
  const missingFiles = Object.values(JOB_APPLICATION_RESUME_FILES).filter(
    (fileName) => !isUsablePdf(path.join(RESUME_DIR, fileName)),
  );

  return {
    ready: missingFiles.length === 0,
    resumeDirectory: RESUME_DIR,
    missingFiles,
  };
}

export function buildJobApplicationsView(): JobApplicationsViewData {
  const listings = readJobListings().listings;
  const store = readJobApplicationsStore();
  const applications: Record<string, JobApplicationRecord> = {};
  const counts: JobApplicationCounts = {
    unstarted: 0,
    inProgress: 0,
    awaitingInput: 0,
    submitted: 0,
    closed: 0,
  };
  const categoryCounts: JobApplicationCategoryCounts = {
    'fall-internship': 0,
    'spring-internship': 0,
    'summer-internship': 0,
    'new-grad': 0,
  };
  let eligibleBacklog = 0;

  for (const listing of listings) {
    const application = resolveApplicationForListing(listing, store);
    if (!application) {
      continue;
    }
    // resolveApplicationForListing returns store records by reference; clone
    // before attaching view-only bankMatch enrichment so it never persists.
    applications[listing.id] = enrichApplicationWithBankMatches(application, store.answerBank, listing.company);
    incrementStatusCount(counts, application.status);
    if (listing.status === 'saved' || listing.status === 'starred') {
      for (const category of listing.applicationCategories) {
        categoryCounts[category] += 1;
      }
      if (
        application.status === 'unstarted' &&
        hasEnabledCategory(listing, store.enabledApplicationCategories)
      ) {
        eligibleBacklog += 1;
      }
    }
  }

  return {
    schemaVersion: 2,
    workerEnabled: store.workerEnabled,
    enabledApplicationCategories: store.enabledApplicationCategories,
    readiness: getJobApplicationReadiness(),
    counts,
    categoryCounts,
    eligibleBacklog,
    applications,
    answerBank: store.answerBank,
    documents: store.documents,
    ...(store.candidateFacts ? { candidateFacts: store.candidateFacts } : {}),
    reviewItems: store.reviewItems.map((item) => {
      if (item.status !== 'pending') return item;
      const question = store.applications[item.listingId]?.questions.find((candidate) => candidate.id === item.questionId);
      if (!question) return item;
      const { scope } = resolveAnswerScope(store.answerBank, question, item.answerUsed, { company: item.company, role: item.role });
      return { ...item, answerScope: scope };
    }),
    emailUpdates: toEmailUpdatesView(store.emailUpdates),
    schedulerHealth: {
      healthy: false,
      jobFound: false,
      enabled: false,
      error: 'Scheduler health unavailable',
    },
    queuePreview: buildClaimQueuePreview(store, listings),
  };
}

function enrichApplicationWithBankMatches(
  application: JobApplicationRecord,
  bank: JobApplicationAnswerBankEntry[],
  company?: string,
): JobApplicationRecord {
  if (bank.length === 0 || !application.questions.some((q) => q.resolution === 'pending')) {
    return application;
  }
  return {
    ...application,
    questions: application.questions.map((question) => {
      if (question.resolution !== 'pending') {
        return question;
      }
      const bankMatch = findAnswerBankMatch(question, bank, company);
      return bankMatch ? { ...question, bankMatch } : question;
    }),
  };
}

/**
 * Read-only mirror of claimNextJobApplication's candidate selection: the
 * ordered list of what the worker would claim next. Zero store mutations —
 * keep the gates and sort in lockstep with the claim path below.
 */
export function buildClaimQueuePreview(
  store: JobApplicationsStoreData,
  listings: JobListing[],
  limit = 10,
): JobApplicationQueuePreviewEntry[] {
  const now = new Date();
  const ycPaused = isYcPaused();
  const companyCooldowns = readActiveCompanyCooldowns(now);
  return listings
    .filter(
      (listing) =>
        (listing.status === 'saved' || listing.status === 'starred') &&
        hasEnabledCategory(listing, store.enabledApplicationCategories),
    )
    .flatMap((listing) => {
      const application = store.applications[listing.id] ?? createVirtualApplication(listing);
      if (!isClaimableByWorker(application, listing, now, store.candidateFacts, ycPaused, companyCooldowns)) {
        return [];
      }
      const priority = claimPriority(application, listing);
      const dateValue = Date.parse(listing.postedDate ?? listing.savedAt ?? listing.createdAt);
      return [{ listing, priority, dateValue: Number.isNaN(dateValue) ? 0 : dateValue }];
    })
    .sort((first, second) => first.priority - second.priority || second.dateValue - first.dateValue)
    .slice(0, limit)
    .map((candidate, index) => ({
      listingId: candidate.listing.id,
      rank: index + 1,
      reason:
        candidate.priority === 0 ? 'resume-requested' : candidate.listing.status === 'starred' ? 'starred' : 'saved',
      track: candidate.listing.track,
    }));
}

/**
 * Claim order, lowest first: an application Adamya resumed, then North Star postings (starred
 * before saved), then the wide net (starred before saved). The wide net never delays a North
 * Star application; it uses the worker's spare time.
 */
export function claimPriority(
  application: Pick<JobApplicationRecord, 'resumeRequestedAt'>,
  listing: Pick<JobListing, 'status' | 'track'>,
): number {
  if (application.resumeRequestedAt) return 0;
  return (listing.track === 'wide' ? 3 : 1) + (listing.status === 'starred' ? 0 : 1);
}

export async function claimNextJobApplication(): Promise<ClaimedJobApplication | null> {
  return mutateJobApplicationsStore((store) => {
    if (!store.workerEnabled || !getJobApplicationReadiness().ready) {
      return null;
    }
    // Adamya is using OpenClaw's browser from the Journal; stay out of his way.
    if (isManualBrowserSessionActive()) {
      return null;
    }
    // A task-worker run holds the same browser.
    if (taskWorkLeaseLive()) {
      return null;
    }
    // A queued deploy is about to stop the gateway; an application started now would be cut off.
    if (deployHoldsWorker()) {
      return null;
    }

    const now = new Date();
    const activeLease = Object.values(store.applications).some(
      (application) => application.lease && Date.parse(application.lease.expiresAt) > now.getTime(),
    );
    if (activeLease) {
      return null;
    }
    // Finishing an application he already sent comes first, and no cooldown, YC pause or category holds it.
    const verification = nextVerification(store.applications, readJobListings().listings, now);
    if (verification) {
      const { application, listing } = verification;
      const leaseToken = randomUUID();
      startVerificationRun(application, {
        token: leaseToken,
        claimedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + LEASE_DURATION_MS).toISOString(),
      }, now.toISOString());
      return {
        candidateContext: JOB_APPLICATION_CANDIDATE_CONTEXT,
        listing,
        application,
        leaseToken,
        answerBank: [],
        verificationOnly: verificationOnly(application),
      };
    }
    const ycPaused = isYcPaused();
    const companyCooldowns = readActiveCompanyCooldowns(now);
    const candidates = readJobListings()
      .listings.filter(
        (listing) =>
          (listing.status === 'saved' || listing.status === 'starred') &&
          hasEnabledCategory(listing, store.enabledApplicationCategories),
      )
      .flatMap((listing) => {
        const application = store.applications[listing.id] ?? createVirtualApplication(listing);
        if (!isClaimableByWorker(application, listing, now, store.candidateFacts, ycPaused, companyCooldowns)) {
          return [];
        }
        const priority = claimPriority(application, listing);
        const dateValue = Date.parse(listing.postedDate ?? listing.savedAt ?? listing.createdAt);
        return [
          { listing, application, priority, dateValue: Number.isNaN(dateValue) ? 0 : dateValue },
        ];
      })
      .sort(
        (first, second) => first.priority - second.priority || second.dateValue - first.dateValue,
      );

    const selected = candidates[0];
    if (!selected) {
      return null;
    }

    const nowIso = now.toISOString();
    const leaseToken = randomUUID();
    const application: JobApplicationRecord = {
      ...selected.application,
      status: 'in-progress',
      resumeVariant:
        selected.application.resumeOverride ??
        selected.application.resumeVariant ??
        chooseResumeVariant(selected.listing),
      attemptCount: selected.application.attemptCount + 1,
      lastAttemptAt: nowIso,
      updatedAt: nowIso,
      lease: {
        token: leaseToken,
        claimedAt: nowIso,
        expiresAt: new Date(now.getTime() + LEASE_DURATION_MS).toISOString(),
      },
    };
    delete application.nextRetryAt;
    delete application.progress;
    // A claimed run is no longer on hold. autoSubmitEligibleAt stays as the
    // once-only review deadline so a re-draft can never extend it.
    delete application.reviewHoldSince;
    if (selected.application.status !== 'in-progress') {
      application.statusHistory = [
        ...selected.application.statusHistory,
        { status: 'in-progress', changedAt: nowIso },
      ];
    }

    store.applications[selected.listing.id] = application;
    return {
      // His standing facts go with every claim, so drafts state them instead of guessing.
      candidateContext: {
        ...JOB_APPLICATION_CANDIDATE_CONTEXT,
        ...(store.candidateFacts ? { standingFacts: describeCandidateFacts(store.candidateFacts) } : {}),
      },
      listing: selected.listing,
      application,
      leaseToken,
      answerBank: store.answerBank,
    };
  });
}

/**
 * The job-application worker's cron wakes every minute just to check its queue, so "running" says little; a live
 * lease on an application (or its Simplify sync) means OpenClaw's browser is in use.
 */
export function jobBrowserBusy(now = Date.now()): boolean {
  try {
    const live = (lease?: { expiresAt: string } | null) => !!lease && Date.parse(lease.expiresAt) > now;
    return Object.values(readJobApplicationsStore().applications).some((a) => live(a.lease) || live(a.simplifySync?.lease));
  } catch {
    return false;
  }
}

export interface StaleLeaseReconcileResult {
  reconciled: Array<{ listingId: string; nextRetryAt?: string }>;
}

/**
 * Self-heal for worker runs that died without recording an outcome (LLM
 * provider failure, gateway crash): once their lease expires, synthesize the
 * same bookkeeping the `retry` update action would have written, so the
 * application re-enters the retry ladder instead of silently burning attempts.
 * Fires only on hard lease expiry — it can never touch a live run.
 */
/**
 * Records a failed run and returns how many have failed in a row. Lifetime
 * attempts are not failures: an application that asked questions twice and
 * then hit one deploy restart has failed once.
 */
export function recordApplicationFailure(
  application: JobApplicationRecord,
  failure: { code: string; message: string; source: JobApplicationErrorEvent['source'] },
  now: string,
): number {
  const streak = (application.failureStreak ?? 0) + 1;
  application.failureStreak = streak;
  application.lastError = {
    code: failure.code,
    message: failure.message,
    occurredAt: now,
    retryable: streak < JOB_APPLICATION_FAILURE_LIMIT,
  };
  application.errorHistory = [
    ...(application.errorHistory ?? []),
    {
      ...failure,
      occurredAt: now,
      attempt: application.attemptCount,
      ...(application.progress?.label ? { lastStep: application.progress.label } : {}),
    },
  ].slice(-ERROR_HISTORY_LIMIT);
  return streak;
}

/**
 * What follows a failed run, once it is recorded (recordApplicationFailure, which gave `streak`)
 * and its lease released: wait and try again, or, with the retries used up, ask Adamya. Returns
 * when the next try is due, if there is one.
 */
export function retryOrAskForHelp(
  application: JobApplicationRecord,
  streak: number,
  message: string,
  now: string,
): string | undefined {
  if (isAwaitingSubmissionConfirmation(application)) {
    // Submit was clicked and never confirmed: a retry may apply twice, and no claim takes it (isApplicationClaimable),
    // so a retry time would leave it with no outcome. Ask him instead.
    askWhetherSubmitted(
      application,
      `${message} Submit had already been clicked, so the worker will not try again on its own: answer “submitted” if it went in, or “retry” to let it apply again.`,
      now,
    );
    return undefined;
  }
  if (streak >= JOB_APPLICATION_FAILURE_LIMIT) {
    application.questions = mergeApplicationQuestions(application.questions, [
      createActionQuestion({
        prompt: AUTOMATION_HELP_PROMPT,
        helpText: `${message} OpenClaw tried ${streak} times over two days before asking.`,
        required: true,
        now,
      }),
    ]);
    setApplicationStatus(application, 'awaiting-user-input', now);
    return undefined;
  }
  application.nextRetryAt = new Date(
    Date.parse(now) + JOB_APPLICATION_RETRY_DELAYS_MS[Math.min(streak - 1, JOB_APPLICATION_RETRY_DELAYS_MS.length - 1)],
  ).toISOString();
  setApplicationStatus(application, 'in-progress', now);
  return application.nextRetryAt;
}

/**
 * Submit was clicked, never confirmed, and the run is over: an employer email may already say it went in; otherwise
 * Adamya is asked (the prompt text is load-bearing: the modal string-matches it for its submitted/retry dropdown).
 */
function askWhetherSubmitted(application: JobApplicationRecord, helpText: string, now: string): void {
  if (confirmSubmissionFromEmployerEmail(application, now)) return;
  application.questions = mergeApplicationQuestions(application.questions, [
    createActionQuestion({ prompt: SUBMISSION_CONFIRM_PROMPT, helpText, now }),
  ]);
  setApplicationStatus(application, 'awaiting-user-input', now);
}

/**
 * What is known of a Submit never confirmed: when it was clicked, and the error its run reported after that (an
 * error from before the click is an older run's, so it is left out).
 */
function submitNotConfirmed(application: JobApplicationRecord): string {
  const at = application.submissionAttemptedAt!;
  const when = new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const error = application.lastError;
  const sameRun = !!error?.message && Date.parse(error.occurredAt) >= Date.parse(at);
  return `Submit was clicked ${when} and no confirmation was seen.${sameRun ? ` That run then reported: ${error!.message}` : ''}`;
}

/** A run produced a real outcome, or Adamya stepped in: failures no longer run in a row. */
export function resetApplicationFailureStreak(application: JobApplicationRecord): void {
  delete application.failureStreak;
}

export async function reconcileStaleJobApplicationLeases(): Promise<StaleLeaseReconcileResult> {
  // Only a run that held a lease and let it expire died. An in-progress record
  // without a lease is waiting to be claimed (resumed, or between retries):
  // treating it as dead once pushed Chalk's retry back every 5 minutes for days.
  const hasStaleLease = (application: JobApplicationRecord, nowMs: number): boolean =>
    application.status === 'in-progress' &&
    Boolean(application.lease) &&
    Date.parse(application.lease!.expiresAt) <= nowMs;

  // A run that reported `retry` after clicking Submit was once left in progress with a retry time no claim honours
  // (isApplicationClaimable never claims an unconfirmed Submit), so nothing ever happened to it: ask him, as below.
  const strandedAfterSubmit = (application: JobApplicationRecord): boolean =>
    application.status === 'in-progress' &&
    !application.lease &&
    isAwaitingSubmissionConfirmation(application) &&
    !application.questions.some((question) => question.prompt === SUBMISSION_CONFIRM_PROMPT && question.resolution === 'pending');

  // Lock-free pre-check so the every-5-minutes caller costs one file read.
  const preCheck = readJobApplicationsStore();
  const hasStaleSyncLease = (application: JobApplicationRecord, nowMs: number): boolean =>
    application.simplifySync?.status === 'in-progress' &&
    Boolean(application.simplifySync.lease) &&
    Date.parse(application.simplifySync.lease!.expiresAt) <= nowMs;
  if (!Object.values(preCheck.applications).some((app) =>
    hasStaleLease(app, Date.now()) || hasStaleSyncLease(app, Date.now()) || strandedAfterSubmit(app))) {
    return { reconciled: [] };
  }

  return mutateJobApplicationsStore((store) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const reconciled: StaleLeaseReconcileResult['reconciled'] = [];

    for (const application of Object.values(store.applications)) {
      if (hasStaleSyncLease(application, now.getTime()) && application.simplifySync) {
        application.simplifySync.status = 'failed';
        application.simplifySync.error = 'Simplify synchronization run was interrupted';
        application.simplifySync.updatedAt = nowIso;
        application.simplifySync.nextRetryAt = nowIso;
        delete application.simplifySync.lease;
        reconciled.push({ listingId: application.listingId, nextRetryAt: nowIso });
      }
      if (strandedAfterSubmit(application)) {
        askWhetherSubmitted(
          application,
          `${submitNotConfirmed(application)} The worker did not try again: answer “submitted” if it went in, or “retry” to let it apply again.`,
          nowIso,
        );
        reconciled.push({ listingId: application.listingId });
        continue;
      }
      if (!hasStaleLease(application, now.getTime())) {
        continue;
      }
      const lastStep = application.progress
        ? ` Its last step was “${application.progress.label}” at ${application.progress.updatedAt.slice(11, 16)} UTC.`
        : ' It never reported progress.';
      const streak = recordApplicationFailure(application, {
        code: 'run-interrupted',
        message: `The run claimed at ${application.lease!.claimedAt.slice(11, 16)} UTC ended without reporting back (crash, provider failure, timeout or a Journal restart).${lastStep}`,
        source: 'recovery',
      }, nowIso);
      const capture = application.incompleteScreenshotCapture;
      if (capture && !capture.error) {
        failApplicationScreenshotCapture(
          application,
          capture.id,
          'Run interrupted before capture finished',
          nowIso,
        );
      }
      releaseApplicationLease(application);
      delete application.progress;

      if (isAwaitingSubmissionConfirmation(application)) {
        // The run died after submission-attempted: the final click may or may
        // not have landed. Never retry automatically.
        askWhetherSubmitted(
          application,
          'Open the application and answer “submitted” or “retry”. The worker will not click Submit again until you resolve this.',
          nowIso,
        );
        reconciled.push({ listingId: application.listingId });
      } else {
        const nextRetryAt = retryOrAskForHelp(application, streak, application.lastError!.message, nowIso);
        reconciled.push({ listingId: application.listingId, ...(nextRetryAt ? { nextRetryAt } : {}) });
      }
    }

    return { reconciled };
  });
}

export function hasActionableJobApplications(): boolean {
  const store = readJobApplicationsStore();
  if (!store.workerEnabled || deployHoldsWorker()) {
    return false;
  }
  const now = new Date();
  // An application already sent is finished whatever is enabled for new ones.
  const applying = store.enabledApplicationCategories.length > 0;
  if (applying && Object.values(store.applications).some(
    (application) => isTrackerMoveClaimable(application, now),
  )) return true;
  if (
    Object.values(store.applications).some(
      (application) => application.lease && Date.parse(application.lease.expiresAt) > now.getTime(),
    )
  ) {
    return false;
  }
  const { listings } = readJobListings();
  if (nextVerification(store.applications, listings, now)) return true;
  if (!applying) return false;
  const ycPaused = isYcPaused();
  const companyCooldowns = readActiveCompanyCooldowns(now);
  return listings.some((listing) => {
    if (
      (listing.status !== 'saved' && listing.status !== 'starred') ||
      !hasEnabledCategory(listing, store.enabledApplicationCategories)
    ) {
      return false;
    }
    return isClaimableByWorker(
      store.applications[listing.id] ?? createVirtualApplication(listing),
      listing,
      now,
      store.candidateFacts,
      ycPaused,
      companyCooldowns,
    );
  });
}

export function hasEnabledCategory(
  listing: Pick<JobListing, 'applicationCategories'>,
  enabledCategories: JobApplicationCategory[],
): boolean {
  return listing.applicationCategories.some((category) => enabledCategories.includes(category));
}

export function requireApplicationLease(
  application: JobApplicationRecord | undefined,
  leaseToken: string,
): JobApplicationRecord {
  if (!application) {
    throw new Error('Job application not found');
  }
  if (!application.lease || application.lease.token !== leaseToken) {
    throw new Error('Job application lease is missing or no longer valid');
  }
  if (Date.parse(application.lease.expiresAt) <= Date.now()) {
    throw new Error('Job application lease has expired');
  }
  return application;
}

/**
 * Every status change goes through here. `submitted` and `closed` are final: before this check,
 * a late answers POST could stamp a submitted application again or turn a closed one into
 * submitted, because each caller was left to remember the rule.
 */
export function setApplicationStatus(
  application: JobApplicationRecord,
  status: JobApplicationStatus,
  changedAt = new Date().toISOString(),
): void {
  if (isApplicationFinished(application) && application.status !== status) {
    throw new Error(`This application is already ${application.status}; it cannot become ${status}`);
  }
  if (application.status !== status) {
    application.status = status;
    application.statusHistory.push({ status, changedAt });
  }
  if (status === 'awaiting-user-input' && !application.awaitingInputSince) {
    application.awaitingInputSince = changedAt;
    application.autoCompleteEligibleAt = new Date(
      Date.parse(changedAt) + JOB_APPLICATION_AUTO_COMPLETE_DELAY_MS,
    ).toISOString();
  }
  if (status !== 'awaiting-user-input' && status !== 'in-progress') {
    delete application.awaitingInputSince;
    delete application.autoCompleteEligibleAt;
    delete application.reviewHoldSince;
    delete application.autoSubmitEligibleAt;
  }
  application.updatedAt = changedAt;
}

export function isApplicationFinished(application: Pick<JobApplicationRecord, 'status'>): boolean {
  return application.status === 'submitted' || application.status === 'closed';
}

export function hasPendingReviewItems(store: JobApplicationsStoreData, listingId: string): boolean {
  return store.reviewItems.some((item) => item.listingId === listingId && item.status === 'pending');
}

/** A posting from Y Combinator's board (its own pages or Work at a Startup). */
export const isYcListing = (listing: { link?: string; source?: { name?: string } }) =>
  /(?:^|[/.])(?:ycombinator\.com|workatastartup\.com)(?:[/:]|$)/i.test(listing.link ?? '') || listing.source?.name === 'Y Combinator';

export interface ActiveCompanyCooldown {
  company: string;
  /** ISO timestamp when the cooldown lifts, or null for an indefinite pause. */
  until: string | null;
  reason?: string;
}

/** Normalize a company name for case- and punctuation-insensitive cooldown matching. */
export function normalizeCompanyCooldownKey(company: string): string {
  return company
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * review-holds.json in the jobs data folder, read fresh on every call so Adamya changes it without
 * a deploy. A missing or broken file holds nothing.
 */
function readReviewHolds(): { yc?: unknown; ycPaused?: unknown; companyCooldowns?: unknown } {
  try {
    const holds: unknown = JSON.parse(fs.readFileSync(path.join(JOBS_DIR, 'review-holds.json'), 'utf-8'));
    return holds && typeof holds === 'object' && !Array.isArray(holds)
      ? (holds as { yc?: unknown; ycPaused?: unknown; companyCooldowns?: unknown })
      : {};
  } catch {
    return {};
  }
}

/**
 * Active per-company cooldowns from `companyCooldowns` in review-holds.json.
 * Each entry may be:
 * - `true` (indefinite pause)
 * - an ISO date/timestamp string (paused while `now < Date.parse(until)`)
 * - `{ until?: string | null, paused?: boolean, reason?: string }`
 * Expired or malformed entries are ignored.
 */
export function readActiveCompanyCooldowns(now = new Date()): Map<string, ActiveCompanyCooldown> {
  const raw = readReviewHolds().companyCooldowns;
  const active = new Map<string, ActiveCompanyCooldown>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return active;
  const nowMs = now.getTime();
  for (const [company, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizeCompanyCooldownKey(company);
    if (!key) continue;
    if (value === true) {
      active.set(key, { company: company.trim(), until: null });
      continue;
    }
    if (typeof value === 'string') {
      const ts = Date.parse(value);
      if (!Number.isNaN(ts) && ts > nowMs) {
        active.set(key, { company: company.trim(), until: new Date(ts).toISOString() });
      }
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const entry = value as { until?: unknown; paused?: unknown; reason?: unknown };
      const reason = typeof entry.reason === 'string' && entry.reason.trim() ? entry.reason.trim() : undefined;
      if (entry.paused === true || entry.until === null) {
        active.set(key, { company: company.trim(), until: null, ...(reason ? { reason } : {}) });
        continue;
      }
      if (typeof entry.until === 'string') {
        const ts = Date.parse(entry.until);
        if (!Number.isNaN(ts) && ts > nowMs) {
          active.set(key, {
            company: company.trim(),
            until: new Date(ts).toISOString(),
            ...(reason ? { reason } : {}),
          });
        }
      }
    }
  }
  return active;
}

export function isCompanyOnCooldown(
  company: string | undefined,
  cooldowns: ReadonlyMap<string, ActiveCompanyCooldown> = readActiveCompanyCooldowns(),
): boolean {
  if (!company || cooldowns.size === 0) return false;
  return cooldowns.has(normalizeCompanyCooldownKey(company));
}

/**
 * `{ "ycPaused": true }` in review-holds.json pauses everything automatic about Y Combinator
 * postings: the wide net takes no new ones in, the worker drafts and sends none, and a draft that
 * finishes anyway waits in the review queue with no time to send itself. What Adamya does by hand
 * (approving a review, answering questions) still goes through. Anything but `true` is not paused.
 */
export function isYcPaused(): boolean {
  return readReviewHolds().ycPaused === true;
}

/** The ids of the Y Combinator listings, or none when YC is not paused (then listings are not read). */
export function ycPausedListingIds(): Set<string> {
  if (!isYcPaused()) return new Set();
  return new Set(readJobListings().listings.filter(isYcListing).map((listing) => listing.id));
}

/** The ids of all listings currently paused by `ycPaused` or an active `companyCooldowns` entry. */
export function pausedListingIds(now = new Date()): Set<string> {
  const ycPaused = isYcPaused();
  const companyCooldowns = readActiveCompanyCooldowns(now);
  if (!ycPaused && companyCooldowns.size === 0) return new Set();
  return new Set(
    readJobListings()
      .listings.filter(
        (listing) => (ycPaused && isYcListing(listing)) || isCompanyOnCooldown(listing.company, companyCooldowns),
      )
      .map((listing) => listing.id),
  );
}

/**
 * Adamya sent this application back to the worker himself (approved its review, answered its
 * questions, asked for a redo) since it last stopped to wait for him. Retries of that run count too.
 */
function resumedByHand(application: Pick<JobApplicationRecord, 'resumeRequestedAt' | 'statusHistory'>): boolean {
  if (!application.resumeRequestedAt) return false;
  let lastWait: string | undefined;
  for (const entry of application.statusHistory) if (entry.status === 'awaiting-user-input') lastWait = entry.changedAt;
  return !lastWait || Date.parse(application.resumeRequestedAt) >= Date.parse(lastWait);
}

/**
 * What the worker may claim: isApplicationClaimable, and while Y Combinator is paused
 * (`ycPaused`, looked up once by the caller) or the listing's company is on cooldown
 * (`companyCooldowns`), none of those applications unless Adamya resumed it by hand.
 */
export function isClaimableByWorker(
  application: JobApplicationRecord,
  listing: Pick<JobListing, 'link' | 'source'> & { company?: string },
  now: Date,
  facts: CandidateFacts | undefined,
  ycPaused: boolean,
  companyCooldowns: ReadonlyMap<string, ActiveCompanyCooldown> = readActiveCompanyCooldowns(now),
): boolean {
  if (!isApplicationClaimable(application, now, facts)) return false;
  const paused = (ycPaused && isYcListing(listing)) || isCompanyOnCooldown(listing.company, companyCooldowns);
  return !paused || resumedByHand(application);
}

/** How a finished draft is held (see reviewHoldFor). */
export interface ReviewHold {
  notBefore: string | null;
  paused: boolean;
  /** The Y Combinator pause holds it with no time. */
  ycPaused?: true;
  /** An open-ended company cooldown holds it with no time. */
  companyCooldown?: { company: string; reason?: string };
}

/**
 * How a finished draft of this listing is held, from review-holds.json. `{ "yc": "2026-12-07T02:00:00.000Z" }`
 * holds every Y Combinator draft finished before then until then (only the time a new draft may
 * send itself moves; a time already past, or no file, is the usual one day). `{ "ycPaused": true }`
 * holds YC drafts with no time at all (see isYcPaused). Active `companyCooldowns` hold that
 * company's drafts until the cooldown lifts (or indefinitely when `until` is null). An indefinite
 * hold says why: `ycPaused` for the YC pause, `companyCooldown` for a company's open-ended cooldown
 * (both when both apply).
 */
export function reviewHoldFor(listingId: string, now = new Date()): ReviewHold {
  const holds = readReviewHolds();
  const ycUntil = typeof holds.yc === 'string' && !Number.isNaN(Date.parse(holds.yc)) ? holds.yc : null;
  const ycPaused = holds.ycPaused === true;
  const companyCooldowns = readActiveCompanyCooldowns(now);
  if (!ycUntil && !ycPaused && companyCooldowns.size === 0) return { notBefore: null, paused: false };
  try {
    const listing = readJobListings().listings.find((entry) => entry.id === listingId);
    if (!listing) return { notBefore: null, paused: false };
    const hold: ReviewHold = { notBefore: null, paused: false };
    if (isYcListing(listing)) {
      if (ycUntil) hold.notBefore = ycUntil;
      if (ycPaused) {
        hold.paused = true;
        hold.ycPaused = true;
      }
    }
    const cooldown = companyCooldowns.get(normalizeCompanyCooldownKey(listing.company));
    if (cooldown) {
      if (cooldown.until === null) {
        hold.paused = true;
        hold.companyCooldown = { company: cooldown.company, ...(cooldown.reason ? { reason: cooldown.reason } : {}) };
      } else if (!hold.notBefore || Date.parse(cooldown.until) > Date.parse(hold.notBefore)) {
        hold.notBefore = cooldown.until;
      }
    }
    return hold;
  } catch {
    return { notBefore: null, paused: false };
  }
}

/**
 * Park a fully drafted application until its auto-answers are reviewed or the
 * review deadline passes. Returns the deadline when the hold was placed. With
 * `paused` (a paused Y Combinator posting) the hold has no deadline: it waits for
 * Adamya's review, and the return is null even though the hold was placed.
 */
export function holdApplicationForReview(
  store: JobApplicationsStoreData,
  application: JobApplicationRecord,
  now: string,
  notBefore: string | null = null,
  paused = false,
): string | null {
  if (
    application.questions.some((question) => question.resolution === 'pending') ||
    !hasPendingReviewItems(store, application.listingId)
  ) {
    return null;
  }
  if (paused) {
    // No time to send itself, not even one stamped before the pause.
    delete application.autoSubmitEligibleAt;
  } else {
    if (!application.autoSubmitEligibleAt) {
      application.autoSubmitEligibleAt = new Date(
        Math.max(Date.parse(now) + JOB_APPLICATION_REVIEW_WINDOW_MS, (notBefore && Date.parse(notBefore)) || 0),
      ).toISOString();
    }
    if (Date.parse(application.autoSubmitEligibleAt) <= Date.parse(now)
      && !application.questions.some((question) => needsExplicitReview(question, store.candidateFacts))) {
      return null;
    }
  }
  application.reviewHoldSince = now;
  setApplicationStatus(application, 'awaiting-user-input', now);
  releaseApplicationLease(application);
  return application.autoSubmitEligibleAt ?? null;
}

/** True while unreviewed auto-answers still block submission. */
export function isSubmissionBlockedByReview(
  store: JobApplicationsStoreData,
  application: JobApplicationRecord,
  now: Date,
): boolean {
  return Boolean(
    application.questions.some((question) => needsExplicitReview(question, store.candidateFacts)) ||
    (application.autoSubmitEligibleAt &&
      Date.parse(application.autoSubmitEligibleAt) > now.getTime() &&
      hasPendingReviewItems(store, application.listingId)),
  );
}

/**
 * Once every auto-answer of a held application is reviewed, hand it straight
 * back to the worker (same priority path as answering all questions).
 */
export function releaseReviewHoldIfComplete(
  store: JobApplicationsStoreData,
  listingId: string,
  now: string,
): boolean {
  const application = store.applications[listingId];
  if (
    !application ||
    !application.reviewHoldSince ||
    application.status !== 'awaiting-user-input' ||
    hasPendingReviewItems(store, listingId)
  ) {
    return false;
  }
  delete application.reviewHoldSince;
  if (application.questions.some((question) => question.resolution === 'pending')) {
    return false;
  }
  setApplicationStatus(application, 'in-progress', now);
  application.resumeRequestedAt = now;
  delete application.nextRetryAt;
  releaseApplicationLease(application);
  return true;
}

export function releaseApplicationLease(application: JobApplicationRecord): void {
  delete application.lease;
}

export function startApplicationScreenshotCapture(
  application: JobApplicationRecord,
  startedAt = new Date().toISOString(),
): { capture: JobApplicationScreenshotCapture; supersededCaptureId?: string } {
  const supersededCaptureId = application.incompleteScreenshotCapture?.id;
  const capture: JobApplicationScreenshotCapture = {
    id: randomUUID(),
    attemptCount: application.attemptCount,
    startedAt,
    screenshots: [],
  };
  application.incompleteScreenshotCapture = capture;
  application.updatedAt = startedAt;
  return { capture, supersededCaptureId };
}

export function completeApplicationScreenshotCapture(
  application: JobApplicationRecord,
  captureId: string,
  completedAt = new Date().toISOString(),
): { capture: JobApplicationScreenshotCapture; supersededCaptureId?: string } {
  const capture = application.incompleteScreenshotCapture;
  if (!capture || capture.id !== captureId) {
    throw new Error('Screenshot capture is missing or no longer current');
  }
  if (capture.attemptCount !== application.attemptCount) {
    throw new Error('Screenshot capture belongs to a stale application attempt');
  }
  validateCompleteScreenshotOrdering(capture);
  capture.screenshots.sort(
    (first, second) =>
      first.pageNumber - second.pageNumber || first.segmentNumber - second.segmentNumber,
  );
  capture.completedAt = completedAt;
  delete capture.failedAt;
  delete capture.error;
  const supersededCaptureId = application.screenshotCapture?.id;
  application.screenshotCapture = capture;
  delete application.incompleteScreenshotCapture;
  application.updatedAt = completedAt;
  return { capture, supersededCaptureId };
}

/**
 * The run stopped for something other than screenshots (questions, a blocker,
 * a retry): close its unfinished capture quietly, so it is never mistaken for
 * a capture failure.
 */
export function closeDanglingScreenshotCapture(
  application: JobApplicationRecord,
  reason: string,
  now: string,
): void {
  const capture = application.incompleteScreenshotCapture;
  if (!capture || capture.error) return;
  capture.failedAt = now;
  capture.error = reason;
}

// Blockers are things only a person can do. A field the worker could not fill is a question.
const FORM_FIELD_WORDING = /\b(?:fields?|dropdowns?|combo ?box(?:es)?|questions?|survey|select|choose)\b/i;
const HUMAN_ONLY_WORDING = /captcha|sign[ -]?in|log[ -]?in|verif|passkey|security key|account|password|2fa|one-time|code|limit/i;

/** Why a reported blocker is really unfilled form fields, or null when it is a genuine blocker. */
export function misfiledBlockerReason(prompt: string): string | null {
  if (!FORM_FIELD_WORDING.test(prompt) || HUMAN_ONLY_WORDING.test(prompt)) return null;
  return `"${prompt}" describes form fields, not something only Adamya can do. Record each unfilled field as its own text, single-select, multi-select or file question (open a dropdown to read its options; if they stay unreadable, use a text question and say so in helpText).`;
}

/**
 * Answers a pending question with what Adamya already confirmed for the same
 * question elsewhere. An exact match (same prompt, kind and choices) is his
 * answer; a text field matched on prompt alone (name, email, LinkedIn) is too,
 * unless it decides eligibility. Long-form answers, answers he gave for one
 * specific job (scope "context") and graduation answers older than his
 * January 2027 correction never count.
 */
export function answerFromBank(
  question: JobApplicationQuestion,
  bank: JobApplicationAnswerBankEntry[],
  now: string,
): boolean {
  if (
    question.resolution !== 'pending' ||
    question.kind === 'file' ||
    question.kind === 'action' ||
    question.redoRequest
  ) {
    return false;
  }
  // Long-form answers ("Why us?") are written for one employer.
  if (question.multiline) return false;
  const match = findAnswerBankMatch(question, bank);
  if (!match?.usable || match.scope !== 'general') return false;
  const safe = match.tier === 'exact' || (question.kind === 'text' && !isEligibilityQuestion(question));
  if (!safe || hasStaleGraduationContext({ prompt: question.prompt, answer: match.answer })) return false;
  question.answer = match.answer;
  question.resolution = 'answered';
  question.answeredAt = now;
  question.fromAnswerBank = true;
  delete question.suggestion;
  return true;
}

const TRANSCRIPT_WORDING = /\btranscripts?\b/i;
const GRADUATE_WORDING = /\b(?:graduate|grad school|master['’]?s|m\.?s\.?|ph\.?d|doctoral)\b/i;
const UNDERGRADUATE_WORDING = /\b(?:undergraduate|undergrad|bachelor['’]?s|b\.?s\.?)\b/i;

/**
 * Which standing document a file question asks for. A transcript upload is his undergraduate
 * transcript unless the field is for graduate studies only ("Graduate Transcript"), which he has none of.
 */
export function standingDocumentFor(
  question: Pick<JobApplicationQuestion, 'kind' | 'prompt'>,
): 'transcript' | 'graduate-transcript' | null {
  if (question.kind !== 'file' || !TRANSCRIPT_WORDING.test(question.prompt)) return null;
  return GRADUATE_WORDING.test(question.prompt) && !UNDERGRADUATE_WORDING.test(question.prompt)
    ? 'graduate-transcript'
    : 'transcript';
}

/**
 * Answers a pending upload from a standing document: a transcript field gets the saved transcript,
 * and an optional graduate-transcript field is skipped (he is an undergraduate). A required
 * graduate transcript is left for him.
 */
export function answerFromDocuments(
  question: JobApplicationQuestion,
  documents: JobApplicationDocuments,
  now: string,
): boolean {
  if (question.resolution !== 'pending') return false;
  const wanted = standingDocumentFor(question);
  if (wanted === 'graduate-transcript' && !question.required) {
    question.resolution = 'skipped';
    question.answeredAt = now;
    delete question.answer;
    return true;
  }
  const document = wanted === 'transcript' ? documents.transcript : undefined;
  if (!document || !applicationFileExists(document.answer)) return false;
  question.answer = document.answer;
  question.resolution = 'answered';
  question.answeredAt = now;
  question.fromAnswerBank = true;
  return true;
}

/**
 * An optional cover letter, as an upload or a text box, is left out rather than asked for
 * (Adamya, 2026-11-18). A required one still waits for him.
 */
export function skipOptionalCoverLetter(question: JobApplicationQuestion, now: string): boolean {
  if (
    question.resolution !== 'pending' ||
    question.required ||
    (question.kind !== 'file' && question.kind !== 'text') ||
    !/\bcover letter\b/i.test(question.prompt)
  ) {
    return false;
  }
  question.resolution = 'skipped';
  question.answeredAt = now;
  delete question.answer;
  delete question.suggestion;
  return true;
}

/** Everything the Journal settles without asking: confirmed answers, standing documents, optional cover letters. */
export function answerFromMemory(
  question: JobApplicationQuestion,
  store: Pick<JobApplicationsStoreData, 'answerBank' | 'documents'>,
  now: string,
): boolean {
  return (
    answerFromBank(question, store.answerBank, now) ||
    answerFromDocuments(question, store.documents, now) ||
    skipOptionalCoverLetter(question, now)
  );
}

/**
 * Applications waiting only on questions the answer bank now settles go back
 * to the worker. Runs after Adamya saves answers (one answer can unblock many
 * applications) and on the periodic reconcile. A paused Y Combinator application
 * is left as it is; the reconcile after the pause lifts releases it.
 */
export function releaseApplicationsAnsweredByBank(store: JobApplicationsStoreData, now: string): string[] {
  const released: string[] = [];
  let paused: Set<string> | undefined;
  for (const application of Object.values(store.applications)) {
    if (application.status !== 'awaiting-user-input' || application.lease || application.reviewHoldSince) continue;
    paused ??= pausedListingIds(new Date(now));
    if (paused.has(application.listingId)) continue;
    const filled = application.questions.filter((question) => answerFromMemory(question, store, now));
    if (filled.length === 0) continue;
    application.updatedAt = now;
    if (application.questions.some((question) => question.resolution === 'pending')) continue;
    setApplicationStatus(application, 'in-progress', now);
    application.resumeRequestedAt = now;
    delete application.nextRetryAt;
    released.push(application.listingId);
  }
  return released;
}

export function failApplicationScreenshotCapture(
  application: JobApplicationRecord,
  captureId: string,
  error: string,
  failedAt = new Date().toISOString(),
): JobApplicationScreenshotCapture {
  const capture = application.incompleteScreenshotCapture;
  if (!capture || capture.id !== captureId) {
    throw new Error('Screenshot capture is missing or no longer current');
  }
  capture.failedAt = failedAt;
  capture.error = error;
  application.updatedAt = failedAt;
  return capture;
}

export function hasCurrentCompleteScreenshotCapture(application: JobApplicationRecord): boolean {
  return Boolean(
    application.screenshotCapture?.completedAt &&
    application.screenshotCapture.attemptCount === application.attemptCount &&
    application.screenshotCapture.screenshots.length > 0,
  );
}

export function getApplicationScreenshotFilePath(captureId: string, screenshotId: string): string {
  if (!OPAQUE_ID_PATTERN.test(captureId) || !OPAQUE_ID_PATTERN.test(screenshotId)) {
    throw new Error('Invalid screenshot identifier');
  }
  return path.join(SCREENSHOTS_DIR, captureId, `${screenshotId}.png`);
}

export function getQuestionScreenshotFilePath(screenshotId: string): string {
  if (!OPAQUE_ID_PATTERN.test(screenshotId)) {
    throw new Error('Invalid screenshot identifier');
  }
  return path.join(SCREENSHOTS_DIR, 'question-answers', `${screenshotId}.png`);
}

export function deleteQuestionScreenshotFile(screenshotId: string | undefined): void {
  if (!screenshotId || !OPAQUE_ID_PATTERN.test(screenshotId)) return;
  try {
    fs.rmSync(getQuestionScreenshotFilePath(screenshotId), { force: true });
  } catch (error) {
    console.error(`Unable to remove superseded question screenshot ${screenshotId}:`, error);
  }
}

export function deleteApplicationScreenshotCaptureFiles(captureId: string | undefined): void {
  if (!captureId || !OPAQUE_ID_PATTERN.test(captureId)) return;
  try {
    fs.rmSync(path.join(SCREENSHOTS_DIR, captureId), { recursive: true, force: true });
  } catch (error) {
    console.error(`Unable to remove superseded screenshot capture ${captureId}:`, error);
  }
}

export function isPng(buffer: Buffer): boolean {
  return (
    buffer.length >= 45 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    buffer.subarray(12, 16).toString('ascii') === 'IHDR' &&
    buffer.readUInt32BE(16) > 0 &&
    buffer.readUInt32BE(20) > 0 &&
    buffer.subarray(buffer.length - 8, buffer.length - 4).toString('ascii') === 'IEND'
  );
}

export function createApplicationScreenshotId(): string {
  return randomUUID();
}

/** Reads IHDR dimensions; callers must have validated the buffer with isPng first. */
export function getPngDimensions(bytes: Buffer): { width: number; height: number } {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// ============ User-uploaded answer files (kind: "file" questions) ============

export const JOB_APPLICATION_FILE_MAX_BYTES = 25 * 1024 * 1024;

const SAFE_FILE_NAME_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const FILE_ANSWER_PATTERN =
  /^file:([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([A-Za-z0-9._-]{1,100})$/i;

export const JOB_APPLICATION_FILE_EXTENSIONS: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function sanitizeUploadFileName(name: string): string {
  const base = path.basename(name).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '');
  const capped = base.slice(0, 100);
  return capped.length > 0 ? capped : 'upload';
}

export function getApplicationFilePath(uploadId: string, fileName: string): string {
  if (!OPAQUE_ID_PATTERN.test(uploadId) || !SAFE_FILE_NAME_PATTERN.test(fileName)) {
    throw new Error('Invalid file identifier');
  }
  return path.join(APPLICATION_FILES_DIR, uploadId, fileName);
}

export function buildFileAnswer(uploadId: string, fileName: string): string {
  return `file:${uploadId}/${fileName}`;
}

export function parseFileAnswer(
  answer: unknown,
): { uploadId: string; fileName: string } | null {
  if (typeof answer !== 'string') return null;
  const match = FILE_ANSWER_PATTERN.exec(answer);
  return match ? { uploadId: match[1], fileName: match[2] } : null;
}

export function applicationFileExists(answer: unknown): boolean {
  const parsed = parseFileAnswer(answer);
  if (!parsed) return false;
  try {
    return fs.existsSync(getApplicationFilePath(parsed.uploadId, parsed.fileName));
  } catch {
    return false;
  }
}

export function isPdf(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

export function isJpeg(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

export function isZipBased(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

/** Validates that the file's magic bytes agree with its extension. */
export function validateUploadBytes(fileName: string, bytes: Buffer): boolean {
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.pdf':
      return isPdf(bytes);
    case '.png':
      return isPng(bytes);
    case '.jpg':
    case '.jpeg':
      return isJpeg(bytes);
    case '.docx':
      return isZipBased(bytes);
    default:
      return false;
  }
}

export function materializeJobApplication(
  store: JobApplicationsStoreData,
  listingId: string,
): JobApplicationRecord {
  const existing = store.applications[listingId];
  if (existing) return existing;
  const listing = readJobListings().listings.find((candidate) => candidate.id === listingId);
  if (!listing || listing.status === 'archived') {
    throw new Error('Job application not found');
  }
  const application = createVirtualApplication(listing);
  store.applications[listingId] = application;
  return application;
}

export function createApplicationQuestionId(params: {
  prompt: string;
  kind: JobApplicationQuestionKind;
  pageUrl?: string;
  options?: Array<{ value: string; label: string }>;
}): string {
  const input = [
    normalizePrompt(params.prompt),
    params.kind,
    normalizePageUrl(params.pageUrl),
    optionsFingerprint(params.options),
  ].join('|');
  return createHash('sha256').update(input).digest('hex').slice(0, 24);
}

export function normalizePrompt(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '');
}

export function optionsFingerprint(
  options?: Array<{ value: string; label: string }>,
): string | undefined {
  if (!options?.length) {
    return undefined;
  }
  return createHash('sha256')
    .update(
      options
        .map(
          (option) => `${option.value.trim().toLowerCase()}:${option.label.trim().toLowerCase()}`,
        )
        .sort()
        .join('|'),
    )
    .digest('hex')
    .slice(0, 16);
}

/**
 * Finds the best saved answer for a question. Tiered: an exact
 * (normalizedPrompt, kind, optionsFingerprint) match wins; otherwise a
 * (normalizedPrompt, kind) match ignoring options. Select-kind matches at the
 * relaxed tier are only "usable" when every stored value appears among the new
 * question's options — otherwise the match is reference-only.
 *
 * General answers come first. Without one, the answer given for another job
 * (scope "context") is offered as a hint: the same company's first, then the
 * most recent.
 */
export function findAnswerBankMatch(
  question: JobApplicationQuestion,
  bank: JobApplicationAnswerBankEntry[],
  company?: string,
): JobApplicationAnswerBankMatch | null {
  const normalizedPrompt = normalizePrompt(question.prompt);
  const fingerprint = optionsFingerprint(question.options);
  const companyKey = company ? normalizeCompanyName(company) : undefined;
  const rank = (entry: JobApplicationAnswerBankEntry): number =>
    (entry.scope === 'general' ? 0 : companyKey && entry.context && normalizeCompanyName(entry.context.company) === companyKey ? 2 : 4) +
    (entry.optionsFingerprint === fingerprint ? 0 : 1);
  let best: { entry: JobApplicationAnswerBankEntry; rank: number } | null = null;
  for (const entry of bank) {
    if (entry.normalizedPrompt !== normalizedPrompt || entry.kind !== question.kind) {
      continue;
    }
    const entryRank = rank(entry);
    if (!best || entryRank < best.rank || (entryRank === best.rank && entry.confirmedAt > best.entry.confirmedAt)) {
      best = { entry, rank: entryRank };
    }
  }
  if (!best) {
    return null;
  }
  const tier = best.rank % 2 === 0 ? 'exact' : 'kind';

  let usable = true;
  if (question.kind === 'file') {
    // A saved file answer is only offerable while the file still exists.
    usable = applicationFileExists(best.entry.answer);
  } else if (
    tier === 'kind' &&
    (question.kind === 'single-select' || question.kind === 'multi-select')
  ) {
    const optionValues = new Set(
      (question.options ?? []).flatMap((option) => [
        option.value.trim().toLowerCase(),
        option.label.trim().toLowerCase(),
      ]),
    );
    const answers = Array.isArray(best.entry.answer) ? best.entry.answer : [best.entry.answer];
    usable = answers.every((answer) => optionValues.has(answer.trim().toLowerCase()));
  }

  return {
    entryId: best.entry.id,
    answer: best.entry.answer,
    prompt: best.entry.prompt,
    tier,
    usable,
    scope: best.entry.scope,
    ...(best.entry.context ? { context: best.entry.context } : {}),
  };
}

export function listingContext(listing: JobListing | undefined): JobApplicationAnswerContext | undefined {
  if (!listing?.company) return undefined;
  return { company: listing.company, ...(listing.positionTitle ? { role: listing.positionTitle } : {}) };
}

export function readListingContext(listingId: string): JobApplicationAnswerContext | undefined {
  return listingContext(readJobListings().listings.find((listing) => listing.id === listingId));
}

/**
 * The scope a confirmed answer is saved with: Adamya's explicit choice, else
 * the one he last chose for the same question, else the Journal's default
 * ("how did you hear", "why us" and answers naming the company depend on the job).
 */
export function resolveAnswerScope(
  bank: JobApplicationAnswerBankEntry[],
  question: Pick<JobApplicationQuestion, 'prompt' | 'kind'>,
  answer: JobApplicationAnswer,
  context: JobApplicationAnswerContext | undefined,
  explicit?: JobApplicationAnswerScope,
): { scope: JobApplicationAnswerScope; scopeSetBy?: 'adamya' } {
  if (explicit) return { scope: explicit, scopeSetBy: 'adamya' };
  const normalizedPrompt = normalizePrompt(question.prompt);
  const chosen = bank
    .filter((entry) => entry.scopeSetBy === 'adamya' && entry.normalizedPrompt === normalizedPrompt && entry.kind === question.kind)
    .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt))[0];
  if (chosen) return { scope: chosen.scope, scopeSetBy: 'adamya' };
  return { scope: defaultAnswerScope({ prompt: question.prompt, answer, company: context?.company }) };
}

function sameCompany(a?: JobApplicationAnswerContext, b?: JobApplicationAnswerContext): boolean {
  return Boolean(a && b && normalizeCompanyName(a.company) === normalizeCompanyName(b.company));
}

/**
 * Moves a saved answer to the other scope. One general answer per question:
 * making this one general turns any other general answer to the same question
 * into the context answer it was for that job.
 */
export function setAnswerScope(
  store: JobApplicationsStoreData,
  id: string,
  scope: JobApplicationAnswerScope,
): JobApplicationAnswerBankEntry | null {
  const entry = store.answerBank.find((candidate) => candidate.id === id);
  if (!entry) return null;
  entry.scope = scope;
  entry.scopeSetBy = 'adamya';
  if (scope === 'general') {
    for (const other of store.answerBank) {
      if (other !== entry && other.scope === 'general' && other.normalizedPrompt === entry.normalizedPrompt &&
        other.kind === entry.kind && other.optionsFingerprint === entry.optionsFingerprint) {
        other.scope = 'context';
      }
    }
  }
  return entry;
}

/**
 * Saves a confirmed answer. A general answer replaces the general answer to
 * the same question; a context answer is kept per company, so "How did you
 * hear about us?" can hold one answer for Notion and another for Stripe.
 */
export function upsertConfirmedAnswer(params: {
  store: JobApplicationsStoreData;
  listingId: string;
  question: JobApplicationQuestion;
  answer: JobApplicationAnswer;
  confirmedAt: string;
  /** The job it was given for; defaults to the listing's company and role. */
  context?: JobApplicationAnswerContext;
  /** Adamya's choice; otherwise resolveAnswerScope decides. */
  scope?: JobApplicationAnswerScope;
}): JobApplicationAnswerBankEntry {
  const normalizedPrompt = normalizePrompt(params.question.prompt);
  const fingerprint = optionsFingerprint(params.question.options);
  const context = params.context ?? readListingContext(params.listingId);
  const { scope, scopeSetBy } = resolveAnswerScope(params.store.answerBank, params.question, params.answer, context, params.scope);
  const sameQuestion = (entry: JobApplicationAnswerBankEntry) =>
    entry.normalizedPrompt === normalizedPrompt &&
    entry.kind === params.question.kind &&
    entry.optionsFingerprint === fingerprint;
  const existing = params.store.answerBank.find((entry) => sameQuestion(entry) && entry.scope === scope &&
    (scope === 'general' || sameCompany(entry.context, context)));
  // This job's answer saved under the other scope is superseded by this one.
  params.store.answerBank = params.store.answerBank.filter((entry) =>
    entry === existing || !sameQuestion(entry) || entry.scope === scope || !sameCompany(entry.context, context));
  const entry: JobApplicationAnswerBankEntry = {
    id: existing?.id ?? randomUUID(),
    normalizedPrompt,
    prompt: params.question.prompt,
    kind: params.question.kind,
    ...(fingerprint ? { optionsFingerprint: fingerprint } : {}),
    answer: params.answer,
    confirmedAt: params.confirmedAt,
    sourceListingId: params.listingId,
    scope,
    ...(scopeSetBy ? { scopeSetBy } : {}),
    ...(context ? { context } : {}),
  };
  if (existing) {
    delete existing.scopeSetBy;
    delete existing.context;
    Object.assign(existing, entry);
    return existing;
  }
  params.store.answerBank.push(entry);
  return entry;
}

export function createActionQuestion(params: {
  prompt: string;
  helpText?: string;
  pageUrl?: string;
  required?: boolean;
  now?: string;
}): JobApplicationQuestion {
  const now = params.now ?? new Date().toISOString();
  return {
    id: createApplicationQuestionId({
      prompt: params.prompt,
      kind: 'action',
      pageUrl: params.pageUrl,
    }),
    prompt: params.prompt,
    kind: 'action',
    required: params.required ?? true,
    ...(params.helpText ? { helpText: params.helpText } : {}),
    ...(params.pageUrl ? { pageUrl: params.pageUrl } : {}),
    resolution: 'pending',
    discoveredAt: now,
  };
}

/**
 * Which "do this yourself" step an action question is: confirming a Submit
 * (its prompt is load-bearing for the modal), or whatever else stopped the worker.
 */
function actionFamily(question: JobApplicationQuestion): string {
  return question.prompt === SUBMISSION_CONFIRM_PROMPT ? 'confirm-submission' : 'blocker';
}

function isPendingAction(question: JobApplicationQuestion): boolean {
  return question.kind === 'action' && question.resolution === 'pending';
}

/** `latest` as the surviving copy of a blocker also reported as `other`. */
function repeatOf(latest: JobApplicationQuestion, other: JobApplicationQuestion): JobApplicationQuestion {
  const firsts = [latest, other].map((question) => question.firstDiscoveredAt ?? question.discoveredAt).sort();
  return {
    ...latest,
    occurrences: (latest.occurrences ?? 1) + (other.occurrences ?? 1),
    firstDiscoveredAt: firsts[0],
  };
}

/**
 * At most one pending blocker per family. The worker words each report
 * afresh and blocker pages carry one-time URLs, so ids alone never matched:
 * a retry loop once stacked 69 copies of one LinkedIn sign-in. The newest
 * report wins, counting how often it happened.
 */
export function collapseRepeatedActionQuestions(
  questions: JobApplicationQuestion[],
): JobApplicationQuestion[] {
  const newest = new Map<string, JobApplicationQuestion>();
  for (const question of questions) {
    if (!isPendingAction(question)) continue;
    const family = actionFamily(question);
    const kept = newest.get(family);
    if (!kept) {
      newest.set(family, question);
    } else if (question.discoveredAt > kept.discoveredAt) {
      newest.set(family, repeatOf(question, kept));
    } else {
      newest.set(family, repeatOf(kept, question));
    }
  }
  const emitted = new Set<string>();
  return questions.flatMap((question) => {
    if (!isPendingAction(question)) return [question];
    const family = actionFamily(question);
    if (emitted.has(family)) return [];
    emitted.add(family);
    return [newest.get(family)!];
  });
}

export function mergeApplicationQuestions(
  current: JobApplicationQuestion[],
  reported: JobApplicationQuestion[],
): JobApplicationQuestion[] {
  const currentById = new Map(current.map((question) => [question.id, question]));
  // A blocker reported again updates the one already waiting, under its id.
  const waiting = new Map(current.filter(isPendingAction).map((question) => [actionFamily(question), question]));
  const incoming = reported.map((question) => {
    if (question.kind !== 'action') return question;
    const earlier = currentById.get(question.id)?.resolution === 'pending'
      ? currentById.get(question.id)!
      : waiting.get(actionFamily(question));
    if (!earlier || !isPendingAction(earlier)) return question;
    waiting.delete(actionFamily(earlier));
    return { ...repeatOf(question, earlier), id: earlier.id };
  });
  const merged = incoming.map((question) => {
    const existing = currentById.get(question.id);
    if (!existing) {
      return question;
    }
    // Classification survives rediscovery; source evidence must be supplied afresh.
    question = { ...question, employmentDateField: question.employmentDateField ?? existing.employmentDateField };
    if (existing.resolution !== 'pending' && question.kind === 'action' && question.resolution === 'pending') {
      // The same blocker again after Adamya dealt with it once. Ids are a hash of the prompt and
      // page, so without this the new report came back already answered: the application waited
      // on him with nothing to answer.
      return {
        ...question,
        occurrences: (existing.occurrences ?? 1) + 1,
        firstDiscoveredAt: existing.firstDiscoveredAt ?? existing.discoveredAt,
      };
    }
    if (existing.resolution !== 'pending') {
      return {
        ...question,
        answer: existing.answer,
        resolution: existing.resolution,
        answeredAt: existing.answeredAt,
        generatedAnswer: existing.generatedAnswer,
        eligibilityReviewedAnswer: existing.eligibilityReviewedAnswer,
        ...(existing.redoRequest ? { redoRequest: existing.redoRequest } : {}),
        ...(existing.answerScreenshot ? { answerScreenshot: existing.answerScreenshot } : {}),
      };
    }
    if (existing.redoRequest) {
      // A redo is answered only through record-auto-answers, which queues the
      // new draft for review; rediscovery must not resolve it some other way.
      const { answer: _answer, suggestion: _suggestion, ...rest } = question;
      void _answer; void _suggestion;
      return {
        ...rest,
        resolution: 'pending' as const,
        redoRequest: existing.redoRequest,
        ...(existing.answerScreenshot ? { answerScreenshot: existing.answerScreenshot } : {}),
      };
    }
    return {
      ...question,
      ...(existing.answer !== undefined ? { answer: existing.answer } : {}),
      ...(existing.answerScreenshot ? { answerScreenshot: existing.answerScreenshot } : {}),
    };
  });
  const incomingIds = new Set(incoming.map((question) => question.id));
  return [...merged, ...current.filter((question) => !incomingIds.has(question.id))];
}

function normalizeReviewItem(value: unknown): JobApplicationReviewItem[] {
  if (!isRecord(value)) return [];
  const answerUsed = normalizeAnswer(value.answerUsed);
  const status = value.status;
  const confidence = value.confidence;
  const item: JobApplicationReviewItem = {
    id: normalizeString(value.id),
    listingId: normalizeString(value.listingId),
    questionId: normalizeString(value.questionId),
    question: normalizeString(value.question),
    answerUsed: answerUsed ?? '',
    clarificationPrompt: normalizeString(value.clarificationPrompt),
    confidence: typeof confidence === 'number' ? confidence : -1,
    company: normalizeString(value.company),
    role: normalizeString(value.role),
    createdAt: normalizeString(value.createdAt),
    status:
      status === 'confirmed' || status === 'corrected' || status === 'left-blank' || status === 'redo-requested'
        || status === 'dismissed' ? status : 'pending',
  };
  if (
    !item.id || !item.listingId || !item.questionId || !item.question ||
    answerUsed === undefined || !item.clarificationPrompt || !item.company || !item.role ||
    !item.createdAt || item.confidence < 0 || item.confidence > 1
  ) return [];
  if (normalizeString(value.submittedAt)) item.submittedAt = normalizeString(value.submittedAt);
  if (normalizeString(value.resolvedAt)) item.resolvedAt = normalizeString(value.resolvedAt);
  const correctedAnswer = normalizeAnswer(value.correctedAnswer);
  if (correctedAnswer !== undefined) item.correctedAnswer = correctedAnswer;
  if (normalizeString(value.redoInstructions)) item.redoInstructions = normalizeString(value.redoInstructions);
  if (isRecord(value.redoneFrom)) {
    const instructions = normalizeString(value.redoneFrom.instructions);
    const previousAnswer = normalizeAnswer(value.redoneFrom.previousAnswer);
    if (instructions && previousAnswer !== undefined) item.redoneFrom = { instructions, previousAnswer };
  }
  return [item];
}

export function updateJobListingLeadStatus(
  listingId: string,
  status: 'applied' | 'archived',
): void {
  const data = readJobListings();
  const listing = data.listings.find((candidate) => candidate.id === listingId);
  if (!listing || listing.status === status) return;
  const now = new Date().toISOString();
  listing.status = status;
  listing.updatedAt = now;
  listing.statusHistory = [...listing.statusHistory, { status, changedAt: now }];
  writeJobListings(data);
}

/** Marks an application submitted on evidence other than the worker's own confirmation page. */
export function markApplicationSubmitted(
  application: JobApplicationRecord,
  evidence: JobApplicationSubmissionEvidence,
  now: string,
  submittedAt = now,
): void {
  setApplicationStatus(application, 'submitted', now);
  application.submittedAt = submittedAt;
  application.submissionEvidence = evidence;
  captureSubmissionSnapshot(application, true);
  const targetStatus = application.simplifySync?.targetStatus;
  application.simplifySync = {
    status: 'pending',
    attemptCount: application.simplifySync?.attemptCount ?? 0,
    updatedAt: now,
    // An employer email may already have said where the new card belongs.
    ...(targetStatus ? { targetStatus } : {}),
  };
  delete application.resumeRequestedAt;
  releaseApplicationLease(application);
  updateJobListingLeadStatus(application.listingId, 'applied');
}

export { isAwaitingSubmissionConfirmation };

/**
 * A Simplify card is only moved once the application is known to have gone in. An employer email
 * can record a stage while a Submit click is still unconfirmed; the move waits for the answer.
 */
export function isTrackerMoveClaimable(application: JobApplicationRecord, now: Date): boolean {
  return isSimplifySyncClaimable(application.simplifySync, now) && !isAwaitingSubmissionConfirmation(application);
}

/** Clock skew between the Submit click and the employer's mail server. */
const SUBMISSION_EMAIL_SLACK_MS = 10 * 60_000;

/**
 * Any employer email that arrived after the Submit click (an acknowledgement,
 * an assessment, even a rejection) proves the application reached them, so it
 * answers "was this submitted?" without asking Adamya. A live run is left to
 * report its own outcome.
 */
export function confirmSubmissionFromEmployerEmail(
  application: JobApplicationRecord,
  now: string,
): boolean {
  if (!isAwaitingSubmissionConfirmation(application)) return false;
  if (application.lease && Date.parse(application.lease.expiresAt) > Date.parse(now)) return false;
  const attemptedAt = Date.parse(application.submissionAttemptedAt!);
  const email = (application.employerUpdates ?? [])
    .filter(
      (update) =>
        update.source === 'email' &&
        Date.parse(update.receivedAt) >= attemptedAt - SUBMISSION_EMAIL_SLACK_MS,
    )
    .sort((first, second) => first.receivedAt.localeCompare(second.receivedAt))[0];
  if (!email) return false;
  for (const question of application.questions) {
    if (question.prompt === SUBMISSION_CONFIRM_PROMPT && question.resolution === 'pending') {
      question.answer = 'submitted';
      question.resolution = 'auto-resolved';
      question.answeredAt = now;
    }
  }
  markApplicationSubmitted(
    application,
    {
      message: `Confirmed by an employer email after Submit: “${email.subject || email.summary || 'employer reply'}” (${email.receivedAt.slice(0, 10)})`,
    },
    now,
    application.submissionAttemptedAt,
  );
  return true;
}

function resolveApplicationForListing(
  listing: JobListing,
  store: JobApplicationsStoreData,
): JobApplicationRecord | null {
  const existing = store.applications[listing.id];
  if (listing.status === 'archived') {
    // An archived posting shows its application only when it was closed, or when the employer wrote back with
    // more than a receipt: a reply to an application that was set aside still has to reach the board.
    const heardBack = ['assessment', 'interview', 'offer', 'rejected'].includes(existing?.employerStage ?? '');
    return existing?.status === 'closed' || heardBack ? existing! : null;
  }
  if (existing) {
    return existing;
  }
  if (listing.status === 'saved' || listing.status === 'starred' || listing.status === 'applied') {
    return createVirtualApplication(listing);
  }
  return null;
}

function createVirtualApplication(listing: JobListing): JobApplicationRecord {
  const createdAt = listing.savedAt || listing.createdAt || new Date().toISOString();
  const status: JobApplicationStatus = listing.status === 'applied' ? 'submitted' : 'unstarted';
  return {
    listingId: listing.id,
    status,
    resumeVariant: chooseResumeVariant(listing),
    attemptCount: 0,
    statusHistory: status === 'submitted' ? [{ status, changedAt: listing.updatedAt }] : [],
    questions: [],
    ...(status === 'submitted' ? { submittedAt: listing.updatedAt } : {}),
    createdAt,
    updatedAt: listing.updatedAt || createdAt,
  };
}

function chooseResumeVariant(listing: JobListing): 'swe' | 'mle' {
  const text = `${listing.positionTitle} ${listing.notes}`.toLowerCase();
  const mlePattern =
    /\b(machine learning|ml engineer|artificial intelligence|ai engineer|data scien|deep learning|llm|nlp|natural language|computer vision|research engineer|research scientist|modeling)\b/;
  return mlePattern.test(text) ? 'mle' : 'swe';
}

export function isApplicationClaimable(application: JobApplicationRecord, now: Date, facts?: CandidateFacts): boolean {
  if (
    application.status === 'submitted' ||
    application.status === 'closed'
  ) {
    return false;
  }
  if (application.questions.some((question) => needsExplicitReview(question, facts))) return false;
  if (
    application.status === 'awaiting-user-input' &&
    (!application.autoCompleteEligibleAt ||
      Date.parse(application.autoCompleteEligibleAt) > now.getTime())
  ) {
    return false;
  }
  const pendingQuestions = application.questions.filter(
    (question) => question.resolution === 'pending',
  );
  if (
    application.status === 'awaiting-user-input' &&
    application.reviewHoldSince &&
    pendingQuestions.length === 0
  ) {
    // Review hold: drafted answers wait for review until the deadline passes.
    // (Finishing the review releases the hold in the reviews route.)
    if (
      !application.autoSubmitEligibleAt ||
      Date.parse(application.autoSubmitEligibleAt) > now.getTime()
    ) {
      return false;
    }
  } else if (application.status === 'awaiting-user-input') {
    const pending = pendingQuestions;
    if (
      pending.length === 0 ||
      pending.some((question) => question.kind === 'file' || question.kind === 'action')
    ) return false;
  }
  if (application.lease && Date.parse(application.lease.expiresAt) > now.getTime()) {
    return false;
  }
  if (application.nextRetryAt && Date.parse(application.nextRetryAt) > now.getTime()) {
    return false;
  }
  if (application.submissionAttemptedAt && !application.submittedAt) {
    return false;
  }
  return true;
}

export function validateAutoAnswer(question: JobApplicationQuestion, answer: string | string[]): void {
  if (question.kind === 'file' || question.kind === 'action') {
    throw new Error(`Question requires an external action and cannot be auto-resolved: ${question.prompt}`);
  }
  const values = Array.isArray(answer) ? answer : [answer];
  if (values.length === 0 || values.some((value) => !value.trim())) {
    throw new Error(`Auto-answer is empty: ${question.prompt}`);
  }
  if (values.some((value) => /\b(as an ai|i cannot|i don't have access|meta[- ]?commentary)\b/i.test(value))) {
    throw new Error(`Auto-answer contains meta-commentary: ${question.prompt}`);
  }
  if (question.kind === 'text') {
    const maxLength = Number(question.helpText?.match(/(?:max(?:imum)?|limit)\D{0,8}(\d+)/i)?.[1]);
    if (Number.isFinite(maxLength) && values.join(', ').length > maxLength) {
      throw new Error(`Auto-answer exceeds the form length limit: ${question.prompt}`);
    }
    return;
  }
  const allowed = new Set(
    (question.options ?? []).flatMap((option) => [option.value, option.label]),
  );
  if (values.some((value) => !allowed.has(value))) {
    throw new Error(`Auto-answer is not a live form option: ${question.prompt}`);
  }
  if (question.kind === 'single-select' && values.length !== 1) {
    throw new Error(`Single-select question received multiple answers: ${question.prompt}`);
  }
}

export function buildGoogleDocAutoAnswerEntry(params: {
  question: string; company: string; role: string; answer: JobApplicationAnswer;
}): string {
  const answer = Array.isArray(params.answer) ? params.answer.join(', ') : params.answer;
  return `openclaw - ${params.question.trim()} (${params.company.trim()} — ${params.role.trim()}) ${answer.trim()}`;
}

export function googleDocContainsExactEntry(documentText: string, entry: string): boolean {
  return documentText.split(/\r?\n/).some((line) => line.trim() === entry.trim());
}

function incrementStatusCount(counts: JobApplicationCounts, status: JobApplicationStatus): void {
  if (status === 'unstarted') counts.unstarted += 1;
  if (status === 'in-progress') counts.inProgress += 1;
  if (status === 'awaiting-user-input') counts.awaitingInput += 1;
  if (status === 'submitted') counts.submitted += 1;
  if (status === 'closed') counts.closed += 1;
}

function normalizeApplicationRecord(
  listingId: string,
  value: unknown,
): JobApplicationRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  const now = new Date().toISOString();
  const status = normalizeApplicationStatus(value.status);
  const createdAt = normalizeString(value.createdAt) || now;
  const questions = Array.isArray(value.questions)
    ? collapseRepeatedActionQuestions(value.questions.flatMap((question) => normalizeQuestion(question)))
    : [];
  const record: JobApplicationRecord = {
    listingId,
    status,
    resumeVariant: value.resumeVariant === 'mle' ? 'mle' : 'swe',
    attemptCount: normalizeNonNegativeInteger(value.attemptCount),
    statusHistory: Array.isArray(value.statusHistory)
      ? value.statusHistory.flatMap((entry) => normalizeApplicationStatusHistory(entry))
      : [],
    questions,
    createdAt,
    updatedAt: normalizeString(value.updatedAt) || createdAt,
  };

  if (value.resumeOverride === 'swe' || value.resumeOverride === 'mle')
    record.resumeOverride = value.resumeOverride;
  if (isRecord(value.submissionSnapshot) && isRecord(value.submissionSnapshot.listing) && Array.isArray(value.submissionSnapshot.answers) && typeof value.submissionSnapshot.capturedAt === 'string') {
    record.submissionSnapshot = value.submissionSnapshot as unknown as JobApplicationRecord['submissionSnapshot'];
  }
  const resumeMatch = normalizeResumeMatch(value.resumeMatch);
  if (resumeMatch) record.resumeMatch = resumeMatch;
  if (normalizeString(value.canonicalApplicationUrl))
    record.canonicalApplicationUrl = normalizeString(value.canonicalApplicationUrl);
  if (normalizeString(value.nextRetryAt)) record.nextRetryAt = normalizeString(value.nextRetryAt);
  if (normalizeString(value.resumeRequestedAt))
    record.resumeRequestedAt = normalizeString(value.resumeRequestedAt);
  if (normalizeString(value.lastAttemptAt))
    record.lastAttemptAt = normalizeString(value.lastAttemptAt);
  if (normalizeString(value.submissionAttemptedAt))
    record.submissionAttemptedAt = normalizeString(value.submissionAttemptedAt);
  if (normalizeString(value.submittedAt)) record.submittedAt = normalizeString(value.submittedAt);
  if (normalizeString(value.cancelledAt)) record.cancelledAt = normalizeString(value.cancelledAt);
  if (normalizeString(value.closedAt)) record.closedAt = normalizeString(value.closedAt);
  if (normalizeString(value.closedReason))
    record.closedReason = normalizeString(value.closedReason);
  if (normalizeString(value.awaitingInputSince))
    record.awaitingInputSince = normalizeString(value.awaitingInputSince);
  if (normalizeString(value.autoCompleteEligibleAt))
    record.autoCompleteEligibleAt = normalizeString(value.autoCompleteEligibleAt);
  if (normalizeString(value.reviewHoldSince))
    record.reviewHoldSince = normalizeString(value.reviewHoldSince);
  if (normalizeString(value.autoSubmitEligibleAt))
    record.autoSubmitEligibleAt = normalizeString(value.autoSubmitEligibleAt);
  if (isRecord(value.lease)) {
    const token = normalizeString(value.lease.token);
    const claimedAt = normalizeString(value.lease.claimedAt);
    const expiresAt = normalizeString(value.lease.expiresAt);
    if (token && claimedAt && expiresAt) record.lease = { token, claimedAt, expiresAt };
  }
  if (isRecord(value.lastError)) {
    const code = normalizeString(value.lastError.code);
    const message = normalizeString(value.lastError.message);
    const occurredAt = normalizeString(value.lastError.occurredAt);
    if (code && message && occurredAt) {
      record.lastError = {
        code,
        message,
        occurredAt,
        retryable: value.lastError.retryable === true,
      };
    }
  }
  if (typeof value.failureStreak === 'number' && Number.isInteger(value.failureStreak) && value.failureStreak > 0) {
    record.failureStreak = value.failureStreak;
  }
  if (Array.isArray(value.errorHistory)) {
    const history = value.errorHistory.flatMap((event): JobApplicationErrorEvent[] => {
      if (!isRecord(event)) return [];
      const code = normalizeString(event.code);
      const message = normalizeString(event.message);
      const occurredAt = normalizeString(event.occurredAt);
      if (!code || !message || !occurredAt) return [];
      return [{
        code, message, occurredAt,
        attempt: normalizeNonNegativeInteger(event.attempt),
        source: event.source === 'recovery' ? 'recovery' : 'worker',
        ...(normalizeString(event.lastStep) ? { lastStep: normalizeString(event.lastStep) } : {}),
      }];
    });
    if (history.length) record.errorHistory = history.slice(-ERROR_HISTORY_LIMIT);
  }
  if (isRecord(value.submissionEvidence)) {
    record.submissionEvidence = {
      ...(normalizeString(value.submissionEvidence.url)
        ? { url: normalizeString(value.submissionEvidence.url) }
        : {}),
      ...(normalizeString(value.submissionEvidence.message)
        ? { message: normalizeString(value.submissionEvidence.message) }
        : {}),
    };
  }
  if (isRecord(value.simplifySync)) {
    const status = value.simplifySync.status;
    const updatedAt = normalizeString(value.simplifySync.updatedAt);
    if (
      (status === 'pending' || status === 'in-progress' || status === 'synced' || status === 'failed') &&
      updatedAt
    ) {
      record.simplifySync = {
        status,
        attemptCount: normalizeNonNegativeInteger(value.simplifySync.attemptCount),
        updatedAt,
        ...(isSimplifyTrackerStatus(value.simplifySync.targetStatus)
          ? { targetStatus: value.simplifySync.targetStatus }
          : {}),
        ...(normalizeString(value.simplifySync.nextRetryAt)
          ? { nextRetryAt: normalizeString(value.simplifySync.nextRetryAt) }
          : {}),
        ...(normalizeString(value.simplifySync.cardId)
          ? { cardId: normalizeString(value.simplifySync.cardId) }
          : {}),
        ...(normalizeString(value.simplifySync.error)
          ? { error: normalizeString(value.simplifySync.error) }
          : {}),
      };
      if (isRecord(value.simplifySync.lease)) {
        const token = normalizeString(value.simplifySync.lease.token);
        const claimedAt = normalizeString(value.simplifySync.lease.claimedAt);
        const expiresAt = normalizeString(value.simplifySync.lease.expiresAt);
        if (token && claimedAt && expiresAt) {
          record.simplifySync.lease = { token, claimedAt, expiresAt };
        }
      }
    }
  }
  const employerUpdates = normalizeEmployerUpdates(value.employerUpdates);
  if (employerUpdates.length > 0) record.employerUpdates = employerUpdates;
  if (isJobEmployerStage(value.employerStage)) record.employerStage = value.employerStage;
  const verification = normalizeVerification(value.verification);
  if (verification) record.verification = verification;
  if (isRecord(value.assessmentTask)) {
    const taskId = normalizeString(value.assessmentTask.taskId);
    const createdAt = normalizeString(value.assessmentTask.createdAt);
    const preview = normalizeAssessmentPreview(value.assessmentTask.preview);
    if (taskId && createdAt) record.assessmentTask = { taskId, createdAt,
      ...(normalizeString(value.assessmentTask.emailDueDate) ? { emailDueDate: normalizeString(value.assessmentTask.emailDueDate) } : {}),
      ...(preview ? { preview } : {}),
    };
  }
  if (isRecord(value.interviewTask)) {
    const taskId = normalizeString(value.interviewTask.taskId);
    const createdAt = normalizeString(value.interviewTask.createdAt);
    const gmailMessageId = normalizeString(value.interviewTask.gmailMessageId);
    if (taskId && createdAt) record.interviewTask = { taskId, createdAt, ...(gmailMessageId ? { gmailMessageId } : {}) };
  }
  if (Array.isArray(value.stepTasks)) {
    const steps = value.stepTasks.flatMap((step: unknown) => {
      if (!isRecord(step)) return [];
      const taskId = normalizeString(step.taskId);
      const createdAt = normalizeString(step.createdAt);
      const gmailMessageId = normalizeString(step.gmailMessageId);
      const kind = step.kind === 'interview' || step.kind === 'assessment' ? step.kind : 'other';
      return taskId && createdAt ? [{ taskId, kind, createdAt, ...(gmailMessageId ? { gmailMessageId } : {}), ...(step.meeting === true ? { meeting: true } : {}) } as const] : [];
    });
    if (steps.length > 0) record.stepTasks = steps;
  }
  if (isRecord(value.progress)) {
    const step = normalizeString(value.progress.step);
    const label = normalizeString(value.progress.label);
    const updatedAt = normalizeString(value.progress.updatedAt);
    if (step && label && updatedAt) {
      record.progress = {
        step,
        label,
        updatedAt,
        ...(normalizeString(value.progress.detail)
          ? { detail: normalizeString(value.progress.detail) }
          : {}),
      };
    }
  }
  const screenshotCapture = normalizeScreenshotCapture(value.screenshotCapture, true);
  if (screenshotCapture) record.screenshotCapture = screenshotCapture;
  const incompleteScreenshotCapture = normalizeScreenshotCapture(
    value.incompleteScreenshotCapture,
    false,
  );
  if (incompleteScreenshotCapture) record.incompleteScreenshotCapture = incompleteScreenshotCapture;
  return record;
}

function normalizeScreenshotCapture(
  value: unknown,
  requireComplete: boolean,
): JobApplicationScreenshotCapture | undefined {
  if (!isRecord(value)) return undefined;
  const id = normalizeString(value.id);
  const startedAt = normalizeString(value.startedAt);
  const attemptCount = normalizeNonNegativeInteger(value.attemptCount);
  if (!OPAQUE_ID_PATTERN.test(id) || !startedAt || attemptCount < 1) return undefined;
  const screenshots = Array.isArray(value.screenshots)
    ? value.screenshots.flatMap((screenshot) => {
        if (!isRecord(screenshot)) return [];
        const screenshotId = normalizeString(screenshot.id);
        const pageNumber = normalizePositiveInteger(screenshot.pageNumber);
        const segmentNumber = normalizePositiveInteger(screenshot.segmentNumber);
        const label = normalizeString(screenshot.label);
        const capturedAt = normalizeString(screenshot.capturedAt);
        const byteSize = normalizePositiveInteger(screenshot.byteSize);
        if (
          !OPAQUE_ID_PATTERN.test(screenshotId) ||
          !pageNumber ||
          !segmentNumber ||
          !label ||
          !capturedAt ||
          !byteSize ||
          screenshot.contentType !== 'image/png'
        ) {
          return [];
        }
        return [
          {
            id: screenshotId,
            pageNumber,
            segmentNumber,
            label,
            ...(normalizeString(screenshot.pageUrl)
              ? { pageUrl: normalizeString(screenshot.pageUrl) }
              : {}),
            capturedAt,
            contentType: 'image/png' as const,
            byteSize,
          },
        ];
      })
    : [];
  const completedAt = normalizeString(value.completedAt);
  if (requireComplete && (!completedAt || screenshots.length === 0)) return undefined;
  return {
    id,
    attemptCount,
    startedAt,
    ...(completedAt ? { completedAt } : {}),
    ...(normalizeString(value.failedAt) ? { failedAt: normalizeString(value.failedAt) } : {}),
    ...(normalizeString(value.error) ? { error: normalizeString(value.error) } : {}),
    screenshots,
  };
}

function validateCompleteScreenshotOrdering(capture: JobApplicationScreenshotCapture): void {
  if (capture.screenshots.length === 0) {
    throw new Error('At least one application screenshot is required');
  }
  const keys = new Set<string>();
  const segmentsByPage = new Map<number, number[]>();
  for (const screenshot of capture.screenshots) {
    const key = `${screenshot.pageNumber}:${screenshot.segmentNumber}`;
    if (keys.has(key)) throw new Error('Screenshot page and segment ordering must be unique');
    keys.add(key);
    const segments = segmentsByPage.get(screenshot.pageNumber) ?? [];
    segments.push(screenshot.segmentNumber);
    segmentsByPage.set(screenshot.pageNumber, segments);
  }
  const pages = [...segmentsByPage.keys()].sort((first, second) => first - second);
  if (pages.some((page, index) => page !== index + 1)) {
    throw new Error('Screenshot page numbering must be contiguous and start at one');
  }
  for (const segments of segmentsByPage.values()) {
    segments.sort((first, second) => first - second);
    if (segments.some((segment, index) => segment !== index + 1)) {
      throw new Error('Screenshot segment numbering must be contiguous and start at one');
    }
  }
}

function normalizeQuestion(value: unknown): JobApplicationQuestion[] {
  if (!isRecord(value)) return [];
  const prompt = normalizeString(value.prompt).trim();
  const kind = normalizeQuestionKind(value.kind);
  if (!prompt || !kind) return [];
  const options = Array.isArray(value.options)
    ? value.options.flatMap((option) => {
        if (!isRecord(option)) return [];
        const optionValue = normalizeString(option.value);
        const label = normalizeString(option.label);
        return optionValue && label ? [{ value: optionValue, label }] : [];
      })
    : undefined;
  const question: JobApplicationQuestion = {
    id:
      normalizeString(value.id) ||
      createApplicationQuestionId({
        prompt,
        kind,
        pageUrl: normalizeString(value.pageUrl),
        options,
      }),
    prompt,
    kind,
    required: value.required === true,
    ...(options?.length ? { options } : {}),
    resolution: normalizeQuestionResolution(value.resolution),
    discoveredAt: normalizeString(value.discoveredAt) || new Date().toISOString(),
  };
  if (normalizeString(value.helpText)) question.helpText = normalizeString(value.helpText);
  if (normalizeString(value.pageUrl)) question.pageUrl = normalizeString(value.pageUrl);
  if (normalizeString(value.section)) question.section = normalizeString(value.section);
  if (value.employmentDateField === 'start' || value.employmentDateField === 'end') {
    question.employmentDateField = value.employmentDateField;
  }
  const dateSource = DateSourceSchema.safeParse(value.dateSource);
  if (dateSource.success) question.dateSource = dateSource.data;
  if (value.multiline === true) question.multiline = true;
  const answer = normalizeAnswer(value.answer);
  if (answer !== undefined) question.answer = answer;
  const reviewedAnswer = normalizeAnswer(value.eligibilityReviewedAnswer);
  if (reviewedAnswer !== undefined) question.eligibilityReviewedAnswer = reviewedAnswer;
  if (isRecord(value.redoRequest)) {
    const instructions = normalizeString(value.redoRequest.instructions);
    const previousAnswer = normalizeAnswer(value.redoRequest.previousAnswer);
    const requestedAt = normalizeString(value.redoRequest.requestedAt);
    if (instructions && previousAnswer !== undefined && requestedAt) {
      question.redoRequest = { instructions, previousAnswer, requestedAt };
    }
  }
  if (normalizeString(value.answeredAt)) question.answeredAt = normalizeString(value.answeredAt);
  if (typeof value.occurrences === 'number' && Number.isInteger(value.occurrences) && value.occurrences > 1) {
    question.occurrences = value.occurrences;
  }
  if (normalizeString(value.firstDiscoveredAt)) question.firstDiscoveredAt = normalizeString(value.firstDiscoveredAt);
  if (value.fromAnswerBank === true) question.fromAnswerBank = true;
  if (isRecord(value.answerScreenshot)) {
    const shot = value.answerScreenshot;
    const id = normalizeString(shot.id);
    const capturedAt = normalizeString(shot.capturedAt);
    const isPositiveInteger = (candidate: unknown): candidate is number =>
      typeof candidate === 'number' && Number.isInteger(candidate) && candidate > 0;
    if (
      OPAQUE_ID_PATTERN.test(id) && capturedAt &&
      isPositiveInteger(shot.width) && isPositiveInteger(shot.height) && isPositiveInteger(shot.byteSize)
    ) {
      question.answerScreenshot = {
        id,
        attemptCount: normalizeNonNegativeInteger(shot.attemptCount),
        capturedAt,
        width: shot.width,
        height: shot.height,
        byteSize: shot.byteSize,
      };
    }
  }
  if (isRecord(value.generatedAnswer)) {
    const generatedAt = normalizeString(value.generatedAnswer.generatedAt);
    const confidence = value.generatedAnswer.confidence;
    const docAppend = value.generatedAnswer.docAppend;
    if (
      value.generatedAnswer.source === 'chatgpt-web' &&
      generatedAt &&
      typeof confidence === 'number' &&
      confidence >= 0 && confidence <= 1 &&
      isRecord(docAppend) &&
      (docAppend.status === 'saved' || docAppend.status === 'failed') &&
      normalizeString(docAppend.entry) &&
      normalizeString(docAppend.attemptedAt)
    ) {
      question.generatedAnswer = {
        source: 'chatgpt-web',
        generatedAt,
        confidence,
        assumptions: Array.isArray(value.generatedAnswer.assumptions)
          ? value.generatedAnswer.assumptions.map(normalizeString).filter(Boolean)
          : [],
        ...(normalizeString(value.generatedAnswer.clarificationPrompt)
          ? { clarificationPrompt: normalizeString(value.generatedAnswer.clarificationPrompt) }
          : {}),
        docAppend: {
          status: docAppend.status,
          entry: normalizeString(docAppend.entry),
          attemptedAt: normalizeString(docAppend.attemptedAt),
          ...(normalizeString(docAppend.error) ? { error: normalizeString(docAppend.error) } : {}),
        },
      };
    }
  }
  if (isRecord(value.suggestion)) {
    const suggestedAnswer = normalizeAnswer(value.suggestion.answer);
    const sourceAnswerId = normalizeString(value.suggestion.sourceAnswerId);
    const confidence =
      typeof value.suggestion.confidence === 'number' ? value.suggestion.confidence : 0;
    if (suggestedAnswer !== undefined && sourceAnswerId && confidence >= 0 && confidence <= 1) {
      question.suggestion = {
        answer: suggestedAnswer,
        sourceAnswerId,
        confidence,
        ...(value.suggestion.category === 'legal' ||
        value.suggestion.category === 'certification' ||
        value.suggestion.category === 'demographic'
          ? { category: value.suggestion.category }
          : { category: 'standard' }),
      };
    }
  }
  return [question];
}

function normalizeAnswerBankEntry(
  value: unknown,
  contextFor: (listingId: string) => JobApplicationAnswerContext | undefined,
): JobApplicationAnswerBankEntry[] {
  if (!isRecord(value)) return [];
  const answer = normalizeAnswer(value.answer);
  const id = normalizeString(value.id);
  const normalizedPrompt = normalizeString(value.normalizedPrompt);
  const prompt = normalizeString(value.prompt);
  const kind = normalizeQuestionKind(value.kind);
  const confirmedAt = normalizeString(value.confirmedAt);
  const sourceListingId = normalizeString(value.sourceListingId);
  if (
    answer === undefined ||
    !id ||
    !normalizedPrompt ||
    !prompt ||
    !kind ||
    !confirmedAt ||
    !sourceListingId
  ) {
    return [];
  }
  const storedContext = isRecord(value.context) && normalizeString(value.context.company)
    ? {
        company: normalizeString(value.context.company)!,
        ...(normalizeString(value.context.role) ? { role: normalizeString(value.context.role) } : {}),
      }
    : undefined;
  const storedScope = value.scope === 'general' || value.scope === 'context' ? value.scope : undefined;
  const context = storedContext ?? (storedScope ? undefined : contextFor(sourceListingId));
  return [
    {
      id,
      normalizedPrompt,
      prompt,
      kind,
      ...(normalizeString(value.optionsFingerprint)
        ? { optionsFingerprint: normalizeString(value.optionsFingerprint) }
        : {}),
      answer,
      confirmedAt,
      sourceListingId,
      scope: storedScope ?? defaultAnswerScope({ prompt, answer, company: context?.company }),
      ...(storedScope && value.scopeSetBy === 'adamya' ? { scopeSetBy: 'adamya' as const } : {}),
      ...(context ? { context } : {}),
    },
  ];
}

function normalizeApplicationStatus(value: unknown): JobApplicationStatus {
  return value === 'in-progress' ||
    value === 'awaiting-user-input' ||
    value === 'submitted' ||
    value === 'closed'
    ? value
    : 'unstarted';
}

function isSimplifyTrackerStatus(value: unknown): value is JobSimplifyTrackerStatus {
  return value === 'Applied' || value === 'Screen' || value === 'Interviewing' ||
    value === 'Offer' || value === 'Rejected';
}

function normalizeQuestionKind(value: unknown): JobApplicationQuestionKind | null {
  return value === 'text' ||
    value === 'single-select' ||
    value === 'multi-select' ||
    value === 'file' ||
    value === 'action'
    ? value
    : null;
}

function normalizeQuestionResolution(value: unknown): JobApplicationQuestion['resolution'] {
  return value === 'answered' || value === 'skipped' || value === 'auto-resolved'
    ? value
    : 'pending';
}

function normalizeApplicationStatusHistory(value: unknown): JobApplicationRecord['statusHistory'] {
  if (!isRecord(value)) return [];
  const changedAt = normalizeString(value.changedAt);
  if (!changedAt) return [];
  return [{ status: normalizeApplicationStatus(value.status), changedAt }];
}

function normalizeAnswer(value: unknown): JobApplicationAnswer | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value;
  return undefined;
}

function normalizeDocuments(value: unknown): JobApplicationDocuments {
  const transcript = isRecord(value) && isRecord(value.transcript) ? value.transcript : null;
  if (!transcript || !parseFileAnswer(transcript.answer)) return {};
  return {
    transcript: {
      answer: transcript.answer as string,
      fileName: normalizeString(transcript.fileName) || parseFileAnswer(transcript.answer)!.fileName,
      savedAt: normalizeString(transcript.savedAt),
    },
  };
}

function normalizeEnabledApplicationCategories(value: unknown): JobApplicationCategory[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_ENABLED_APPLICATION_CATEGORIES];
  }
  return JOB_APPLICATION_CATEGORIES.filter((category) => value.includes(category));
}

function normalizePageUrl(value: string | undefined): string {
  if (!value) return '';
  try {
    const parsed = new URL(value);
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return value.trim();
  }
}

function normalizeString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const PREVIEW_STATUSES: AssessmentPreview['status'][] = ['requested', 'saved', 'blocked', 'failed'];

function normalizeAssessmentPreview(value: unknown): AssessmentPreview | undefined {
  if (!isRecord(value)) return undefined;
  const url = normalizeString(value.url);
  const status = PREVIEW_STATUSES.find((item) => item === value.status);
  if (!url || !status) return undefined;
  const optional = (key: 'requestedAt' | 'at' | 'processId' | 'noteId' | 'error') =>
    normalizeString(value[key]) ? { [key]: normalizeString(value[key]) } : {};
  const summary = Array.isArray(value.summary)
    ? value.summary.map(normalizeString).filter(Boolean)
    : [];
  return {
    url, status, attempts: normalizeNonNegativeInteger(value.attempts),
    ...optional('requestedAt'), ...optional('at'), ...optional('processId'), ...optional('noteId'), ...optional('error'),
    ...(summary.length ? { summary } : {}),
  };
}

function normalizeNonNegativeInteger(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
}

function normalizePositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUsablePdf(filePath: string): boolean {
  try {
    const stats = fs.statSync(filePath);
    if (!stats.isFile() || stats.size < 5) return false;
    const descriptor = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(5);
      fs.readSync(descriptor, header, 0, 5, 0);
      return header.toString('ascii') === '%PDF-';
    } finally {
      fs.closeSync(descriptor);
    }
  } catch {
    return false;
  }
}

async function acquireStoreLock(): Promise<void> {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const descriptor = fs.openSync(APPLICATIONS_LOCK_FILE, 'wx');
      fs.writeFileSync(descriptor, `${process.pid}\n`, 'utf-8');
      fs.closeSync(descriptor);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw error;
      try {
        const stats = fs.statSync(APPLICATIONS_LOCK_FILE);
        if (Date.now() - stats.mtimeMs > LOCK_STALE_MS) {
          fs.unlinkSync(APPLICATIONS_LOCK_FILE);
          continue;
        }
      } catch {
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error('Timed out waiting for the job application store lock');
}
