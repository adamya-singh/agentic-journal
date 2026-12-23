'use client';

/* eslint-disable @next/next/no-img-element -- screenshots use private dynamic URLs and must retain original resolution */

import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Images,
  Loader2,
  MonitorPlay,
  X,
} from 'lucide-react';
import type {
  JobApplicationAnswer,
  JobApplicationQuestion,
  JobApplicationRecord,
  JobApplicationResumeVariant,
  JobApplicationScreenshotCapture,
  JobListing,
  JobApplicationVerification,
  JobEmployerStage,
  JobEmployerUpdate,
} from '@/lib/types';
import { isInformationalEvent, JOB_EMPLOYER_STAGE_LABELS, type JobEmailUpdateRequest } from '@/lib/job-email-updates';
import { EmployerStageBadge } from './EmployerStageBadge';
import { SUBMISSION_CONFIRM_PROMPT } from '@/lib/job-application-cancellation';
import { describeResumeMatch } from '@/lib/job-resume-match';
import { OpenClawBrowserViewer } from './OpenClawBrowserViewer';

export interface JobApplicationResponseInput {
  questionId: string;
  answer?: JobApplicationAnswer;
  skip?: boolean;
}

interface JobApplicationModalProps {
  listing: JobListing;
  application: JobApplicationRecord;
  onClose: () => void;
  onEmailUpdate?: (request: JobEmailUpdateRequest) => Promise<void>;
  /** Every posting, to name the ones an employer email could also be for. */
  listings?: JobListing[];
  onSave: (
    listingId: string,
    resumeVariant: JobApplicationResumeVariant,
    responses: JobApplicationResponseInput[],
    options?: { submittedByHand?: boolean },
  ) => Promise<{
    success: boolean;
    application?: JobApplicationRecord;
    worker?: { queued?: boolean; enabled?: boolean };
  } | void>;
}

interface AnswerDraft {
  answers: Record<string, JobApplicationAnswer>;
  skipped: string[];
  savedAt: string;
}

function draftKey(listingId: string): string {
  return `job-app-draft:${listingId}`;
}

const STATUS_LABELS: Record<JobApplicationRecord['status'], string> = {
  unstarted: 'Unstarted',
  'in-progress': 'In progress',
  'awaiting-user-input': 'Awaiting your input',
  submitted: 'Submitted',
  closed: 'Closed',
};

export function JobApplicationModal({
  listing,
  application,
  onClose,
  onSave,
  onEmailUpdate,
  listings,
}: JobApplicationModalProps) {
  // A redo is OpenClaw's to redraft, not a blank for Adamya, unless he chooses to write it himself.
  const [writingRedos, setWritingRedos] = React.useState<Set<string>>(new Set());
  const redoQuestions = application.questions.filter(
    (question) => question.resolution === 'pending' && question.redoRequest && !writingRedos.has(question.id),
  );
  const pendingQuestions = application.questions.filter(
    (question) => question.resolution === 'pending' && (!question.redoRequest || writingRedos.has(question.id)),
  );
  const [resumeVariant, setResumeVariant] = React.useState<JobApplicationResumeVariant>(
    application.resumeOverride ?? application.resumeVariant,
  );
  const [answers, setAnswers] = React.useState<Record<string, JobApplicationAnswer>>(() =>
    Object.fromEntries(
      pendingQuestions.flatMap((question) => {
        const value = question.answer ?? question.suggestion?.answer;
        return value === undefined ? [] : [[question.id, value]];
      }),
    ),
  );
  const [skipped, setSkipped] = React.useState<Set<string>>(new Set());
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saveNotice, setSaveNotice] = React.useState<string | null>(null);
  const [browserOpen, setBrowserOpen] = React.useState(false);
  const browserOpenRef = React.useRef(false);
  browserOpenRef.current = browserOpen;
  const manualSteps = pendingQuestions.filter((question) => question.kind === 'action');
  // Nothing to answer, only things to do: the wording below says "step", not "question".
  const onlyManualSteps = manualSteps.length > 0 && manualSteps.length === pendingQuestions.length;

  const backdropArmedRef = React.useRef(false);

  // Dirty tracking: the seeded initial state, snapshotted once. A restored
  // draft intentionally counts as dirty (it differs from the seed).
  const initialStateRef = React.useRef<string | null>(null);
  const serializeState = React.useCallback(
    (a: Record<string, JobApplicationAnswer>, s: Set<string>) =>
      JSON.stringify([a, [...s].sort()]),
    [],
  );
  if (initialStateRef.current === null) {
    initialStateRef.current = serializeState(answers, skipped);
  }
  const isDirty = serializeState(answers, skipped) !== initialStateRef.current;
  const isDirtyRef = React.useRef(isDirty);
  isDirtyRef.current = isDirty;

  // Restore a local draft for still-pending questions (drafts win over seeds).
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftKey(listing.id));
      if (!raw) return;
      const draft = JSON.parse(raw) as AnswerDraft;
      const pendingIds = new Set(
        application.questions
          .filter((question) => question.resolution === 'pending')
          .map((question) => question.id),
      );
      setAnswers((current) => {
        const next = { ...current };
        for (const [id, value] of Object.entries(draft.answers ?? {})) {
          if (pendingIds.has(id)) next[id] = value;
        }
        return next;
      });
      setSkipped(
        (current) =>
          new Set([...current, ...(draft.skipped ?? []).filter((id) => pendingIds.has(id))]),
      );
    } catch {
      // Corrupt draft — ignore.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once per mount
  }, []);

  // Persist a draft (debounced) whenever local edits exist.
  React.useEffect(() => {
    if (!isDirty) return;
    const timer = setTimeout(() => {
      try {
        const draft: AnswerDraft = {
          answers,
          skipped: [...skipped],
          savedAt: new Date().toISOString(),
        };
        window.localStorage.setItem(draftKey(listing.id), JSON.stringify(draft));
      } catch {
        // Best-effort persistence.
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [answers, skipped, isDirty, listing.id]);

  const clearDraft = React.useCallback(() => {
    try {
      window.localStorage.removeItem(draftKey(listing.id));
    } catch {
      // ignore
    }
  }, [listing.id]);

  const requestClose = React.useCallback(() => {
    if (isDirtyRef.current) {
      const discard = window.confirm(
        'You have unsaved answers. Close anyway? (They are kept as a local draft and will be restored next time.)',
      );
      if (!discard) return;
    }
    onClose();
  }, [onClose]);

  React.useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      // Escape inside OpenClaw's browser belongs to the page.
      if (event.key === 'Escape' && !browserOpenRef.current) requestClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [requestClose]);

  const unresolvedQuestions = pendingQuestions.filter(
    (question) => !skipped.has(question.id) && !hasAnswer(answers[question.id]),
  );
  const answeredCount = pendingQuestions.length - unresolvedQuestions.length;
  const requiredRemaining = unresolvedQuestions.filter((question) => question.required).length;

  const focusQuestion = React.useCallback((questionId: string, scroll: boolean) => {
    const element = document.querySelector(`[data-question-id="${questionId}"]`);
    if (!element) return;
    if (scroll) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const input = element.querySelector('input, textarea, select') as HTMLElement | null;
    input?.focus?.({ preventScroll: true });
  }, []);

  const jumpToNextUnanswered = () => {
    const target = unresolvedQuestions[0];
    if (target) focusQuestion(target.id, true);
  };

  // Focus the first unanswered field on open (no scroll — the modal opens at top).
  React.useEffect(() => {
    const first = pendingQuestions.find(
      (question) => !skipped.has(question.id) && !hasAnswer(answers[question.id]),
    );
    if (first) focusQuestion(first.id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, []);

  // Starts from the draft he sent back, so he can edit rather than retype it.
  const writeRedoMyself = (question: JobApplicationQuestion) => {
    setWritingRedos((current) => new Set(current).add(question.id));
    const previous = question.redoRequest?.previousAnswer;
    if (previous !== undefined) {
      setAnswers((current) => (hasAnswer(current[question.id]) ? current : { ...current, [question.id]: previous }));
    }
    window.setTimeout(() => focusQuestion(question.id, true), 0);
  };

  const acceptSuggestions = () => {
    setAnswers((current) => {
      const next = { ...current };
      for (const question of pendingQuestions) {
        if (question.suggestion) next[question.id] = question.suggestion.answer;
      }
      return next;
    });
    setSkipped((current) => {
      const next = new Set(current);
      pendingQuestions.forEach((question) => {
        if (question.suggestion) next.delete(question.id);
      });
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      const responses = pendingQuestions.flatMap<JobApplicationResponseInput>((question) => {
        if (skipped.has(question.id)) {
          return [{ questionId: question.id, skip: true }];
        }
        const answer = answers[question.id];
        if (!hasAnswer(answer)) return [];
        return [{ questionId: question.id, answer }];
      });
      const result = await onSave(listing.id, resumeVariant, responses);
      const updated = result && 'application' in result ? result.application : undefined;
      const remaining = updated
        ? updated.questions.filter((question) => question.resolution === 'pending' && !question.redoRequest).length
        : 0;

      if (remaining === 0) {
        clearDraft();
        onClose();
        return;
      }

      // Partial save: stay open, prune resolved ids from local state, and say
      // plainly that the worker only resumes when everything is answered.
      const stillPending = new Set(
        updated!.questions
          .filter((question) => question.resolution === 'pending' && !question.redoRequest)
          .map((question) => question.id),
      );
      setAnswers((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => stillPending.has(id))),
      );
      setSkipped((current) => new Set([...current].filter((id) => stillPending.has(id))));
      initialStateRef.current = null; // re-snapshot on next render against pruned state
      setSaveNotice(
        `Saved ${responses.length} — ${remaining} question${remaining === 1 ? '' : 's'} remaining. The worker resumes only when all questions are answered or skipped.`,
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save answers');
    } finally {
      setSaving(false);
    }
  };

  // Whatever the worker was stuck on is done: resume it (a pending "was it
  // submitted?" becomes a retry, since Adamya just looked and it wasn't).
  const handBackFromBrowser = async () => {
    const responses = manualSteps.map((question) => ({
      questionId: question.id,
      answer: question.prompt === SUBMISSION_CONFIRM_PROMPT ? 'retry' : 'Done in OpenClaw’s browser',
    }));
    await onSave(listing.id, resumeVariant, responses);
    setBrowserOpen(false);
  };

  const submittedFromBrowser = async () => {
    await onSave(listing.id, resumeVariant, [], { submittedByHand: true });
    clearDraft();
    setBrowserOpen(false);
    onClose();
  };

  return (
    <>
    {browserOpen && (
      <OpenClawBrowserViewer
        listingId={listing.id}
        heading={`${listing.company} · ${listing.positionTitle}`}
        task={manualSteps[0]?.prompt}
        onHandBack={handBackFromBrowser}
        onSubmittedByHand={submittedFromBrowser}
        onClose={() => setBrowserOpen(false)}
      />
    )}
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-application-title"
      onMouseDown={(event) => {
        // Only arm backdrop-close when the press STARTED on the backdrop, so a
        // text-selection drag that ends outside the panel can't close the modal.
        backdropArmedRef.current = event.target === event.currentTarget;
      }}
      onMouseUp={(event) => {
        if (backdropArmedRef.current && event.target === event.currentTarget) {
          requestClose();
        }
        backdropArmedRef.current = false;
      }}
    >
      <div className="max-h-[96dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-white shadow-2xl dark:bg-slate-900 sm:max-w-3xl sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
              {application.cancelledAt ? 'Cancelled by you' : STATUS_LABELS[application.status]}
            </p>
            <h2
              id="job-application-title"
              className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {listing.positionTitle}
            </h2>
            <p className="truncate text-sm text-slate-500 dark:text-slate-400">{listing.company}</p>
            {pendingQuestions.length > 0 && (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium">
                  {answeredCount} of {pendingQuestions.length} answered
                </span>
                {requiredRemaining > 0 && (
                  <span className="text-amber-600 dark:text-amber-400">
                    · {requiredRemaining} required remaining
                  </span>
                )}
                {unresolvedQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={jumpToNextUnanswered}
                    className="font-medium text-indigo-600 hover:underline dark:text-indigo-300"
                  >
                    Next unanswered ↓
                  </button>
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Close application"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 px-5 py-5">
          <section className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/40 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Resume
              <select
                value={resumeVariant}
                onChange={(event) =>
                  setResumeVariant(event.target.value as JobApplicationResumeVariant)
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm max-sm:text-base dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="swe">Software engineering</option>
                <option value="mle">Machine learning</option>
              </select>
            </label>
            <div className="text-sm">
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
                <dt className="text-slate-500 dark:text-slate-400">Attempts</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-100">{application.attemptCount}</dd>
                <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-100">{formatDateTime(application.updatedAt)}</dd>
                {application.resumeMatch && (
                  <>
                    <dt className="text-slate-500 dark:text-slate-400">Simplify match</dt>
                    <dd
                      className="font-medium text-slate-800 dark:text-slate-100"
                      title={`Simplify's resume match score for this posting${application.resumeMatch.resumeName ? `, scored on ${application.resumeMatch.resumeName}` : ''}, read ${formatDateTime(application.resumeMatch.recordedAt)}`}
                    >
                      {describeResumeMatch(application.resumeMatch)}
                      {application.resumeMatch.missingKeywords?.length ? (
                        <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">
                          Missing: {application.resumeMatch.missingKeywords.join(', ')}
                        </span>
                      ) : null}
                    </dd>
                  </>
                )}
              </dl>
              {(application.canonicalApplicationUrl || listing.link) && (
                <a
                  href={application.canonicalApplicationUrl || listing.link}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-300"
                >
                  Open application <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </section>

          {application.status === 'submitted' && (
            <div className="flex gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <strong>
                  Submitted
                  {application.submittedAt ? ` ${formatDateTime(application.submittedAt)}` : ''}
                </strong>
                {application.submissionEvidence?.message && (
                  <p className="mt-0.5 break-words">{application.submissionEvidence.message}</p>
                )}
                {application.submissionEvidence?.url && (
                  <a
                    href={application.submissionEvidence.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-300"
                  >
                    View confirmation <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          )}

          {application.verification && <VerificationNote verification={application.verification} running={Boolean(application.lease)} />}

          {(application.status === 'submitted' || (application.employerUpdates?.length ?? 0) > 0) && (
            <EmployerUpdatesSection application={application} onEmailUpdate={onEmailUpdate} listings={listings} />
          )}

          {application.status === 'closed' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-300">
              <strong className="text-slate-700 dark:text-slate-200">
                {application.cancelledAt ? 'Cancelled by you' : 'Closed'}
                {application.closedAt ? ` ${formatDateTime(application.closedAt)}` : ''}
              </strong>
              {application.closedReason && (
                <p className="mt-0.5 break-words">{application.closedReason}</p>
              )}
            </div>
          )}

          {application.lastError && (
            <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <strong>{application.lastError.code}</strong>
                <p>{application.lastError.message}</p>
                {(application.errorHistory?.length ?? 0) > 1 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-semibold">
                      Last {application.errorHistory!.length} failed runs
                      {application.failureStreak ? ` · ${application.failureStreak} in a row` : ''}
                    </summary>
                    <ol className="mt-2 space-y-2 text-xs">
                      {application.errorHistory!.slice().reverse().map((event, index) => (
                        <li key={`${event.occurredAt}-${index}`} className="border-l-2 border-red-200 pl-2 dark:border-red-900">
                          <p className="font-medium">
                            {formatDateTime(event.occurredAt)} · attempt {event.attempt} ·{' '}
                            {event.source === 'recovery' ? 'never reported back' : 'OpenClaw reported'} · {event.code}
                          </p>
                          <p className="break-words opacity-90">{event.message}</p>
                          {event.lastStep && !event.message.includes(event.lastStep) && (
                            <p className="opacity-75">Last step: {event.lastStep}</p>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            </div>
          )}

          {manualSteps.length > 0 && application.status !== 'submitted' && application.status !== 'closed' && (
            <div className="flex flex-col gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 sm:flex-row sm:items-center dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-indigo-900 dark:text-indigo-100">
                  {manualSteps.some((question) => question.prompt === SUBMISSION_CONFIRM_PROMPT)
                    ? 'Check the page OpenClaw submitted from'
                    : 'OpenClaw needs you to do this step in its browser'}
                </p>
                <p className="mt-0.5 text-indigo-800/80 dark:text-indigo-200/80">
                  Opens OpenClaw’s own browser here, on the page it stopped at. Sign-ins you finish there carry over to its next try.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBrowserOpen(true)}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <MonitorPlay className="h-4 w-4" /> Open OpenClaw’s browser
              </button>
            </div>
          )}

          {redoQuestions.length > 0 && (
            <section className="rounded-xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-900/60 dark:bg-violet-950/30">
              <h3 className="flex items-center gap-2 font-semibold text-violet-900 dark:text-violet-100">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                OpenClaw is redrafting {redoQuestions.length === 1 ? 'an answer' : `${redoQuestions.length} answers`}
              </h3>
              <p className="mt-0.5 text-sm text-violet-800/80 dark:text-violet-200/80">
                It writes a new draft from your note and sends it to Approve before submit on the Jobs board. Nothing is needed from you here.
              </p>
              <ul className="mt-3 space-y-2">
                {redoQuestions.map((question) => (
                  <li key={question.id} className="rounded-lg bg-white/70 p-3 text-sm dark:bg-slate-900/60">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{question.prompt}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-slate-600 dark:text-slate-300">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">You said </span>
                      {question.redoRequest?.instructions}
                    </p>
                    <button
                      type="button"
                      onClick={() => writeRedoMyself(question)}
                      className="mt-2 text-xs font-semibold text-violet-700 hover:underline dark:text-violet-300"
                    >
                      Write it myself instead
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  {onlyManualSteps
                    ? manualSteps.length === 1 ? 'The step OpenClaw needs from you' : 'The steps OpenClaw needs from you'
                    : 'Remaining questions'}
                </h3>
                {pendingQuestions.some((question) => !question.required) && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Optional questions must be answered or explicitly skipped.
                  </p>
                )}
              </div>
              {pendingQuestions.some((question) => question.suggestion) && (
                <button
                  type="button"
                  onClick={acceptSuggestions}
                  className="h-9 rounded-md border border-indigo-200 bg-indigo-50 px-3 text-sm font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200"
                >
                  Accept suggestions
                </button>
              )}
            </div>

            {pendingQuestions.length === 0 ? (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> No questions need your input.
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {pendingQuestions.map((question) => (
                  <div key={question.id} data-question-id={question.id}>
                    <QuestionField
                      question={question}
                      listingId={listing.id}
                    value={answers[question.id]}
                    skipped={skipped.has(question.id)}
                    onChange={(value) => {
                      setAnswers((current) => ({ ...current, [question.id]: value }));
                      setSkipped((current) => {
                        const next = new Set(current);
                        next.delete(question.id);
                        return next;
                      });
                    }}
                      onSkip={(skip) => {
                        setSkipped((current) => {
                          const next = new Set(current);
                          if (skip) next.add(question.id);
                          else next.delete(question.id);
                          return next;
                        });
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>

          <ApplicationScreenshotGallery listingId={listing.id} application={application} />

          {application.statusHistory.length > 0 && (
            <details className="rounded-lg border border-slate-200 p-4 text-sm dark:border-slate-700">
              <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-200">
                Progress history
              </summary>
              <ol className="mt-3 space-y-2 text-slate-600 dark:text-slate-300">
                {application.statusHistory
                  .slice()
                  .reverse()
                  .map((entry, index) => (
                    <li key={`${entry.changedAt}-${index}`} className="flex justify-between gap-4">
                      <span>{STATUS_LABELS[entry.status]}</span>
                      <time>{formatDateTime(entry.changedAt)}</time>
                    </li>
                  ))}
              </ol>
            </details>
          )}

          {saveNotice && (
            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {saveNotice}
            </div>
          )}
          {error && <p className="text-sm font-medium text-red-600 dark:text-red-300">{error}</p>}
        </div>

        {application.status !== 'submitted' && application.status !== 'closed' && (
          <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {unresolvedQuestions.length > 0
                ? onlyManualSteps
                  ? `${unresolvedQuestions.length} step${unresolvedQuestions.length === 1 ? '' : 's'} still to do`
                  : `${unresolvedQuestions.length} question${unresolvedQuestions.length === 1 ? '' : 's'} still unanswered`
                : pendingQuestions.length > 0
                  ? onlyManualSteps ? 'Saving sends the application back to OpenClaw' : 'All questions answered. Saving resumes the worker'
                  : redoQuestions.length > 0
                    ? 'Nothing needed from you while OpenClaw redrafts'
                    : ''}
            </p>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {unresolvedQuestions.length > 0
                ? onlyManualSteps ? `Save (${unresolvedQuestions.length} step${unresolvedQuestions.length === 1 ? '' : 's'} left)` : `Save answers (${unresolvedQuestions.length} remaining)`
                : pendingQuestions.length === 0 && redoQuestions.length > 0
                  ? 'Save resume choice'
                  : 'Save & resume application'}
            </button>
          </div>
        )}
      </div>
    </div>
    </>
  );
}

function ApplicationScreenshotGallery({
  listingId,
  application,
}: {
  listingId: string;
  application: JobApplicationRecord;
}) {
  const captures = [
    ...(application.screenshotCapture
      ? [{ capture: application.screenshotCapture, complete: true }]
      : []),
    ...(application.incompleteScreenshotCapture
      ? [{ capture: application.incompleteScreenshotCapture, complete: false }]
      : []),
  ];
  const images = captures.flatMap(({ capture, complete }) =>
    capture.screenshots.map((screenshot) => ({ capture, complete, screenshot })),
  );
  const [selectedIndex, setSelectedIndex] = React.useState<number | null>(null);
  const [failedImages, setFailedImages] = React.useState<Set<string>>(new Set());
  const selected = selectedIndex === null ? undefined : images[selectedIndex];

  React.useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setSelectedIndex(null);
      }
      if (event.key === 'ArrowLeft')
        setSelectedIndex((current) =>
          current === null ? null : (current - 1 + images.length) % images.length,
        );
      if (event.key === 'ArrowRight')
        setSelectedIndex((current) => (current === null ? null : (current + 1) % images.length));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [images.length, selected]);

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">
            Application screenshots
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Filled application pages captured before submission.
          </p>
        </div>
        {application.incompleteScreenshotCapture ? (
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800">
            Incomplete
          </span>
        ) : application.screenshotCapture ? (
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-800">
            Complete
          </span>
        ) : null}
      </div>

      {captures.length === 0 ? (
        <div className="mt-3 flex gap-3 rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          <Images className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {application.status === 'submitted'
              ? 'This application was submitted before screenshot capture was available.'
              : 'Screenshots will appear here after the automation fills the application.'}
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-5">
          {captures.map(({ capture, complete }) => (
            <ScreenshotCaptureSection
              key={capture.id}
              listingId={listingId}
              capture={capture}
              complete={complete}
              failedImages={failedImages}
              onImageError={(url) => setFailedImages((current) => new Set(current).add(url))}
              onSelect={(screenshotId) =>
                setSelectedIndex(images.findIndex((item) => item.screenshot.id === screenshotId))
              }
            />
          ))}
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-slate-950/95 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Application screenshot ${selectedIndex! + 1} of ${images.length}`}
          onMouseDown={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) setSelectedIndex(null);
          }}
        >
          <div className="mb-3 flex items-center justify-between gap-3 text-white">
            <div className="min-w-0">
              <p className="truncate font-semibold">{selected.screenshot.label}</p>
              <p className="text-xs text-slate-300">
                Page {selected.screenshot.pageNumber}
                {pageSegmentCount(selected.capture, selected.screenshot.pageNumber) > 1
                  ? ` · Segment ${selected.screenshot.segmentNumber}`
                  : ''}{' '}
                · {selectedIndex! + 1} of {images.length}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <a
                href={screenshotUrl(listingId, selected.screenshot.id)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-white/10"
                aria-label="Open full-resolution screenshot in a new tab"
              >
                <ExternalLink className="h-5 w-5" />
              </a>
              <button
                type="button"
                onClick={() => setSelectedIndex(null)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-white/10"
                aria-label="Close screenshot viewer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center">
            <img
              src={screenshotUrl(listingId, selected.screenshot.id)}
              alt={`${selected.screenshot.label}, page ${selected.screenshot.pageNumber}`}
              className="max-h-full max-w-full rounded-md object-contain"
            />
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIndex((selectedIndex! - 1 + images.length) % images.length)
                  }
                  className="absolute left-0 inline-flex h-11 w-11 items-center justify-center rounded-full bg-slate-950/70 text-white hover:bg-slate-900"
                  aria-label="Previous screenshot"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIndex((selectedIndex! + 1) % images.length)}
                  className="absolute right-0 inline-flex h-11 w-11 items-center justify-center rounded-full bg-slate-950/70 text-white hover:bg-slate-900"
                  aria-label="Next screenshot"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function ScreenshotCaptureSection({
  listingId,
  capture,
  complete,
  failedImages,
  onImageError,
  onSelect,
}: {
  listingId: string;
  capture: JobApplicationScreenshotCapture;
  complete: boolean;
  failedImages: Set<string>;
  onImageError: (url: string) => void;
  onSelect: (screenshotId: string) => void;
}) {
  const pages = capture.screenshots.reduce((grouped, screenshot) => {
    const page = grouped.get(screenshot.pageNumber) ?? [];
    page.push(screenshot);
    grouped.set(screenshot.pageNumber, page);
    return grouped;
  }, new Map<number, JobApplicationScreenshotCapture['screenshots']>());
  return (
    <div
      className={`rounded-xl border p-4 ${
        complete
          ? 'border-slate-200 dark:border-slate-700'
          : 'border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="font-semibold text-slate-800 dark:text-slate-200">
          {complete ? 'Latest complete capture' : 'Incomplete capture'}
        </p>
        <time className="text-xs text-slate-500 dark:text-slate-400">
          {formatDateTime(capture.completedAt ?? capture.failedAt ?? capture.startedAt)}
        </time>
      </div>
      {!complete && capture.error && (
        <div className="mt-3 flex gap-2 text-sm text-amber-800 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{capture.error}</p>
        </div>
      )}
      {capture.screenshots.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          No application pages were saved before capture stopped.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {[...pages.entries()]
            .sort(([first], [second]) => first - second)
            .map(([pageNumber, screenshots]) => (
              <div key={pageNumber}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Page {pageNumber} · {screenshots[0]?.label}
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {screenshots
                    .slice()
                    .sort((first, second) => first.segmentNumber - second.segmentNumber)
                    .map((screenshot) => {
                      const url = screenshotUrl(listingId, screenshot.id);
                      return (
                        <button
                          key={screenshot.id}
                          type="button"
                          onClick={() => onSelect(screenshot.id)}
                          className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100 text-left transition hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                        >
                          {failedImages.has(url) ? (
                            <span className="flex aspect-[4/3] items-center justify-center p-3 text-center text-xs text-red-600 dark:text-red-300">
                              Screenshot could not be loaded
                            </span>
                          ) : (
                            <img
                              src={url}
                              alt={`${screenshot.label}, page ${pageNumber}, segment ${screenshot.segmentNumber}`}
                              loading="lazy"
                              onError={() => onImageError(url)}
                              className="aspect-[4/3] w-full object-cover object-top"
                            />
                          )}
                          <span className="block truncate px-2 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                            {screenshots.length > 1
                              ? `Segment ${screenshot.segmentNumber}`
                              : screenshot.label}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function screenshotUrl(listingId: string, screenshotId: string): string {
  return `/api/jobs/applications/screenshots/${encodeURIComponent(listingId)}/${encodeURIComponent(screenshotId)}`;
}

function pageSegmentCount(capture: JobApplicationScreenshotCapture, pageNumber: number): number {
  return capture.screenshots.filter((screenshot) => screenshot.pageNumber === pageNumber).length;
}

// One look for every choice row and text field in the window.
const CHOICE_ROW =
  'flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1 text-sm text-slate-700 hover:bg-slate-50 has-[:checked]:bg-indigo-50 has-[:checked]:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800/60 dark:has-[:checked]:bg-indigo-950/40 dark:has-[:checked]:text-slate-50';
const TEXT_FIELD =
  'w-full rounded-md border border-slate-300 bg-white px-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 max-sm:text-base dark:border-slate-700 dark:bg-slate-950';

function QuestionField({
  question,
  listingId,
  value,
  skipped,
  onChange,
  onSkip,
}: {
  question: JobApplicationQuestion;
  listingId: string;
  value?: JobApplicationAnswer;
  skipped: boolean;
  onChange: (answer: JobApplicationAnswer) => void;
  onSkip: (skip: boolean) => void;
}) {
  const isSubmissionConfirmation =
    question.prompt === SUBMISSION_CONFIRM_PROMPT;
  return (
    <fieldset
      className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"
      disabled={skipped}
    >
      <legend className="px-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
        {question.prompt} {question.required ? <span className="text-red-500" aria-label="required">*</span> : null}
      </legend>
      {question.helpText && (
        <p className="mb-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{question.helpText}</p>
      )}
      {question.occurrences && question.occurrences > 1 && (
        <p className="mb-3 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          OpenClaw ran into this {question.occurrences} times
          {question.firstDiscoveredAt ? ` since ${formatDateTime(question.firstDiscoveredAt)}` : ''}
        </p>
      )}
      {question.suggestion && (
        <p className="mb-2 inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-950/40 dark:text-violet-200">
          Autofilled suggestion · {Math.round(question.suggestion.confidence * 100)}%
        </p>
      )}
      {question.bankMatch && question.bankMatch.usable && (
        <button
          type="button"
          onClick={() => onChange(question.bankMatch!.answer)}
          className="mb-2 block max-w-full truncate rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-left text-xs font-medium text-teal-700 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200 dark:hover:bg-teal-900/50"
          title={question.bankMatch.scope === 'context'
            ? 'The answer you gave for another job; check it fits this one'
            : 'Fill with your previously saved answer'}
        >
          {question.bankMatch.scope === 'context' && question.bankMatch.context
            ? `Use what you told ${question.bankMatch.context.company}: `
            : 'Use previous answer: '}
          “{formatAnswerPreview(question.bankMatch.answer)}”
        </button>
      )}
      {question.bankMatch && !question.bankMatch.usable && (
        <p className="mb-2 text-xs italic text-slate-400 dark:text-slate-500">
          You previously answered a similar question: “{formatAnswerPreview(question.bankMatch.answer)}” (options differ here)
        </p>
      )}
      {question.kind === 'single-select' && question.options ? (
        <div className="-mx-2">
          {question.options.map((option) => (
            <label
              key={option.value}
              className={CHOICE_ROW}
            >
              <input
                type="radio"
                name={question.id}
                value={option.value}
                checked={value === option.value}
                onChange={() => onChange(option.value)}
                className="mt-0.5 accent-indigo-600"
              />
              {option.label}
            </label>
          ))}
        </div>
      ) : question.kind === 'multi-select' && question.options ? (
        <div className="-mx-2">
          {question.options.map((option) => {
            const selected = Array.isArray(value) ? value : [];
            return (
              <label
                key={option.value}
                className={CHOICE_ROW}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(option.value)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...selected, option.value]
                        : selected.filter((item) => item !== option.value),
                    )
                  }
                  className="mt-0.5 accent-indigo-600"
                />
                {option.label}
              </label>
            );
          })}
        </div>
      ) : isSubmissionConfirmation ? (
        <select
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm max-sm:text-base dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="">Choose…</option>
          <option value="submitted">It was submitted</option>
          <option value="retry">It was not submitted; retry</option>
        </select>
      ) : question.kind === 'file' ? (
        <FileAnswerField
          listingId={listingId}
          questionId={question.id}
          value={typeof value === 'string' ? value : undefined}
          onChange={onChange}
          onClear={() => onChange('')}
        />
      ) : question.kind === 'action' ? (
        // A step he does himself, not a question: one press marks it done, and the box is only for a note.
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onChange(hasAnswer(value) ? '' : 'Done')}
              aria-pressed={hasAnswer(value)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium ${
                hasAnswer(value)
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" /> {hasAnswer(value) ? 'Marked as done' : 'I’ve done this'}
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {hasAnswer(value) ? 'Save to send the application back to OpenClaw.' : 'Do it in OpenClaw’s browser above, then mark it here.'}
            </span>
          </div>
          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            Note for OpenClaw (optional)
            <textarea
              value={typeof value === 'string' && value !== 'Done' ? value : ''}
              onChange={(event) => onChange(event.target.value)}
              rows={2}
              placeholder="What you did, or why it could not be done"
              className={`mt-1 ${TEXT_FIELD} py-2`}
            />
          </label>
        </div>
      ) : question.multiline ? (
        <textarea
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          rows={3}
          className={`${TEXT_FIELD} py-2`}
        />
      ) : (
        <input
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          className={`h-10 ${TEXT_FIELD}`}
        />
      )}
      {!question.required && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            className="accent-indigo-600"
            checked={skipped}
            onChange={(event) => onSkip(event.target.checked)}
          />{' '}
          Skip this optional question
        </label>
      )}
      {(question.section || question.pageUrl) && (
        <p className="mt-3 text-xs text-slate-400">{question.section || 'Application page'}</p>
      )}
    </fieldset>
  );
}

const FILE_ANSWER_PATTERN =
  /^file:([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([A-Za-z0-9._-]{1,100})$/i;

function parseFileAnswerClient(answer: unknown): { uploadId: string; fileName: string } | null {
  if (typeof answer !== 'string') return null;
  const match = FILE_ANSWER_PATTERN.exec(answer);
  return match ? { uploadId: match[1], fileName: match[2] } : null;
}

function FileAnswerField({
  listingId,
  questionId,
  value,
  onChange,
  onClear,
}: {
  listingId: string;
  questionId: string;
  value?: string;
  onChange: (answer: string) => void;
  onClear: () => void;
}) {
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const parsed = parseFileAnswerClient(value);

  const handleFile = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append('listingId', listingId);
      formData.append('questionId', questionId);
      formData.append('file', file);
      const response = await fetch('/api/jobs/applications/files', {
        method: 'POST',
        body: formData,
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Upload failed');
      }
      onChange(data.reference);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.docx"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) handleFile(file);
        }}
      />
      {parsed ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950/40">
          <Images className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="min-w-0 truncate font-medium text-slate-800 dark:text-slate-100">
            {parsed.fileName}
          </span>
          <a
            href={`/api/jobs/applications/files/${encodeURIComponent(parsed.uploadId)}/${encodeURIComponent(parsed.fileName)}`}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-300"
          >
            view
          </a>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="text-xs font-medium text-slate-500 hover:underline dark:text-slate-300"
          >
            Replace
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={uploading}
            className="ml-auto text-slate-400 hover:text-red-500"
            title="Remove file"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="inline-flex h-10 items-center gap-2 rounded-md border border-dashed border-slate-300 bg-white px-3 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Images className="h-4 w-4" />}
          {uploading ? 'Uploading…' : 'Choose a file… (PDF, image, or docx · max 25 MB)'}
        </button>
      )}
      {uploadError && (
        <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-300">{uploadError}</p>
      )}
    </div>
  );
}

function hasAnswer(answer: JobApplicationAnswer | undefined): answer is JobApplicationAnswer {
  return typeof answer === 'string'
    ? answer.trim().length > 0
    : Array.isArray(answer) && answer.length > 0;
}

function formatAnswerPreview(answer: JobApplicationAnswer): string {
  const fileRef = parseFileAnswerClient(answer);
  const text = fileRef ? fileRef.fileName : Array.isArray(answer) ? answer.join(', ') : answer;
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/** An email that changes no stage says what it is instead. */
const informationalLabel = (update: JobEmployerUpdate): string | undefined => (isInformationalEvent(update)
  ? { 'assessment-reminder': 'Assessment reminder', 'still-reviewing': 'Still reviewing', 'verification-needed': 'Verify your email' }[update.eventKind as string]
  : undefined);

const EMPLOYER_STAGES = Object.keys(JOB_EMPLOYER_STAGE_LABELS) as JobEmployerStage[];

/** The employer asked him to verify his email after the submit: OpenClaw is on it, it is done, or it is his to do. */
function VerificationNote({ verification, running }: { verification: JobApplicationVerification; running: boolean }) {
  const { status, email, resolvedAt, evidence } = verification;
  const problem = verification.problem?.replace(/\.?$/, '.');
  if (status === 'verified') {
    return (
      <p className="flex gap-2 text-sm text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0 break-words">
          Email verified{resolvedAt ? ` ${formatDateTime(resolvedAt)}` : ''}{evidence ? `: ${evidence}` : ''}
        </span>
      </p>
    );
  }
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
      <strong>{status === 'needed' ? 'The employer wants your email verified' : verification.suspicious ? 'A suspicious email asks you to verify your address' : 'Verify your email yourself'}</strong>
      <p className="mt-0.5 break-words">
        {status === 'needed'
          ? running ? 'OpenClaw is doing it now.' : problem ? `OpenClaw tries again. Last time: ${problem}` : 'OpenClaw does it on its next run.'
          : `${verification.suspicious ? 'OpenClaw did not open it' : 'OpenClaw could not do it'}${problem ? `: ${problem}` : '.'}${verification.suspicious ? ' Do not press anything in it; check on the employer’s own site.' : ''}${verification.taskId ? ' There is a task for it in your list.' : ''}`}
      </p>
      <p className="mt-0.5 break-words text-xs opacity-80">Asked {formatDateTime(email.receivedAt)}{email.subject ? ` in “${email.subject}”` : ''}</p>
    </div>
  );
}

/** An email whose posting was a guess: it is this one, or it moves to another. Said in a line once it is settled. */
function PostingGuessNote({
  update, listingId, listings, saving, onRequest,
}: {
  update: JobEmployerUpdate;
  listingId: string;
  listings: JobListing[];
  saving: boolean;
  onRequest?: (request: JobEmailUpdateRequest, failed: string) => void;
}) {
  const guess = update.postingGuess;
  if (!guess) return null;
  const name = (id: string) => {
    const one = listings.find((listing) => listing.id === id);
    return one ? `${one.positionTitle}${one.location ? ` (${one.location})` : ''}` : 'another posting';
  };
  if (guess.settled) {
    const who = guess.settled.by === 'openclaw' ? 'OpenClaw' : 'you';
    return (
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
        {guess.settled.as === 'moved' && guess.settled.from ? `Moved here from ${name(guess.settled.from)} by ${who}.` : `Posting confirmed by ${who}.`}
      </p>
    );
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
      <span className="min-w-0 basis-full break-words">The posting is a guess. It could also be for: {guess.others.map(name).join('; ')}.</span>
      {onRequest && (
        <>
          <button
            type="button"
            disabled={saving}
            onClick={() => onRequest({ action: 'confirm-posting', listingId, updateId: update.id }, 'Failed to confirm the posting')}
            className="min-h-8 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            It is this one
          </button>
          <select
            aria-label="Move this email to another posting"
            value=""
            disabled={saving}
            onChange={(event) => onRequest({ action: 'move-posting', listingId, updateId: update.id, toListingId: event.target.value }, 'Failed to move the email')}
            className="min-h-8 min-w-0 max-w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900 disabled:opacity-50 max-sm:text-base dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="" disabled>Move it to…</option>
            {guess.others.map((id) => <option key={id} value={id}>{name(id)}</option>)}
          </select>
        </>
      )}
    </div>
  );
}

/** What the employer has said since submission, newest first, with a manual override. */
function EmployerUpdatesSection({
  application,
  onEmailUpdate,
  listings = [],
}: {
  application: JobApplicationRecord;
  onEmailUpdate?: (request: JobEmailUpdateRequest) => Promise<void>;
  listings?: JobListing[];
}) {
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const updates = [...(application.employerUpdates ?? [])].sort((first, second) =>
    second.receivedAt.localeCompare(first.receivedAt) || second.appliedAt.localeCompare(first.appliedAt));
  const send = async (request: JobEmailUpdateRequest, failed: string) => {
    if (!onEmailUpdate || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onEmailUpdate(request);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : failed);
    } finally {
      setSaving(false);
    }
  };
  const setStage = (value: string) => send({
    action: 'set-stage', listingId: application.listingId,
    stage: value ? (value as JobEmployerStage) : null,
  }, 'Failed to set the stage');
  return (
    <section className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
          Employer updates
          {application.employerStage && <EmployerStageBadge stage={application.employerStage} />}
        </h3>
        {onEmailUpdate && (
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            Set stage
            <select
              value={application.employerStage ?? ''}
              disabled={saving}
              onChange={(event) => setStage(event.target.value)}
              className="min-h-8 rounded border border-slate-300 bg-white px-2 py-1 text-sm max-sm:text-base text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">No reply yet</option>
              {EMPLOYER_STAGES.map((stage) => (
                <option key={stage} value={stage}>{JOB_EMPLOYER_STAGE_LABELS[stage]}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-red-700 dark:text-red-300">{error}</p>}
      {updates.length === 0 ? (
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          No employer emails yet. OpenClaw checks the inbox and updates this automatically.
        </p>
      ) : (
        <ol className="mt-2 space-y-2">
          {updates.map((update) => (
            <li key={update.id} className="border-l-2 border-slate-200 pl-3 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {update.stage
                  ? <EmployerStageBadge stage={update.stage} />
                  : <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{informationalLabel(update) ?? 'Reset to applied'}</span>}
                <time className="text-xs text-slate-500 dark:text-slate-400" dateTime={update.receivedAt}>
                  {formatDateTime(update.receivedAt)}
                </time>
                <span className="text-xs text-slate-400">{update.source === 'manual' ? 'set by you' : 'from email'}</span>
              </div>
              {update.subject && <p className="mt-0.5 break-words font-medium text-slate-800 dark:text-slate-200">{update.subject}</p>}
              {update.from && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{update.from}</p>}
              {(update.emailMessageIds?.length ?? 0) > 1 && <p className="mt-0.5 text-xs text-slate-500">Received {update.emailMessageIds!.length} emails; folded into one update.</p>}
              {update.summary && <p className="mt-0.5 break-words text-slate-600 dark:text-slate-300">{update.summary}</p>}
              <PostingGuessNote update={update} listingId={application.listingId} listings={listings} saving={saving} onRequest={onEmailUpdate ? send : undefined} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
