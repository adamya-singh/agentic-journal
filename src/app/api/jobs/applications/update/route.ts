import { after, NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { captureSubmissionSnapshot } from '../../application-store-utils';
import { DateSourceSchema, EmploymentDateError, validateEmploymentDate } from '@/lib/employment-dates';
import type { JobApplicationQuestion, JobApplicationRecord } from '@/lib/types';
import { SUBMISSION_CONFIRM_PROMPT } from '@/lib/job-application-cancellation';
import { normalizeResumeMatch } from '@/lib/job-resume-match';
import { readJobListings } from '../../job-store-utils';
import { safeText } from '@/lib/job-event-details';
import { isVerificationRun, markVerified } from '../../verification-utils';
import { verificationTryFailed } from '../../verification-settle';
import { sendUrgentNotices } from '../urgent-email-notify';
import {
  recordApplicationFailure,
  resetApplicationFailureStreak,
  answerFromMemory,
  closeDanglingScreenshotCapture,
  confirmSubmissionFromEmployerEmail,
  createActionQuestion,
  misfiledBlockerReason,
  buildGoogleDocAutoAnswerEntry,
  createApplicationQuestionId,
  completeApplicationScreenshotCapture,
  deleteApplicationScreenshotCaptureFiles,
  failApplicationScreenshotCapture,
  hasCurrentCompleteScreenshotCapture,
  holdApplicationForReview,
  reviewHoldFor,
  isAwaitingSubmissionConfirmation,
  isSubmissionBlockedByReview,
  retryOrAskForHelp,
  mergeApplicationQuestions,
  mutateJobApplicationsStore,
  releaseApplicationLease,
  requireApplicationLease,
  setApplicationStatus,
  startApplicationScreenshotCapture,
  updateJobListingLeadStatus,
  validateAutoAnswer,
} from '../../application-store-utils';

export const runtime = 'nodejs';

/** A blocker that is really form fields: the worker must record it as questions instead. */
class MisfiledBlockerError extends Error {}

function requireGenuineBlocker(prompt: string): void {
  const reason = misfiledBlockerReason(prompt);
  if (reason) throw new MisfiledBlockerError(reason);
}

const AnswerSchema = z.union([z.string(), z.array(z.string())]);
const QuestionOptionSchema = z.object({ value: z.string(), label: z.string() });
const QuestionSchema = z.object({
  employmentDateField: z.enum(['start', 'end']).optional(),
  dateSource: DateSourceSchema.optional(),
  id: z.string().min(1).optional(),
  prompt: z.string().min(1),
  kind: z.enum(['text', 'single-select', 'multi-select', 'file', 'action']),
  required: z.boolean(),
  helpText: z.string().optional(),
  pageUrl: z.string().url().optional(),
  section: z.string().optional(),
  options: z.array(QuestionOptionSchema).optional(),
  multiline: z.boolean().optional(),
  answer: AnswerSchema.optional(),
  suggestion: z
    .object({
      answer: AnswerSchema,
      sourceAnswerId: z.string().min(1),
      confidence: z.number().min(0).max(1),
      category: z.enum(['standard', 'legal', 'certification', 'demographic']).optional(),
    })
    .optional(),
  resolution: z.enum(['pending', 'answered', 'skipped', 'auto-resolved']).default('pending'),
  discoveredAt: z.string().datetime().optional(),
  answeredAt: z.string().datetime().optional(),
});

const BaseSchema = z.object({
  listingId: z.string().min(1),
  leaseToken: z.string().min(1),
});

const AutoAnswerSchema = z.object({
  questionId: z.string().min(1),
  answer: AnswerSchema,
  confidence: z.number().min(0).max(1),
  assumptions: z.array(z.string().min(1)).default([]),
  clarificationPrompt: z.string().min(1).optional(),
  docAppend: z.object({
    status: z.enum(['saved', 'failed']),
    entry: z.string().min(1),
    attemptedAt: z.string().datetime(),
    error: z.string().min(1).optional(),
  }),
});

const UpdateSchema = z.discriminatedUnion('action', [
  BaseSchema.extend({
    action: z.literal('record-questions'),
    questions: z.array(QuestionSchema),
    retainLease: z.boolean().optional(),
  }),
  BaseSchema.extend({
    action: z.literal('record-auto-answers'),
    answers: z.array(AutoAnswerSchema).min(1),
  }),
  BaseSchema.extend({
    action: z.literal('set-canonical-url'),
    url: z.string().url(),
  }),
  BaseSchema.extend({ action: z.literal('submission-attempted') }),
  BaseSchema.extend({ action: z.literal('start-screenshot-capture') }),
  BaseSchema.extend({
    action: z.literal('complete-screenshot-capture'),
    captureId: z.string().uuid(),
  }),
  BaseSchema.extend({
    action: z.literal('screenshot-capture-failed'),
    captureId: z.string().uuid(),
    error: z.string().min(1),
    pageUrl: z.string().url().optional(),
  }),
  BaseSchema.extend({
    action: z.literal('submitted'),
    url: z.string().url().optional(),
    message: z.string().optional(),
  }),
  BaseSchema.extend({
    action: z.literal('closed'),
    reason: z.string().min(1),
  }),
  BaseSchema.extend({
    action: z.literal('retry'),
    code: z.string().min(1),
    message: z.string().min(1),
  }),
  BaseSchema.extend({
    action: z.literal('awaiting-action'),
    prompt: z.string().min(1),
    helpText: z.string().optional(),
    pageUrl: z.string().url().optional(),
  }),
  BaseSchema.extend({
    action: z.literal('ambiguous-submission'),
    pageUrl: z.string().url().optional(),
  }),
  BaseSchema.extend({
    action: z.literal('progress'),
    step: z.string().min(1),
    label: z.string().min(1),
    detail: z.string().optional(),
  }),
  BaseSchema.extend({
    // Simplify's resume match score, read off its popup on the application page.
    action: z.literal('record-resume-match'),
    score: z.number().min(0).max(100),
    label: z.string().optional(),
    keywordsMatched: z.number().int().min(0).optional(),
    keywordsTotal: z.number().int().min(0).optional(),
    matchedKeywords: z.array(z.string()).optional(),
    missingKeywords: z.array(z.string()).optional(),
    resumeName: z.string().optional(),
  }),
  BaseSchema.extend({ action: z.literal('release') }),
  // Only on a verification-only run (the claim says `verificationOnly`): how it went. No link or code from the email.
  BaseSchema.extend({ action: z.literal('verified'), evidence: safeText.optional() }),
  BaseSchema.extend({
    action: z.literal('verification-failed'),
    reason: safeText.pipe(z.string().min(1)),
    // True when a later run could work (the email has not come yet, the page did not load); false when it could not.
    tryAgain: z.boolean().default(false),
    // True when the email was refused because its sender or link is not the employer's: it is never tried again.
    suspicious: z.boolean().default(false),
  }),
]);

/** What a verification-only run may send; everything else is about filling in and sending an application. */
const VERIFICATION_ACTIONS: ReadonlySet<string> = new Set(['verified', 'verification-failed', 'progress', 'release']);

export async function POST(request: NextRequest) {
  try {
    const parsed = UpdateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.errors[0]?.message ?? 'Invalid application update' },
        { status: 400 },
      );
    }

    const cleanupCaptureIds: string[] = [];
    let asked = false;
    let reviewHold: { until: string | null; ycPaused?: true; companyCooldown?: { company: string; reason?: string } } | undefined;
    const result = await mutateJobApplicationsStore<JobApplicationRecord>((store) => {
      const application = requireApplicationLease(
        store.applications[parsed.data.listingId],
        parsed.data.leaseToken,
      );
      const now = new Date().toISOString();
      const verifying = isVerificationRun(application);
      if (verifying && !VERIFICATION_ACTIONS.has(parsed.data.action)) {
        throw new Error('This is a verification-only run: the application was already submitted. Send "verified" or "verification-failed"');
      }
      if (!verifying && (parsed.data.action === 'verified' || parsed.data.action === 'verification-failed')) {
        throw new Error('This lease is for an application, not for an email verification');
      }
      if (parsed.data.action === 'verified') {
        markVerified(application, parsed.data.evidence, now);
        return application;
      }
      if (parsed.data.action === 'verification-failed' || (verifying && parsed.data.action === 'release')) {
        const listing = readJobListings().listings.find((candidate) => candidate.id === application.listingId);
        const failure = parsed.data.action === 'verification-failed'
          ? parsed.data
          : { reason: 'The run stopped without saying what happened.', tryAgain: true };
        asked = verificationTryFailed(application, listing, failure, new Date(now)) === 'asked';
        return application;
      }
      // The run got somewhere: earlier failures no longer count as in a row.
      if (['record-questions', 'record-auto-answers', 'awaiting-action', 'submission-attempted', 'submitted', 'closed'].includes(parsed.data.action)) {
        resetApplicationFailureStreak(application);
      }

      if (parsed.data.action === 'record-questions') {
        for (const question of parsed.data.questions) {
          if (question.kind === 'action') requireGenuineBlocker(question.prompt);
        }
        const questions: JobApplicationQuestion[] = parsed.data.questions.map((question) => ({
          ...question,
          id:
            question.id ??
            createApplicationQuestionId({
              prompt: question.prompt,
              kind: question.kind,
              pageUrl: question.pageUrl,
              options: question.options,
            }),
          resolution: question.resolution,
          discoveredAt: question.discoveredAt ?? now,
        }));
        application.questions = mergeApplicationQuestions(application.questions, questions);
        for (const question of questions) {
          if (question.dateSource && question.dateSource.attemptCount !== application.attemptCount) {
            throw new EmploymentDateError('Fresh Simplify date source required for the current attempt');
          }
        }
        // Anything Adamya already answered for the same question is not asked again.
        for (const question of application.questions) answerFromMemory(question, store, now);
        if (!parsed.data.retainLease && application.questions.some((question) => question.resolution === 'pending')) {
          closeDanglingScreenshotCapture(application, 'Stopped for questions', now);
          setApplicationStatus(application, 'awaiting-user-input', now);
          releaseApplicationLease(application);
        } else {
          application.updatedAt = now;
        }
      }

      if (parsed.data.action === 'record-auto-answers') {
        const listing = readJobListings().listings.find(
          (candidate) => candidate.id === parsed.data.listingId,
        );
        if (!listing) throw new Error('Job listing not found');
        for (const generated of parsed.data.answers) {
          const question = application.questions.find(
            (candidate) => candidate.id === generated.questionId,
          );
          if (!question || question.resolution !== 'pending') {
            throw new Error(`Pending question not found: ${generated.questionId}`);
          }
          validateAutoAnswer(question, generated.answer);
          validateEmploymentDate(question, generated.answer, application.attemptCount);
          const expectedDocEntry = buildGoogleDocAutoAnswerEntry({
            question: question.prompt,
            company: listing.company,
            role: listing.positionTitle,
            answer: generated.answer,
          });
          if (generated.docAppend.entry !== expectedDocEntry) {
            throw new Error(`Google Doc entry does not use the required prefix and format: ${question.prompt}`);
          }
          question.answer = generated.answer;
          question.resolution = 'auto-resolved';
          question.answeredAt = now;
          question.generatedAnswer = {
            source: 'chatgpt-web',
            generatedAt: now,
            confidence: generated.confidence,
            assumptions: generated.assumptions,
            ...(generated.clarificationPrompt
              ? { clarificationPrompt: generated.clarificationPrompt }
              : {}),
            docAppend: generated.docAppend,
          };
          // Every generated answer is queued for review before submission.
          const clarificationPrompt = generated.clarificationPrompt ??
            `I used “${formatAnswer(generated.answer)}”. What should I use in future?`;
          // A draft sent back for a redo is closed; its replacement needs its own review.
          const existing = store.reviewItems.find(
            (item) => item.listingId === application.listingId && item.questionId === question.id
              && item.status !== 'redo-requested',
          );
          if (!existing) {
            store.reviewItems.push({
              id: randomUUID(),
              listingId: application.listingId,
              questionId: question.id,
              question: question.prompt,
              answerUsed: generated.answer,
              clarificationPrompt,
              confidence: generated.confidence,
              company: listing.company,
              role: listing.positionTitle,
              createdAt: now,
              status: 'pending',
              ...(question.redoRequest ? {
                redoneFrom: {
                  instructions: question.redoRequest.instructions,
                  previousAnswer: question.redoRequest.previousAnswer,
                },
              } : {}),
            });
          }
        }
        application.updatedAt = now;
        if (application.questions.some((question) => question.resolution === 'pending')) {
          setApplicationStatus(application, 'awaiting-user-input', now);
          releaseApplicationLease(application);
        } else {
          const hold = reviewHoldFor(application.listingId);
          const until = holdApplicationForReview(store, application, now, hold.notBefore, hold.paused);
          if (until) reviewHold = { until };
          // A draft paused by the Y Combinator pause or an open-ended company cooldown is held with no
          // time to send itself; the worker still stops. The hold names which pause holds it.
          else if (hold.paused && application.reviewHoldSince === now) {
            reviewHold = {
              until: null,
              ...(hold.ycPaused ? { ycPaused: true as const } : {}),
              ...(hold.companyCooldown ? { companyCooldown: hold.companyCooldown } : {}),
            };
          }
        }
      }

      if (parsed.data.action === 'set-canonical-url') {
        application.canonicalApplicationUrl = parsed.data.url;
        application.updatedAt = now;
      }

      if (parsed.data.action === 'submission-attempted') {
        if (application.submissionAttemptedAt) {
          throw new Error('Submission has already been attempted for this application');
        }
        if (application.questions.some((question) => question.resolution === 'pending')) {
          throw new Error('Questions are still awaiting review or answers; release the lease and stop');
        }
        if (isSubmissionBlockedByReview(store, application, new Date(now))) {
          throw new Error(
            'Auto-answers are still awaiting review; eligibility answers require explicit human review even after the deadline; release the lease and stop',
          );
        }
        if (!hasCurrentCompleteScreenshotCapture(application)) {
          throw new Error(
            'A complete screenshot capture from the current attempt is required before submission',
          );
        }
        application.submissionAttemptedAt = now;
        application.updatedAt = now;
      }

      if (parsed.data.action === 'start-screenshot-capture') {
        const started = startApplicationScreenshotCapture(application, now);
        if (started.supersededCaptureId) cleanupCaptureIds.push(started.supersededCaptureId);
      }

      if (parsed.data.action === 'complete-screenshot-capture') {
        const completed = completeApplicationScreenshotCapture(
          application,
          parsed.data.captureId,
          now,
        );
        if (
          completed.supersededCaptureId &&
          completed.supersededCaptureId !== completed.capture.id
        ) {
          cleanupCaptureIds.push(completed.supersededCaptureId);
        }
      }

      // Stopping for questions is not a capture failure: keep the lease so the
      // run can still record them.
      const stoppingForQuestions =
        parsed.data.action === 'screenshot-capture-failed' &&
        (/question/i.test(parsed.data.error) ||
          application.questions.some((question) => question.resolution === 'pending' && question.kind !== 'action'));
      if (parsed.data.action === 'screenshot-capture-failed' && stoppingForQuestions) {
        failApplicationScreenshotCapture(application, parsed.data.captureId, parsed.data.error, now);
      } else if (parsed.data.action === 'screenshot-capture-failed') {
        failApplicationScreenshotCapture(
          application,
          parsed.data.captureId,
          parsed.data.error,
          now,
        );
        // A page that would not capture is a failed run like any other: try again later, and ask
        // only after the retries are used up. (It used to park the application at once.)
        const message = `Submission was not attempted because the worker could not save every filled application page. ${parsed.data.error}`;
        const streak = recordApplicationFailure(application, { code: 'screenshot-capture-failed', message, source: 'worker' }, now);
        releaseApplicationLease(application);
        retryOrAskForHelp(application, streak, message, now);
      }

      if (parsed.data.action === 'submitted') {
        if (!application.submissionAttemptedAt) {
          throw new Error('Record submission-attempted before marking an application submitted');
        }
        if (!parsed.data.url?.trim() && !parsed.data.message?.trim()) {
          throw new Error('Visible employer confirmation evidence is required');
        }
        setApplicationStatus(application, 'submitted', now);
        application.submittedAt = now;
        application.submissionEvidence = {
          ...(parsed.data.url ? { url: parsed.data.url } : {}),
          ...(parsed.data.message ? { message: parsed.data.message } : {}),
        };
        const targetStatus = application.simplifySync?.targetStatus;
        application.simplifySync = {
          status: 'pending',
          attemptCount: application.simplifySync?.attemptCount ?? 0,
          updatedAt: now,
          // An employer email during the run may already have said where the card belongs.
          ...(targetStatus ? { targetStatus } : {}),
        };
        captureSubmissionSnapshot(application);
        for (const item of store.reviewItems) {
          if (item.listingId === application.listingId && !item.submittedAt) item.submittedAt = now;
        }
        delete application.resumeRequestedAt;
        delete application.lastError;
        delete application.progress;
        releaseApplicationLease(application);
        updateJobListingLeadStatus(parsed.data.listingId, 'applied');
      }

      if (parsed.data.action === 'closed' && isAwaitingSubmissionConfirmation(application)) {
        // Submit was clicked earlier and never confirmed, so it may have gone in. Closing here
        // would archive a posting he may have applied to; ask him instead.
        releaseApplicationLease(application);
        delete application.progress;
        if (!confirmSubmissionFromEmployerEmail(application, now)) {
          application.questions = mergeApplicationQuestions(application.questions, [
            createActionQuestion({
              prompt: SUBMISSION_CONFIRM_PROMPT,
              helpText: `After Submit was clicked, the worker found this application closed (${parsed.data.reason}). Answer “submitted” if it went in, or “retry” to let the worker look again and close it.`,
              now,
            }),
          ]);
          setApplicationStatus(application, 'awaiting-user-input', now);
        }
      } else if (parsed.data.action === 'closed') {
        setApplicationStatus(application, 'closed', now);
        application.closedAt = now;
        application.closedReason = parsed.data.reason;
        delete application.resumeRequestedAt;
        delete application.progress;
        releaseApplicationLease(application);
        updateJobListingLeadStatus(parsed.data.listingId, 'archived');
      }

      if (parsed.data.action === 'retry') {
        const streak = recordApplicationFailure(
          application,
          { code: parsed.data.code, message: parsed.data.message, source: 'worker' },
          now,
        );
        closeDanglingScreenshotCapture(application, parsed.data.message, now);
        releaseApplicationLease(application);
        retryOrAskForHelp(application, streak, parsed.data.message, now);
      }

      if (parsed.data.action === 'awaiting-action') {
        requireGenuineBlocker(parsed.data.prompt);
        closeDanglingScreenshotCapture(application, parsed.data.prompt, now);
        application.questions = mergeApplicationQuestions(application.questions, [
          createActionQuestion({
            prompt: parsed.data.prompt,
            helpText: parsed.data.helpText,
            pageUrl: parsed.data.pageUrl,
            now,
          }),
        ]);
        setApplicationStatus(application, 'awaiting-user-input', now);
        releaseApplicationLease(application);
      }

      if (parsed.data.action === 'ambiguous-submission') {
        releaseApplicationLease(application);
        // An employer email may already have answered it.
        if (!confirmSubmissionFromEmployerEmail(application, now)) {
          application.questions = mergeApplicationQuestions(application.questions, [
            createActionQuestion({
              prompt: SUBMISSION_CONFIRM_PROMPT,
              helpText:
                'Open the application and answer “submitted” or “retry”. The worker will not click Submit again until you resolve this.',
              pageUrl: parsed.data.pageUrl,
              now,
            }),
          ]);
          setApplicationStatus(application, 'awaiting-user-input', now);
        }
      }

      if (parsed.data.action === 'progress') {
        application.progress = {
          step: parsed.data.step,
          label: parsed.data.label,
          ...(parsed.data.detail ? { detail: parsed.data.detail } : {}),
          updatedAt: now,
        };
        // Deliberately no status change and no history entry — progress is a
        // cheap heartbeat, not a lifecycle transition.
      }

      if (parsed.data.action === 'record-resume-match') {
        // A data point about the posting, not a step of the run: no status change, no history, and
        // the latest reading replaces the last one.
        const match = normalizeResumeMatch(parsed.data, { recordedAt: now, attemptCount: application.attemptCount });
        if (match) application.resumeMatch = match;
      }

      if (parsed.data.action === 'release') {
        application.updatedAt = now;
        closeDanglingScreenshotCapture(application, 'Run released before capture finished', now);
        releaseApplicationLease(application);
      }

      return application;
    });

    cleanupCaptureIds.forEach(deleteApplicationScreenshotCaptureFiles);
    if (asked) {
      try {
        after(() => sendUrgentNotices());
      } catch {
        // No request scope (direct handler invocation): fire and forget.
        void sendUrgentNotices();
      }
    }
    return NextResponse.json({ success: true, application: result, ...(reviewHold ? { reviewHold } : {}) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update job application';
    const status = error instanceof EmploymentDateError || error instanceof MisfiledBlockerError ? 400 : /lease|already|not found|submission-attempted|screenshot|awaiting review/i.test(message)
      ? 409
      : 500;
    console.error('Error updating job application:', error);
    return NextResponse.json({ success: false, error: message }, { status });
  }
}

function formatAnswer(answer: string | string[]): string {
  return Array.isArray(answer) ? answer.join(', ') : answer;
}
