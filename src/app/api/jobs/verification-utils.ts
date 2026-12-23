// "Verify your email to continue your application", sent after the application was submitted (Roblox does this). The
// application stays submitted; what is still owed is kept beside it (JobApplicationVerification), and the worker may
// claim it for a run that does only that. Pure: the claim (application-store-utils.ts), the email route and the
// settling of runs (verification-settle.ts) use these.
import type { JobApplicationRecord, JobApplicationVerification, JobListing } from '@/lib/types';

/** Runs the worker gets before Adamya is asked. */
export const VERIFICATION_MAX_TRIES = 3;
/** Still not done this long after the Journal learned of it: Adamya is asked, whatever the worker was doing. */
export const VERIFICATION_TIME_LIMIT_MS = 24 * 60 * 60_000;
/** The wait after the first and the second run that did not work. */
const RETRY_DELAYS_MS = [10 * 60_000, 60 * 60_000] as const;
/** A mail server's clock may run this far behind the Submit click. */
const CLOCK_SLACK_MS = 60_000;
/** Two emails this close together about one application are one request (Roblox sends two). */
const SAME_REQUEST_MS = 30 * 60_000;

export type VerificationEmail = JobApplicationVerification['email'];
type VerificationRecord = Pick<JobApplicationRecord, 'status' | 'verification' | 'lease'>;

/** The application is held by a run that only verifies the email: a submitted application is leased for nothing else. */
export const isVerificationRun = (application: VerificationRecord): boolean =>
  application.status === 'submitted' && application.verification?.status === 'needed' && !!application.lease;

export const verificationOverdue = (verification: JobApplicationVerification, now: Date): boolean =>
  now.getTime() - Date.parse(verification.since) >= VERIFICATION_TIME_LIMIT_MS;

/** What the worker may claim for a verification-only run. No cooldown, pause or category holds it: he already applied. */
export function isVerificationClaimable(application: VerificationRecord, now: Date): boolean {
  const { status, verification, lease } = application;
  // A run that died still holds its lease until it is settled, which counts its try.
  return status === 'submitted' && verification?.status === 'needed' && !lease
    && !verificationOverdue(verification, now)
    && (!verification.nextRetryAt || Date.parse(verification.nextRetryAt) <= now.getTime());
}

/** The submitted application whose verification has waited longest, with its posting. */
export function nextVerification(
  applications: Record<string, JobApplicationRecord>, listings: JobListing[], now: Date,
): { application: JobApplicationRecord; listing: JobListing } | null {
  const due = Object.values(applications)
    .filter((application) => isVerificationClaimable(application, now))
    .sort((a, b) => a.verification!.since.localeCompare(b.verification!.since));
  for (const application of due) {
    const listing = listings.find((one) => one.id === application.listingId);
    if (listing) return { application, listing };
  }
  return null;
}

/** What a verification-only claim tells the worker, beside the application's own `verification`. */
export interface VerificationOnly {
  emailFrom?: string;
  emailSubject?: string;
  emailReceivedAt: string;
  gmailMessageId?: string;
  gmailThreadId?: string;
  submittedAt?: string;
  attempt: number;
  attemptsLeft: number;
  instructions: string;
}

export function verificationOnly(application: JobApplicationRecord): VerificationOnly {
  const { email, attempts } = application.verification!;
  return {
    ...(email.from ? { emailFrom: email.from } : {}),
    ...(email.subject ? { emailSubject: email.subject } : {}),
    emailReceivedAt: email.receivedAt,
    ...(email.gmailMessageId ? { gmailMessageId: email.gmailMessageId } : {}),
    ...(email.gmailThreadId ? { gmailThreadId: email.gmailThreadId } : {}),
    ...(application.submittedAt ? { submittedAt: application.submittedAt } : {}),
    attempt: attempts,
    attemptsLeft: Math.max(0, VERIFICATION_MAX_TRIES - attempts),
    instructions:
      'VERIFICATION-ONLY RUN. This application was already submitted. Do not open its form, fill anything, upload a resume, take screenshots or submit. '
      + 'Read the employer’s verification email in Gmail, open its verification link in the browser, and report the update action "verified" '
      + '(evidence: what the page says) or "verification-failed" (reason; tryAgain: true only when a later run could work; suspicious: true when its sender or link is not the employer’s, and then open nothing). "progress" and "release" are the only other actions this run may send.',
  };
}

/**
 * Records that the employer wants the email verified. An application verified before is never marked again, and one
 * whose verification failed keeps the task Adamya has for it. Returns true when the worker has something new to do.
 */
export function askForVerification(application: JobApplicationRecord, email: VerificationEmail, now: string): boolean {
  const known = application.verification;
  if (known) {
    // The second email of the same request can carry the link that works: the run is pointed at the newest one.
    if (known.status === 'needed' && Date.parse(email.receivedAt) > Date.parse(known.email.receivedAt)) known.email = email;
    return false;
  }
  application.verification = { status: 'needed', since: now, email, attempts: 0 };
  application.updatedAt = now;
  return true;
}

/** When Submit was clicked, or else when the application was recorded as sent. */
const sentAt = (application: JobApplicationRecord | undefined): number => {
  const at = Date.parse(application?.submissionAttemptedAt ?? application?.submittedAt ?? '');
  return Number.isFinite(at) ? at : -Infinity;
};

/**
 * Which of a company's applications an email that names none of them asks to verify: these emails come seconds after
 * a submit, so it is the last one sent before the email. When that one's request is already known and this email is
 * part of it, it is that one again; when it is not, the next one back that has never been asked. An application that
 * was verified is never chosen for a new request. Null when nothing was sent before the email.
 */
export function verificationTarget(
  postings: { listingId: string; application?: JobApplicationRecord }[], receivedAt: string,
): string | null {
  const at = Date.parse(receivedAt);
  const sent = postings
    .filter((posting) => sentAt(posting.application) <= at + CLOCK_SLACK_MS)
    .sort((a, b) => sentAt(b.application) - sentAt(a.application));
  const nearest = sent[0];
  if (!nearest) return null;
  const known = nearest.application?.verification;
  const sameRequest = known && (Math.abs(at - Date.parse(known.email.receivedAt)) <= SAME_REQUEST_MS
    || (!!known.resolvedAt && at <= Date.parse(known.resolvedAt)));
  if (!known || sameRequest) return nearest.listingId;
  return (sent.find((posting) => !posting.application?.verification)
    ?? sent.find((posting) => posting.application?.verification?.status !== 'verified'))?.listingId ?? null;
}

/** The worker's claim for a verification: the application stays submitted, and no application attempt is counted. */
export function startVerificationRun(application: JobApplicationRecord, lease: NonNullable<JobApplicationRecord['lease']>, now: string): void {
  application.lease = lease;
  application.verification!.attempts += 1;
  delete application.verification!.nextRetryAt;
  delete application.progress;
  application.updatedAt = now;
}

function endRun(application: JobApplicationRecord, now: string): void {
  delete application.lease;
  delete application.progress;
  application.updatedAt = now;
}

export function markVerified(application: JobApplicationRecord, evidence: string | undefined, now: string): void {
  endRun(application, now);
  const verification = application.verification!;
  verification.status = 'verified';
  verification.resolvedAt = now;
  if (evidence) verification.evidence = evidence;
  delete verification.problem;
  delete verification.suspicious;
  delete verification.nextRetryAt;
}

/** How a run that did not verify the email ended. `suspicious`: it refused the email, so no later run opens it either. */
export interface VerificationFailure { reason: string; tryAgain: boolean; suspicious?: boolean }

/** A run that did not verify it. `retry`: another run is due; `ask`: Adamya has to (verification-settle.ts asks him). */
export function endVerificationTry(application: JobApplicationRecord, { reason, tryAgain, suspicious }: VerificationFailure, now: Date): 'retry' | 'ask' {
  endRun(application, now.toISOString());
  const verification = application.verification!;
  verification.problem = reason;
  if (suspicious) verification.suspicious = true;
  if (suspicious || !tryAgain || verification.attempts >= VERIFICATION_MAX_TRIES || verificationOverdue(verification, now)) return 'ask';
  verification.nextRetryAt = new Date(now.getTime() + RETRY_DELAYS_MS[Math.min(verification.attempts, RETRY_DELAYS_MS.length) - 1]).toISOString();
  return 'retry';
}

// ───────────── load-time normalizer (unknown fields are dropped) ─────────────

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function normalizeVerification(value: unknown): JobApplicationVerification | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const mail = (raw.email && typeof raw.email === 'object' ? raw.email : {}) as Record<string, unknown>;
  const status = raw.status;
  if (status !== 'needed' && status !== 'verified' && status !== 'failed') return undefined;
  if (!text(raw.since) || !text(mail.receivedAt)) return undefined;
  const kept = <K extends string>(from: Record<string, unknown>, ...keys: K[]) =>
    Object.fromEntries(keys.flatMap((key) => (text(from[key]) ? [[key, text(from[key])]] : []))) as Partial<Record<K, string>>;
  return {
    status,
    since: text(raw.since),
    email: { receivedAt: text(mail.receivedAt), ...kept(mail, 'gmailMessageId', 'gmailThreadId', 'from', 'subject') },
    attempts: typeof raw.attempts === 'number' && Number.isInteger(raw.attempts) && raw.attempts > 0 ? raw.attempts : 0,
    ...kept(raw, 'nextRetryAt', 'problem', 'resolvedAt', 'evidence', 'taskId'),
    ...(raw.suspicious === true ? { suspicious: true as const } : {}),
  };
}
