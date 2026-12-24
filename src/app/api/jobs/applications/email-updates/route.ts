import { randomUUID } from 'crypto';
import { emailMessageIds, foldEmployerEmail, sameEmployerEmail, sameCandidateEmail } from '../../email-duplicate-utils';
import { after, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { EventDetailsSchema, eventDetails } from '@/lib/job-event-details';
import { isEmailTrackable, isInformationalEvent } from '@/lib/job-email-updates';
import { taskLink } from '@/lib/task-link';
import type {
  JobApplicationRecord, JobEmailUpdatesProcessedEntry, JobEmailUpdatesView, JobListing, JobPostingGuess,
} from '@/lib/types';
import { readJobListings } from '../../job-store-utils';
import {
  confirmSubmissionFromEmployerEmail,
  isAwaitingSubmissionConfirmation,
  materializeJobApplication,
  mutateJobApplicationsStore,
  readJobApplicationsStore,
} from '../../application-store-utils';
import {
  applyEmployerUpdate,
  autoApplyConfidenceForStage,
  JOB_EMAIL_UPDATE_RECEIVED_AUTO_APPLY_CONFIDENCE,
  JOB_EMAIL_UPDATE_AUTO_APPLY_CONFIDENCE,
  JOB_EMAIL_UPDATE_FIRST_POLL_LOOKBACK_MS,
  JOB_EMAIL_UPDATE_GUESS_CONFIDENCE,
  JOB_EMAIL_UPDATE_POLL_OVERLAP_MS,
  JOB_EMAIL_UPDATE_SUMMARY_MAX_LENGTH,
  markEmailProcessed,
  toEmailUpdatesView,
} from '../../email-update-utils';
import { ensureAssessmentTask, syncAssessmentTask, foldSharedAssessmentTasks } from '../../assessment-task-utils';
import { refreshInterviewNotes } from '../../interview-task-utils';
import { interviewEmailArrived } from '../../thread/advance';
import { jobThreadId } from '@/lib/interviews/thread';
import { readThreads } from '../../thread/store';
import { clearThreadWait } from '../../../tasks/work/actions';
import { readCompletedTaskIndex } from '../../../tasks/today/today-store-utils';
import { wakeAssessmentPreviewsIfDue } from '../../assessment-preview-utils';
import {
  syncJobEmailUpdatesCron,
  wakeJobApplicationWorkerIfEnabled,
} from '../../application-worker-utils';
import { certainCompanyPostings, confirmPosting, movePosting, otherPostingsThere, PostingGuessError } from '../../posting-guess';
import { guessKindOf } from '../../posting-guess-notes';
import { askForVerification, verificationTarget } from '../../verification-utils';
import { queueUrgentNotice, sendUrgentNotices } from '../urgent-email-notify';

type EmployerUpdateInput = Parameters<typeof applyEmployerUpdate>[1];

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const StageSchema = z.enum(['received', 'assessment', 'interview', 'offer', 'rejected']);

const EmailSchema = EventDetailsSchema.extend({
  gmailMessageId: z.string().min(1).max(200),
  gmailThreadId: z.string().min(1).max(200).optional(),
  receivedAt: z.string().datetime({ offset: true }),
  from: z.string().trim().max(320).default(''),
  subject: z.string().trim().max(500).default(''),
  // One sentence written by the agent; what else he would want at hand goes in `notes`.
  summary: z.string().trim().max(JOB_EMAIL_UPDATE_SUMMARY_MAX_LENGTH).default(''),
  relevant: z.boolean(),
  stage: StageSchema.optional(),
  listingId: z.string().min(1).optional(),
  alternatives: z.array(z.string().min(1)).max(10).default([]),
  confidence: z.number().min(0).max(1).default(0),
  reason: z.string().trim().max(500).default(''),
});

const ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('fold-duplicates') }),
  z.object({
    action: z.literal('enrich'),
    emails: z.array(EventDetailsSchema.extend({ gmailMessageId: z.string().min(1), gmailThreadId: z.string().min(1).max(200).optional() })).max(200),
  }),
  z.object({ action: z.literal('record'), emails: z.array(EmailSchema).max(200) }),
  z.object({ action: z.literal('poll-failed'), error: z.string().trim().min(1).max(500) }),
  z.object({
    action: z.literal('resolve'),
    candidateId: z.string().min(1),
    resolution: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('apply'), listingId: z.string().min(1), stage: StageSchema.optional() }),
      z.object({ kind: z.literal('dismiss') }),
    ]),
  }),
  z.object({
    action: z.literal('set-stage'),
    listingId: z.string().min(1),
    stage: StageSchema.nullable(),
  }),
  // A posting the Journal guessed (posting-guess.ts): it is that one, or the email belongs to another posting there.
  z.object({
    action: z.literal('confirm-posting'),
    listingId: z.string().min(1),
    updateId: z.string().min(1),
    by: z.enum(['adamya', 'openclaw']).default('adamya'),
  }),
  z.object({
    action: z.literal('move-posting'),
    listingId: z.string().min(1),
    updateId: z.string().min(1),
    toListingId: z.string().min(1),
    by: z.enum(['adamya', 'openclaw']).default('adamya'),
  }),
  z.object({ action: z.literal('set-enabled'), enabled: z.boolean() }),
]);

export interface JobEmailUpdatesResult {
  emailUpdates: JobEmailUpdatesView;
  /** Applications whose employer stage or history changed. */
  applications: JobApplicationRecord[];
  summary?: { applied: number; queued: number; ignored: number; skipped: number };
  /** What moving an email to another posting could not take along. */
  left?: string;
}

/** When the oldest Submit still waiting for confirmation was clicked. */
function earliestUnconfirmedSubmit(applications: Record<string, JobApplicationRecord>): number | undefined {
  const times = Object.values(applications)
    .filter(isAwaitingSubmissionConfirmation)
    .map((application) => Date.parse(application.submissionAttemptedAt!));
  return times.length ? Math.min(...times) : undefined;
}

/**
 * An email set aside before unconfirmed Submits were matchable, read after one
 * of them was clicked, may be the employer's acknowledgement: discovery offers
 * it once more, and recording it again marks it seen.
 */
function needsSecondLook(entry: JobEmailUpdatesProcessedEntry, unconfirmedSince: number | undefined): boolean {
  return (
    unconfirmedSince !== undefined &&
    entry.outcome === 'ignored' &&
    !entry.sawUnconfirmedSubmits &&
    Date.parse(entry.at) >= unconfirmedSince
  );
}

/** What the agent needs for one pass: the time window, handled ids, and the postings to match against. */
export async function GET(request: NextRequest) {
  try {
    const store = readJobApplicationsStore();
    const state = store.emailUpdates;
    if (request?.nextUrl.searchParams.get('enrichment') === 'true') {
      const events = Object.values(store.applications).flatMap((a) =>
        (a.employerUpdates ?? [])
          .filter((e) => e.gmailMessageId && !e.enrichedAt)
          .map((e) => ({
            gmailMessageId: e.gmailMessageId,
            listingId: a.listingId,
            stage: e.stage,
          })),
      );
      const pending = state.pending
        .filter((e) => !e.enrichedAt)
        .map((e) => ({ gmailMessageId: e.gmailMessageId, stage: e.suggestedStage }));
      return NextResponse.json({
        success: true,
        messages: [...events, ...pending]
          .filter((e, i, all) => all.findIndex((x) => x.gmailMessageId === e.gmailMessageId) === i)
          .slice(0, 50),
      });
    }
    const now = Date.now();
    const since = new Date(
      state.lastPolledAt
        ? Date.parse(state.lastPolledAt) - JOB_EMAIL_UPDATE_POLL_OVERLAP_MS
        : now - JOB_EMAIL_UPDATE_FIRST_POLL_LOOKBACK_MS,
    ).toISOString();
    const unconfirmedSince = earliestUnconfirmedSubmit(store.applications);
    const listings = readJobListings().listings.flatMap((listing) => {
      const application = store.applications[listing.id];
      if (!isEmailTrackable(listing, application)) return [];
      let linkHost = '';
      try {
        linkHost = new URL(application?.canonicalApplicationUrl ?? listing.link).hostname;
      } catch {}
      return [
        {
          listingId: listing.id,
          company: listing.company,
          positionTitle: listing.positionTitle,
          location: listing.location,
          linkHost,
          submittedAt: application?.submittedAt ?? application?.submissionAttemptedAt ?? listing.updatedAt,
          employerStage: application?.employerStage ?? null,
          // An email asking to verify his address after the submit: already on its way (needed), or settled.
          ...(application?.verification ? { verification: application.verification.status } : {}),
          ...(isAwaitingSubmissionConfirmation(application)
            ? { awaitingSubmissionConfirmation: true }
            : {}),
        },
      ];
    });
    return NextResponse.json({
      success: true,
      enabled: state.enabled,
      since,
      autoApplyConfidence: JOB_EMAIL_UPDATE_AUTO_APPLY_CONFIDENCE,
      receivedAutoApplyConfidence: JOB_EMAIL_UPDATE_RECEIVED_AUTO_APPLY_CONFIDENCE,
      knownMessageIds: [...new Set([...Object.keys(state.processed).filter((id) => !needsSecondLook(state.processed[id], unconfirmedSince)), ...state.pending.flatMap(emailMessageIds), ...Object.values(store.applications).flatMap(a => (a.employerUpdates ?? []).flatMap(emailMessageIds))])],
      listings,
    });
  } catch (error) {
    console.error('Error reading job email update context:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to read email update context' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const parsed = ActionSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.errors[0]?.message ?? 'Invalid email update action' },
        { status: 400 },
      );
    }
    const input = parsed.data;
    const listings = readJobListings().listings;
    let stageChanged = false;
    let verificationAsked = false;
    const result = await mutateJobApplicationsStore<JobEmailUpdatesResult>((store) => {
      const state = store.emailUpdates;
      const now = new Date().toISOString();
      const changed = new Map<string, JobApplicationRecord>();
      const trackable = (listingId: string | undefined) => {
        const listing = listings.find((candidate) => candidate.id === listingId);
        return listing && isEmailTrackable(listing, store.applications[listing.id])
          ? listing
          : undefined;
      };
      const apply = (listingId: string, update: EmployerUpdateInput) => {
        const application = materializeJobApplication(store, listingId);
        const previousStage = application.employerStage;
        const known = application.employerUpdates?.length ?? 0;
        if (applyEmployerUpdate(application, update, now)) stageChanged = true;
        // A second copy of an email already recorded is folded into it, and is no news.
        const isNew = (application.employerUpdates?.length ?? 0) > known;
        // The new Simplify card needs the worker too.
        if (confirmSubmissionFromEmployerEmail(application, now)) stageChanged = true;
        const listing = listings.find((candidate) => candidate.id === listingId);
        try {
          if (listing && previousStage !== 'assessment' && application.employerStage === 'assessment') {
            ensureAssessmentTask(application, listing, now);
          } else if (listing && (update.stage === 'assessment' || update.eventKind === 'assessment-reminder')) {
            syncAssessmentTask(application, listing);
          }
        } catch (error) {
          // The stage change still stands; the task can be added by hand.
          console.error('Failed to update the online assessment task:', error);
        }
        try {
          // Picking a stage by hand means Adamya already knows; an email may be news.
          if (listing && update.source === 'email' && update.stage === 'interview') {
            // An email that states the booked time also turns the booking step into the meeting (thread/advance.ts).
            interviewEmailArrived(application, listing, update, now);
            // The job was waiting on them, and they wrote: the wait is over (its reply checks stop).
            if (readThreads()[listingId]?.adoptedAt) clearThreadWait(jobThreadId(listingId), 'the employer wrote', new Date(now));
          }
        } catch (error) {
          console.error('Failed to add the interview task:', error);
        }
        if (update.eventKind === 'verification-needed' && askForVerification(application, {
          receivedAt: update.receivedAt, gmailMessageId: update.gmailMessageId, gmailThreadId: update.gmailThreadId,
          from: update.from, subject: update.subject,
        }, now)) verificationAsked = true;
        changed.set(listingId, application);
        return { application, isNew };
      };
      /** Tells him of an assessment, interview or offer email the agent just read (one he sorted by hand he knows of). */
      const tell = (listing: JobListing, update: EmployerUpdateInput, application: JobApplicationRecord) => {
        const kind = guessKindOf(update);
        if (!kind) return;
        const taskId = kind === 'assessment' ? application.assessmentTask?.taskId : kind === 'interview' ? application.interviewTask?.taskId : undefined;
        try {
          // Employers go on reminding after it was taken.
          if (update.eventKind === 'assessment-reminder' && taskId && readCompletedTaskIndex().tasks[taskId]) return;
          queueUrgentNotice({
            kind, listingId: listing.id, company: listing.company, receivedAt: update.receivedAt,
            href: taskId ? taskLink(taskId, 'brief') : `/jobs?application=${encodeURIComponent(listing.id)}`,
            ...(update.eventKind === 'assessment-reminder' ? { reminder: true } : {}),
            ...(update.postingGuess ? { guess: true } : {}),
            ...(kind === 'assessment' && update.deadline ? { deadline: update.deadline } : {}),
            ...(kind === 'interview' && update.interviewAt ? { interviewAt: update.interviewAt } : {}),
            ...(kind === 'interview' ? { detail: update.interviewRound } : kind === 'assessment' ? { detail: update.assessmentType } : {}),
          }, new Date(now));
        } catch (error) {
          console.error('Failed to queue the message about an employer email:', error);
        }
      };

      if (input.action === 'enrich') {
        const enriched = new Set<JobApplicationRecord>();
        for (const item of input.emails) {
          const known =
            state.pending.some((e) => emailMessageIds(e).includes(item.gmailMessageId)) ||
            Object.values(store.applications).some((a) =>
              (a.employerUpdates ?? []).some((e) => emailMessageIds(e).includes(item.gmailMessageId)),
            );
          if (!known) throw new Error('Enrichment requires a known relevant message ID');
          for (const application of Object.values(store.applications)) {
            for (const event of application.employerUpdates ?? []) {
              if (emailMessageIds(event).includes(item.gmailMessageId)) {
                Object.assign(event, eventDetails(item, event.receivedAt), { enrichedAt: now }, item.gmailThreadId ? { gmailThreadId: item.gmailThreadId } : {});
                enriched.add(application);
              }
            }
          }
          for (const candidate of state.pending) {
            if (emailMessageIds(candidate).includes(item.gmailMessageId)) {
              candidate.details = { ...candidate.details, ...eventDetails(item, candidate.receivedAt) };
              candidate.enrichedAt = now;
              if (item.gmailThreadId) candidate.gmailThreadId = item.gmailThreadId;
            }
          }
        }
        // Late details (a deadline, the OA link, notes, a round's name) belong in the notes of its open tasks too.
        for (const application of enriched) {
          const listing = listings.find((candidate) => candidate.id === application.listingId);
          try {
            if (listing) syncAssessmentTask(application, listing);
          } catch (error) {
            console.error('Failed to update the online assessment task:', error);
          }
          try {
            if (listing) refreshInterviewNotes(application, listing);
          } catch (error) {
            console.error('Failed to update the interview task:', error);
          }
        }
        foldSharedAssessmentTasks(store.applications, listings, now);
        return { emailUpdates: toEmailUpdatesView(state), applications: [...enriched] };
      }

      const unconfirmedSince = earliestUnconfirmedSubmit(store.applications);
      if (input.action === 'record') {
        const summary = { applied: 0, queued: 0, ignored: 0, skipped: 0 };
        const news: Parameters<typeof tell>[] = [];
        for (const email of input.emails) {
          const handled = state.processed[email.gmailMessageId];
          if (handled && !needsSecondLook(handled, unconfirmedSince)) {
            summary.skipped += 1;
            continue;
          }
          if (!email.relevant) {
            markEmailProcessed(state, email.gmailMessageId, { at: now, outcome: 'ignored' });
            summary.ignored += 1;
            continue;
          }
          const listing = trackable(email.listingId);
          // The agent only reports; whether an email is trusted enough to act on is decided here.
          const informational = isInformationalEvent(email);
          const confident =
            listing !== undefined &&
            (email.stage !== undefined || informational) &&
            email.confidence >= autoApplyConfidenceForStage(email.stage ?? 'assessment');
          // The company is certain and only the posting is not: what is urgent is acted on now, on the best guess.
          const postings = !confident && email.confidence >= JOB_EMAIL_UPDATE_GUESS_CONFIDENCE
            ? certainCompanyPostings(email, trackable) : null;
          let target = confident ? listing : undefined;
          let postingGuess: JobPostingGuess | undefined;
          let missedInvitation = false;
          if (postings && email.eventKind === 'verification-needed') {
            const there = postings.length > 1 ? postings : [postings[0], ...otherPostingsThere(postings[0], listings, trackable)];
            const id = verificationTarget(there.map((one) => ({ listingId: one.id, application: store.applications[one.id] })), email.receivedAt);
            target = there.find((one) => one.id === id);
          } else if (postings && guessKindOf({ stage: informational ? null : email.stage ?? null, eventKind: email.eventKind })) {
            const stageOf = (one: JobListing) => store.applications[one.id]?.employerStage;
            const reminder = email.eventKind === 'assessment-reminder';
            // A reminder is about an assessment already there; with none there, it is the first the Journal hears of it.
            target = (reminder && postings.find((one) => stageOf(one) === 'assessment')) || postings[0];
            missedInvitation = reminder && ['received', undefined].includes(stageOf(target));
            const others = postings.length > 1 ? postings.filter((one) => one !== target) : otherPostingsThere(target, listings, trackable);
            // His only application at that company leaves nothing to choose between.
            if (others.length > 0) postingGuess = { others: others.map((one) => one.id) };
          }
          if (target) {
            const update: EmployerUpdateInput = {
              ...eventDetails(email),
              ...(email.eventKind ? { enrichedAt: now } : {}),
              source: 'email',
              stage: missedInvitation ? 'assessment' : informational ? null : email.stage!,
              ...(missedInvitation ? { eventKind: 'stage-change' as const } : {}),
              receivedAt: email.receivedAt,
              gmailMessageId: email.gmailMessageId,
              ...(email.gmailThreadId ? { gmailThreadId: email.gmailThreadId } : {}),
              from: email.from,
              subject: email.subject,
              summary: email.summary,
              confidence: email.confidence,
              ...(postingGuess ? { postingGuess } : {}),
            };
            const { application, isNew } = apply(target.id, update);
            if (isNew) news.push([target, update, application]);
            markEmailProcessed(state, email.gmailMessageId, {
              at: now,
              outcome: 'applied',
              listingId: target.id,
            });
            summary.applied += 1;
            continue;
          }
          const suggestedListingIds = [...new Set([email.listingId, ...email.alternatives])].filter(
            (id): id is string => trackable(id) !== undefined,
          );
          const candidate = {
            ...(email.eventKind ? { enrichedAt: now } : {}),
            details: eventDetails(email),
            id: randomUUID(),
            gmailMessageId: email.gmailMessageId,
            ...(email.gmailThreadId ? { gmailThreadId: email.gmailThreadId } : {}),
            receivedAt: email.receivedAt,
            from: email.from,
            subject: email.subject,
            summary: email.summary,
            ...(email.stage ? { suggestedStage: email.stage } : {}),
            suggestedListingIds,
            confidence: email.confidence,
            reason: email.reason,
            createdAt: now,
          };
          const duplicate = state.pending.find(entry => sameCandidateEmail(entry, candidate));
          if (duplicate) {
            duplicate.emailMessageIds = [...new Set([...emailMessageIds(duplicate), email.gmailMessageId])];
            duplicate.details = { ...candidate.details, ...duplicate.details };
          } else state.pending.push(candidate);
          markEmailProcessed(state, email.gmailMessageId, { at: now, outcome: 'queued' });
          summary.queued += 1;
        }
        foldSharedAssessmentTasks(store.applications, listings, now);
        // After the fold, so the message opens the task that was kept.
        for (const one of news) tell(...one);
        for (const application of Object.values(store.applications)) {
          if (application.updatedAt === now) changed.set(application.listingId, application);
        }
        state.lastPolledAt = now;
        delete state.lastError;
        return {
          emailUpdates: toEmailUpdatesView(state),
          applications: [...changed.values()],
          summary,
        };
      }

      if (input.action === 'poll-failed') {
        state.lastError = { message: input.error, occurredAt: now };
      }

      if (input.action === 'resolve') {
        const candidate = state.pending.find((entry) => entry.id === input.candidateId);
        if (!candidate) throw new Error('Email update not found');
        const resolution = input.resolution;
        if (resolution.kind === 'apply') {
          const informational = isInformationalEvent(candidate.details);
          if(!informational&&!resolution.stage)throw new Error('Choose an employer stage');
          if (!trackable(resolution.listingId))
            throw new Error('Job posting not found among applied postings');
          apply(resolution.listingId, {
            ...candidate.details,
            source: 'email',
            stage: informational ? null : resolution.stage!,
            receivedAt: candidate.receivedAt,
            gmailMessageId: candidate.gmailMessageId,
            emailMessageIds: candidate.emailMessageIds,
            ...(candidate.gmailThreadId ? { gmailThreadId: candidate.gmailThreadId } : {}),
            from: candidate.from,
            subject: candidate.subject,
            summary: candidate.summary,
            confidence: candidate.confidence,
          });
          for (const id of emailMessageIds(candidate)) markEmailProcessed(state, id, {
            at: now,
            outcome: 'applied',
            listingId: resolution.listingId,
          });
        } else {
          for (const id of emailMessageIds(candidate)) markEmailProcessed(state, id, { at: now, outcome: 'ignored' });
        }
        state.pending = state.pending.filter((entry) => entry.id !== candidate.id);
      }

      if (input.action === 'fold-duplicates') {
        for (const application of Object.values(store.applications)) {
          const retained: NonNullable<JobApplicationRecord['employerUpdates']> = [];
          for (const event of application.employerUpdates ?? []) {
            const duplicate = event.source === 'email' && retained.find(item => item.source === 'email' && sameEmployerEmail(item, event));
            if (duplicate) foldEmployerEmail(duplicate, event);
            else retained.push(event);
          }
          if (application.employerUpdates && retained.length !== application.employerUpdates.length) {
            application.employerUpdates = retained;
            application.updatedAt = now;
            changed.set(application.listingId, application);
          }
        }
        const pending: typeof state.pending = [];
        for (const candidate of state.pending) {
          const duplicate = pending.find(item => sameCandidateEmail(item, candidate));
          if (duplicate) {
            duplicate.emailMessageIds = [...new Set([...emailMessageIds(duplicate), ...emailMessageIds(candidate)])];
            duplicate.details = { ...candidate.details, ...duplicate.details };
          } else pending.push(candidate);
        }
        state.pending = pending;
      }

      if (input.action === 'set-stage') {
        if (!trackable(input.listingId))
          throw new Error('Job posting not found among applied postings');
        apply(input.listingId, { source: 'manual', stage: input.stage, receivedAt: now });
      }

      if (input.action === 'confirm-posting') {
        const application = confirmPosting(store, listings, input, now);
        changed.set(application.listingId, application);
      }

      let left: string | undefined;
      if (input.action === 'move-posting') {
        if (!trackable(input.toListingId)) throw new PostingGuessError('Job posting not found among applied postings', 404);
        const moved = movePosting(store, listings, input, now);
        if (moved.stageChanged) stageChanged = true;
        // The employer wrote about this one: a Submit of it still waiting to be confirmed is.
        if (confirmSubmissionFromEmployerEmail(moved.to, now)) stageChanged = true;
        left = moved.left;
      }

      if (input.action === 'set-enabled') {
        state.enabled = input.enabled;
      }

      if (['resolve', 'fold-duplicates', 'set-stage', 'confirm-posting', 'move-posting'].includes(input.action)) {
        foldSharedAssessmentTasks(store.applications, listings, now);
        for (const application of Object.values(store.applications)) {
          if (application.updatedAt === now) changed.set(application.listingId, application);
        }
      }
      return { emailUpdates: toEmailUpdatesView(state), applications: [...changed.values()], ...(left ? { left } : {}) };
    });

    const followUps: Array<() => Promise<unknown>> = [];
    // A stage change queued a Simplify card move, or an employer wants the email verified: the worker picks it up now.
    if (stageChanged || verificationAsked) followUps.push(() => wakeJobApplicationWorkerIfEnabled());
    if (input.action === 'record') followUps.push(() => sendUrgentNotices());
    if (input.action === 'set-enabled') followUps.push(() => syncJobEmailUpdatesCron());
    // A new OA link (from an invitation, a reminder or late enrichment): OpenClaw previews it.
    else followUps.push(() => wakeAssessmentPreviewsIfDue({ force: true }));
    for (const followUp of followUps) {
      const run = () =>
        followUp().catch((error) => {
          console.error('Job email update follow-up failed:', error);
        });
      try {
        after(run);
      } catch {
        // No request scope (direct handler invocation): fire and forget.
        void run();
      }
    }
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update email updates';
    console.error('Error updating job email updates:', error);
    return NextResponse.json(
      { success: false, error: message },
      { status: error instanceof PostingGuessError ? error.status : /not found/i.test(message) ? 404 : 500 },
    );
  }
}
