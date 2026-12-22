// What OpenClaw's task worker knows about each task, and the rules it runs by.
// The Journal decides which task is next and keeps one record per task in a sidecar; OpenClaw claims one task,
// takes one step, and closes the run with one update. Outward acts (an email, a form) happen only on items
// Adamya approved, with the text he approved, and a run that dies mid-act is asked about, never repeated.
// Pure: no filesystem, so the store, the routes and the tests share it.
import { randomUUID } from 'crypto';
import type { ListType } from '@/lib/types';
import type { JobNextStep } from '@/lib/interviews/thread';

export type TaskWorkStatus = 'queued' | 'working' | 'waiting' | 'needs-you' | 'resting' | 'off';
// what-follows: a step of the job is done and nobody said what comes next (jobs/thread/finished.ts).
export type TaskWorkReason = 'handed' | 'reply-check' | 'answered' | 'sweep' | 'retry' | 'what-follows';
// watch: he never handed it over; its notes say it waits on someone, so a run only looks for the reply and tells him.
export type TaskWorkGrant = 'watch' | 'prepare' | 'act-with-approval';
/** Who caused a change. Only Adamya turns a task off or back on. */
export type TaskWorkActor = 'adamya' | 'worker' | 'journal';

export interface NeedsYouDetail { to?: string; subject?: string; body?: string; channel?: string }

export interface NeedsYouItem {
  id: string;
  // question: anything to ask. approval: an outward act with its exact recipient and text.
  // done: "Looks done: …" (his yes completes the task). sent-check: "Did this go out?" after an interrupted act.
  kind: 'question' | 'approval' | 'done' | 'sent-check';
  text: string;
  detail?: NeedsYouDetail;
  createdAt: string;
  status: 'pending' | 'answered' | 'approved' | 'declined';
  answer?: string;
  editedDetail?: NeedsYouDetail;    // his edit of an approval; the act uses it instead of `detail`
  answeredAt?: string;
  consumedAt?: string;              // an approved act was tried: it is never tried again
  notifiedAt?: string;              // told about in the day's Telegram message
  standing?: boolean;               // a follow-up sent under his standing permission, not approved one by one
  // A `done` item on a job's thread: one of its steps took place. His yes marks that step's task done at the time
  // it ended (not the time he pressed), and never the thread itself. `next`: the next dated step OpenClaw named with
  // it, which the same yes creates (app/api/jobs/thread/advance.ts). `waitingOn`: what the job waits on instead.
  step?: { taskId: string; completedAt: string; next?: JobNextStep; waitingOn?: string };
}

/**
 * His standing permission on one task: follow-ups to one recipient, in the thread of an email he approved, go out
 * without a new approval. Given when he approves that email, taken back by him at any time or by Hands off.
 */
export interface TaskWorkStanding {
  to: string;                       // the approved email's recipient: follow-ups go there and nowhere else
  subject?: string;
  channel?: string;
  itemId: string;                   // the approval it came with; nothing goes out before that one did
  grantedAt: string;
  used: number;                     // follow-ups sent under it
  lastAt?: string;                  // when the latest one was started
}

export interface TaskWorkLease {
  token: string; claimedAt: string; expiresAt: string;
  /** Something it finished during this run left a wait: closing the run with `rest` keeps that wait. */
  waitSet?: true;
}

export interface TaskWorkHistoryEntry { at: string; from: TaskWorkStatus | 'none'; to: TaskWorkStatus; why: string }

export interface TaskWork {
  status: TaskWorkStatus;
  reason: TaskWorkReason;
  grant: TaskWorkGrant;
  lease?: TaskWorkLease;
  attempted?: { what: string; at: string; itemId?: string };   // set before an outward act, cleared after
  // partDone: his part of the task is finished and only this wait is left, so the task shows as waiting whatever
  // its date (part-done.ts). step: on a job's thread, the step whose tab said so (else every step of the job).
  waiting?: { on: string; since: string; checkAfter: string; checks: number; partDone?: boolean; step?: string };
  items: NeedsYouItem[];
  // On a job's thread: the steps he was ever asked "did it take place?" about, each with the end its booked time had
  // then ('' for none). Kept when the question is settled, so no one asks about the same meeting again.
  stepsAsked?: Record<string, string>;
  failures: number;                 // runs in a row that ended without an outcome
  lastError?: string;
  nextRetryAt?: string;
  lookedAt?: string;
  lookAgainAfter?: string;
  fingerprint?: string;             // the brief agent's task fingerprint at the last look
  handedAt?: string;
  handedFor?: { text: string; cardId?: string; at: string };   // what he agreed to on an action card
  standing?: TaskWorkStanding;
  updatedAt: string;
  history: TaskWorkHistoryEntry[];
}

export interface TaskWorkMeta {
  sweepEnabled: boolean;
  sweepCap: number;
  sweepClaims: { date: string; count: number };    // sweep claims on that local day
  sweepFirstDay?: string;                          // the day the sweep was turned on: a smaller cap
  lastNotifiedAt?: string;                         // the last Telegram message about pending items
  notifyTries?: { date: string; count: number };   // sends tried on that local day (a failed one is retried)
  sortRuns?: { date: string; count: number; lastAt?: string };   // sorting batches started on that local day
}

// ───────────── sorting (task-sort.ts asks OpenClaw; the verdicts steer the sweep) ─────────────

/**
 * What a batched look at the task's text said. nothing: only Adamya can do it, or there is no first step to prepare.
 * prepare: a concrete first step OpenClaw could prepare (the only verdict the sweep claims). ask: one answer from
 * Adamya would unlock it (kept as a quiet list; never claimed by the sweep).
 */
export type TaskSortVerdict = 'nothing' | 'prepare' | 'ask';

export interface TaskSortEntry {
  v: TaskSortVerdict;
  why: string;
  q?: string;                       // the one question, for ask
  fingerprint: string;              // the brief agent's task fingerprint when it was sorted
  at: string;
  again?: string;                   // sort it again from then (default: 30 days after `at`)
}

export const TASK_WORK_LEASE_MS = 30 * 60_000;
export const TASK_WORK_RETRY_DELAYS_MS = [30 * 60_000, 2 * 3600_000, 864e5] as const;
export const TASK_WORK_FAILURE_LIMIT = 3;
export const TASK_WORK_REST_MS = 30 * 864e5;
export const TASK_WORK_SILENCE_LIMIT_MS = 21 * 864e5;
export const STANDING_FOLLOW_UP_LIMIT = 3;
export const STANDING_FOLLOW_UP_GAP_MS = 3 * 864e5;
export const SWEEP_CAP_DEFAULT = 8;
export const SWEEP_FIRST_DAY_CAP = 2;
export const SWEEP_DUE_DAYS = 14;
export const SORT_FRESH_MS = 30 * 864e5;
const QUIET_FROM_HOUR = 23;
const QUIET_UNTIL_HOUR = 8;
const HISTORY_LIMIT = 30;
const RESOLVED_ITEMS_KEPT = 20;
const DAY = 864e5;

/** Thrown for a request the record refuses; `status` is the HTTP status the routes answer with. */
export class TaskWorkError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export function emptyTaskWorkMeta(): TaskWorkMeta {
  return { sweepEnabled: false, sweepCap: SWEEP_CAP_DEFAULT, sweepClaims: { date: '', count: 0 } };
}

// ───────────── transitions ─────────────

// Every allowed move, including five beyond the worker's own loop: a chat's progress with waitingOn starts
// waiting from any idle state, a chat that clears waitingOn rests it, a chat that says it waits on Adamya himself asks him (from
// any idle state), three weeks of silence asks Adamya, and every item declined rests the task.
const ALLOWED: Record<TaskWorkStatus | 'none', readonly TaskWorkStatus[]> = {
  none: ['queued', 'waiting', 'needs-you', 'off'],
  queued: ['working', 'waiting', 'needs-you', 'off'],
  working: ['waiting', 'needs-you', 'resting', 'queued', 'off'],
  waiting: ['queued', 'needs-you', 'resting', 'off'],
  'needs-you': ['queued', 'resting', 'waiting', 'off'],
  resting: ['queued', 'waiting', 'needs-you', 'off'],
  off: ['queued'],
};

export function canTransition(from: TaskWorkStatus | 'none', to: TaskWorkStatus): boolean {
  return ALLOWED[from].includes(to);
}

function checkTransition(from: TaskWorkStatus | 'none', to: TaskWorkStatus, by: TaskWorkActor): void {
  if (!canTransition(from, to)) throw new TaskWorkError(`A task cannot go from ${from} to ${to}`);
  // Hands off is Adamya's word, and only he takes it back.
  if ((to === 'off' || from === 'off') && by !== 'adamya') throw new TaskWorkError('Only Adamya turns the task worker off or on for a task');
}

/** The one writer of `status`: refuses moves not in the table and keeps a short history. */
export function setTaskWorkStatus(record: TaskWork, to: TaskWorkStatus, why: string, now: Date, by: TaskWorkActor = 'journal'): TaskWork {
  checkTransition(record.status, to, by);
  const at = now.toISOString();
  record.history = [...record.history, { at, from: record.status, to, why }].slice(-HISTORY_LIMIT);
  record.status = to;
  record.updatedAt = at;
  return record;
}

/** A new record, entered from "no record" through the same table. */
export function createTaskWork(
  to: TaskWorkStatus,
  opts: { reason: TaskWorkReason; grant: TaskWorkGrant; why: string; now: Date; by?: TaskWorkActor }
): TaskWork {
  checkTransition('none', to, opts.by ?? 'journal');
  const at = opts.now.toISOString();
  return {
    status: to, reason: opts.reason, grant: opts.grant, items: [], failures: 0, updatedAt: at,
    history: [{ at, from: 'none', to, why: opts.why }],
  };
}

// ───────────── items ─────────────

export function pendingItems(record: TaskWork | undefined): NeedsYouItem[] {
  return record ? record.items.filter((i) => i.status === 'pending') : [];
}

/**
 * The record waits on someone outside and is with him only to ask whether steps of the job took place. Its wait
 * still stands (noteChatProgress keeps it beside the question), so the job still looks like it is waiting.
 */
export function waitsBesideStepQuestions(record: TaskWork | undefined): boolean {
  const pending = pendingItems(record);
  return record?.status === 'needs-you' && !!record.waiting && pending.length > 0 && pending.every((item) => item.kind === 'done' && !!item.step);
}

export function addItem(record: TaskWork, kind: NeedsYouItem['kind'], text: string, now: Date, detail?: NeedsYouDetail): NeedsYouItem {
  const item: NeedsYouItem = { id: randomUUID(), kind, text, ...(detail ? { detail } : {}), createdAt: now.toISOString(), status: 'pending' };
  record.items.push(item);
  // Every pending item stays; of the settled ones only the latest are kept.
  const settled = record.items.filter((i) => i.status !== 'pending');
  const drop = new Set(settled.slice(0, Math.max(0, settled.length - RESOLVED_ITEMS_KEPT)).map((i) => i.id));
  if (drop.size) record.items = record.items.filter((i) => !drop.has(i.id));
  return item;
}

/** The approved, not yet tried approval item with this id, or a refusal. */
export function approvedItem(record: TaskWork, itemId: string | undefined): NeedsYouItem {
  const item = itemId ? record.items.find((i) => i.id === itemId) : undefined;
  if (!item || item.kind !== 'approval') throw new TaskWorkError('An outward act needs an approval item Adamya approved; propose one first');
  if (item.status !== 'approved') throw new TaskWorkError('That approval item is not approved');
  if (item.consumedAt) throw new TaskWorkError('That approved item was already acted on; it is never acted on twice');
  return item;
}

// ───────────── standing permission for follow-ups ─────────────

/** The addresses in a recipient line, lowercased; the whole line when it holds none (a form, a person's name). */
function addresses(to: string): string[] {
  const found = to.toLowerCase().match(/[^\s<>,;()"']+@[^\s<>,;()"']+/g);
  return found ? [...new Set(found)].sort() : [to.trim().toLowerCase()];
}

/** Whether two recipient lines name the same people. */
export function sameRecipient(a: string, b: string): boolean {
  const x = addresses(a), y = addresses(b);
  return x.length > 0 && x.length === y.length && x.every((v, i) => v === y[i]);
}

/** His yes to an email, with "and follow-ups in this thread": the permission, scoped to that email's recipient. */
export function grantStanding(record: TaskWork, item: NeedsYouItem, now: Date): void {
  const detail = item.editedDetail ?? item.detail;
  if (item.kind !== 'approval' || !detail?.to?.trim()) throw new TaskWorkError('Follow-ups need an email with a recipient to follow up on', 400);
  record.standing = {
    to: detail.to.trim(), ...(detail.subject ? { subject: detail.subject } : {}), ...(detail.channel ? { channel: detail.channel } : {}),
    itemId: item.id, grantedAt: now.toISOString(), used: 0,
  };
}

export function standingLeft(record: TaskWork): number {
  return record.standing ? Math.max(0, STANDING_FOLLOW_UP_LIMIT - record.standing.used) : 0;
}

/**
 * A follow-up under the standing permission: allowed only on a reply check, to the same recipient, after the email
 * he approved went out, a few days after the last send, and a few times in all. Recorded as an item approved by
 * that permission, so it goes through the same attempted, sent and "did this go out?" path as any approved email.
 */
export function standingFollowUp(record: TaskWork, detail: NeedsYouDetail, now: Date): NeedsYouItem {
  const standing = record.standing;
  if (!standing) throw new TaskWorkError('Adamya gave no standing permission on this task: propose the follow-up instead');
  if (record.reason !== 'reply-check') throw new TaskWorkError('A standing follow-up goes out only on a reply check that found no reply');
  if (!detail.to?.trim() || !detail.body?.trim()) throw new TaskWorkError('A follow-up needs its exact recipient and words', 400);
  if (!sameRecipient(detail.to, standing.to)) throw new TaskWorkError(`The standing permission covers ${standing.to} only: propose anything to someone else`);
  const first = record.items.find((i) => i.id === standing.itemId);
  if (first && !first.consumedAt) throw new TaskWorkError('The email Adamya approved has not gone out yet: send that first');
  if (standing.used >= STANDING_FOLLOW_UP_LIMIT) throw new TaskWorkError(`All ${STANDING_FOLLOW_UP_LIMIT} follow-ups Adamya allowed were sent: ask him what to do next`);
  const last = Date.parse(standing.lastAt ?? first?.consumedAt ?? standing.grantedAt);
  if (now.getTime() - last < STANDING_FOLLOW_UP_GAP_MS) throw new TaskWorkError('The last message in this thread went out less than three days ago: wait');
  const item = addItem(record, 'approval', `Follow-up ${standing.used + 1} to ${standing.to} (your standing permission)`, now, {
    ...detail, to: detail.to.trim(), ...(detail.channel ?? standing.channel ? { channel: detail.channel ?? standing.channel } : {}),
  });
  Object.assign(item, { status: 'approved', answeredAt: now.toISOString(), standing: true });
  standing.used += 1;
  standing.lastAt = now.toISOString();
  return item;
}

// ───────────── leases, failures, interrupted acts ─────────────

export function leaseLive(record: TaskWork | undefined, now: Date): boolean {
  return !!record?.lease && Date.parse(record.lease.expiresAt) > now.getTime();
}

/** Only the run that holds the live lease may write. */
export function requireTaskWorkLease(record: TaskWork | undefined, token: string, now: Date): TaskWork {
  if (!record) throw new TaskWorkError('No task work record for that task', 404);
  if (record.status !== 'working' || !record.lease || record.lease.token !== token) throw new TaskWorkError('The task work lease is missing or no longer valid');
  if (Date.parse(record.lease.expiresAt) <= now.getTime()) throw new TaskWorkError('The task work lease has expired');
  return record;
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * An outward act was started and the run did not say how it ended: ask whether it went out. The approved
 * item counts as tried, so nothing sends it again on its own (the job worker's submit guard).
 */
export function askWhetherSent(record: TaskWork, now: Date, opts: { keepStatus?: boolean } = {}): void {
  const attempted = record.attempted!;
  const item = attempted.itemId ? record.items.find((i) => i.id === attempted.itemId) : undefined;
  if (item && !item.consumedAt) item.consumedAt = now.toISOString();
  addItem(record, 'sent-check', `Did this go out? ${attempted.what} (started ${shortDay(attempted.at)}, the run stopped before saying)`, now, item?.editedDetail ?? item?.detail);
  delete record.attempted;
  delete record.lease;
  if (!opts.keepStatus) setTaskWorkStatus(record, 'needs-you', 'an outward act was interrupted', now);
}

/** A run that ended without an outcome: retry after 30 min, 2 h, 1 day; the third in a row asks Adamya. */
export function recordTaskWorkFailure(record: TaskWork, why: string, now: Date, by: TaskWorkActor = 'journal'): void {
  record.failures += 1;
  record.lastError = why;
  delete record.lease;
  if (record.failures >= TASK_WORK_FAILURE_LIMIT) {
    delete record.nextRetryAt;
    addItem(record, 'question', `OpenClaw could not finish this three times: ${why}`, now);
    setTaskWorkStatus(record, 'needs-you', `failed ${record.failures} times in a row`, now, by);
    return;
  }
  record.reason = 'retry';
  record.nextRetryAt = new Date(now.getTime() + TASK_WORK_RETRY_DELAYS_MS[record.failures - 1]).toISOString();
  setTaskWorkStatus(record, 'queued', `failed: ${why}`, now, by);
}

/** Recovers a run whose lease ran out. True when the record changed. */
export function recoverExpiredLease(record: TaskWork, now: Date): boolean {
  if (record.status !== 'working' || !record.lease || leaseLive(record, now)) return false;
  if (record.attempted) askWhetherSent(record, now);
  else recordTaskWorkFailure(record, `the run claimed ${shortDay(record.lease.claimedAt)} at ${record.lease.claimedAt.slice(11, 16)} UTC ended without reporting back`, now);
  return true;
}

// ───────────── waiting on a reply ─────────────

/** When to look for a reply: a day after sending, then every two days for a week, then weekly. */
export function replyCheckAfter(since: string, checks: number): string {
  const days = checks <= 3 ? [1, 3, 5, 7][checks] : 7 * (checks - 2);
  return new Date(Date.parse(since) + days * DAY).toISOString();
}

/** Waiting that has a check due. */
export function replyCheckDue(record: TaskWork, now: Date): boolean {
  return record.status === 'waiting' && !!record.waiting && Date.parse(record.waiting.checkAfter) <= now.getTime();
}

/** Three weeks of silence: the next check asks Adamya instead. True when the record changed. */
export function askAfterSilence(record: TaskWork, now: Date): boolean {
  if (!replyCheckDue(record, now)) return false;
  const w = record.waiting!;
  if (now.getTime() - Date.parse(w.since) < TASK_WORK_SILENCE_LIMIT_MS) return false;
  const followUp = record.grant === 'watch' ? 'Hand it to OpenClaw to follow up' : 'Follow up';
  addItem(record, 'question', `No reply from ${w.on} since ${shortDay(w.since)}. ${followUp}, or stop waiting?`, now);
  setTaskWorkStatus(record, 'needs-you', `no reply from ${w.on} in three weeks`, now);
  return true;
}

// ───────────── waiting on Adamya is not waiting on a reply ─────────────

const DECISION = "(?:approval|ok|okay|go-?ahead|answer|decision|confirmation|review|reply|response|sign-?off|input|choice|pick|feedback|say-?so|permission|green light|consent|call|word|thoughts|preference)";
const VERB = '(?:to\\b|confirm|decid|approv|review|answer|choos|pick|repl|respond|sign|say|okay|ok\\b|let)';
const HIM = '(?:adamya(?: singh)?|the user)';
const WAITS_ON_HIM: readonly RegExp[] = [
  new RegExp(`^(?:${HIM}|you)$`),                                       // "Adamya", "you"
  new RegExp(`^${HIM}'s ${DECISION}s?\\b`),                              // "Adamya's approval of the 3 lenses"
  new RegExp(`^(?:your|my) ${DECISION}s?\\b`),                           // "your decision", "my approval"
  new RegExp(`^(?:${HIM}|you|me) ${VERB}`),                             // "you to confirm", "Adamya decides"
  new RegExp(`^(?:an? |the |his )?${DECISION}s? (?:from|by) (?:${HIM}|you)\\b`),   // "approval from Adamya"
];

/** The party without a trailing "(since Nov 14)" or ", since Nov 13". */
export function withoutSince(text: string): string {
  return text.replace(/\s*(?:\(\s*since\b[^)]*\)?|[,;–—-]\s*since\b.*)\s*$/i, '').trim();
}

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * The day a "waiting on" says it started ("SoCam (since Nov 13)", ", since Nov 13, 2026", "since 2026-11-13"), as an
 * ISO time at local noon; undefined when it says none. A day with no year is the latest one not after `now`.
 */
export function sinceWritten(text: string, now: Date): string | undefined {
  const iso = /\bsince\s+(\d{4})-(\d{2})-(\d{2})\b/i.exec(text);
  const named = /\bsince\s+([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?\b/i.exec(text);
  let date: Date | undefined;
  if (iso) date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12);
  else if (named && MONTH_NAMES.includes(named[1].toLowerCase())) {
    const month = MONTH_NAMES.indexOf(named[1].toLowerCase());
    date = new Date(named[3] ? Number(named[3]) : now.getFullYear(), month, Number(named[2]), 12);
    if (!named[3] && date.getTime() > now.getTime()) date.setFullYear(date.getFullYear() - 1);
  }
  if (!date || Number.isNaN(date.getTime()) || date.getTime() > now.getTime()) return undefined;
  return date.toISOString();
}

/**
 * Whether a "waiting on" names Adamya himself (his approval, answer, decision) rather than someone outside. Only
 * clear cases count: "Adamya's landlord" is someone outside.
 */
export function waitsOnAdamya(text: string): boolean {
  const t = withoutSince(text).toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim();
  return t !== '' && WAITS_ON_HIM.some((re) => re.test(t));
}

/**
 * The task waits on Adamya, not on a reply: no reply check, a question for him instead (one per wording), and the
 * task goes to needs-you. His answer queues it for the worker like any other.
 */
export function waitOnAdamya(record: TaskWork, on: string, now: Date, by: TaskWorkActor = 'journal'): void {
  const what = withoutSince(on) || on.trim();
  const text = `OpenClaw is waiting on you: ${what}`;
  delete record.waiting;
  if (!pendingItems(record).some((i) => i.text.toLowerCase() === text.toLowerCase())) addItem(record, 'question', text, now);
  if (record.status !== 'needs-you') setTaskWorkStatus(record, 'needs-you', `it waits on Adamya: ${what}`, now, by);
  record.updatedAt = now.toISOString();
}

/** A record left waiting on Adamya by an earlier version: asked instead. True when it changed. */
export function migrateWaitOnAdamya(record: TaskWork, now: Date): boolean {
  if (record.status !== 'waiting' || !record.waiting || !waitsOnAdamya(record.waiting.on)) return false;
  waitOnAdamya(record, record.waiting.on, now);
  return true;
}

/** Who a wait is on, as a record keeps it: it has its own date, so "SoCam (since Nov 13)" is "SoCam". */
export const waitParty = (said: string) => said.replace(/[\s,;:]*\(?\bsince\b[^()]*\)?\s*$/i, '').trim() || said.trim();

/** The waiting state for `on`: the same party keeps its clock and check count, a new one starts both. */
export function nextWaiting(record: TaskWork, said: string, now: Date, checkAfter?: string): NonNullable<TaskWork['waiting']> {
  const on = waitParty(said);
  const same = record.waiting && record.waiting.on.trim().toLowerCase() === on.trim().toLowerCase();
  const since = same ? record.waiting!.since : now.toISOString();
  const checks = same ? record.waiting!.checks : 0;
  const at = Math.max(Date.parse(checkAfter ?? replyCheckAfter(since, checks)), now.getTime() + 3600_000);
  return {
    on, since, checks, checkAfter: new Date(at).toISOString(),
    ...(same && record.waiting!.partDone ? { partDone: true } : {}), ...(same && record.waiting!.step ? { step: record.waiting!.step } : {}),
  };
}

// ───────────── which task is next ─────────────

export interface TaskWorkRef {
  taskId: string;
  listType: ListType;
  listIndex: number;               // order on its list (have-to-do first, then want-to-do)
  currentRank: number | null;      // place in the Current queue, if it is there
  dueDate?: string;
  isDaily?: boolean;
  parentTaskId?: string;
  fingerprint: string;
  /** A job's thread, not a task on a list: worked when handed or waiting, never swept or sorted. */
  thread?: boolean;
}

export interface TaskWorkPick { taskId: string; reason: TaskWorkReason; sweep: boolean }

export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function quietHours(now: Date): boolean {
  const h = now.getHours();
  return h >= QUIET_FROM_HOUR || h < QUIET_UNTIL_HOUR;
}

/** Today's cap on sweep claims: smaller on the day the sweep was turned on. */
export function sweepCapToday(meta: TaskWorkMeta, now: Date): number {
  return meta.sweepFirstDay === localDay(now) ? Math.min(meta.sweepCap, SWEEP_FIRST_DAY_CAP) : meta.sweepCap;
}

/** Sweep claims made today (local day). */
export function sweepClaimsToday(meta: TaskWorkMeta, now: Date): number {
  return meta.sweepClaims.date === localDay(now) ? meta.sweepClaims.count : 0;
}

/** Sweep claims left today (local day), after the cap. */
export function sweepRoom(meta: TaskWorkMeta, now: Date): number {
  return sweepCapToday(meta, now) - sweepClaimsToday(meta, now);
}

/** The verdict that still holds for a task, or null when it was never sorted, changed since, or the verdict aged out. */
export function sortVerdict(entry: TaskSortEntry | undefined, fingerprint: string, now: Date): TaskSortVerdict | null {
  if (!entry || entry.fingerprint !== fingerprint) return null;
  const until = entry.again ? Date.parse(entry.again) : Date.parse(entry.at) + SORT_FRESH_MS;
  return now.getTime() < until ? entry.v : null;
}

/** The sweep's order: Current queue first, then due within two weeks (soonest first), then list order. */
export function sweepOrder<T extends TaskWorkRef>(refs: T[], now: Date): T[] {
  const horizon = localDay(new Date(now.getTime() + SWEEP_DUE_DAYS * DAY));
  const tier = (r: TaskWorkRef) => (r.currentRank !== null ? 0 : r.dueDate && r.dueDate <= horizon ? 1 : 2);
  const listOrder = (r: TaskWorkRef) => (r.listType === 'have-to-do' ? 0 : 1e6) + r.listIndex;
  return [...refs].sort((a, b) => tier(a) - tier(b)
    || (tier(a) === 0 ? a.currentRank! - b.currentRank! : 0)
    || (tier(a) === 1 ? a.dueDate!.localeCompare(b.dueDate!) : 0)
    || listOrder(a) - listOrder(b));
}

/**
 * The next task to work on, without changing anything. In order: handed or answered; a reply check that is due;
 * a retry that is due; then the sweep over the rest (Current queue first, then due within two weeks, then list
 * order), which has a daily cap and keeps quiet at night. A task nobody handed over is swept only when its sort
 * verdict (still current) is `prepare`. Null while any run holds a lease.
 */
export function pickNextTaskWork(
  records: Record<string, TaskWork>,
  refs: TaskWorkRef[],
  now: Date,
  meta: TaskWorkMeta,
  sort: Record<string, TaskSortEntry> = {}
): TaskWorkPick | null {
  if (Object.values(records).some((r) => leaseLive(r, now))) return null;
  const open = new Map(refs.map((r) => [r.taskId, r]));
  const t = now.getTime();
  const at = (iso: string | undefined) => (iso ? Date.parse(iso) : 0);
  const mine = Object.entries(records).filter(([id]) => open.has(id));

  const first = mine
    .filter(([, r]) => r.status === 'queued' && (r.reason === 'handed' || r.reason === 'answered'))
    .sort(([, a], [, b]) => at(a.updatedAt) - at(b.updatedAt))[0];
  if (first) return { taskId: first[0], reason: first[1].reason, sweep: false };

  // Waiting past three weeks is turned into a question by the claim, not worked on.
  const reply = mine
    .filter(([, r]) => replyCheckDue(r, now) && t - Date.parse(r.waiting!.since) < TASK_WORK_SILENCE_LIMIT_MS)
    .sort(([, a], [, b]) => at(a.waiting!.checkAfter) - at(b.waiting!.checkAfter))[0];
  if (reply) return { taskId: reply[0], reason: 'reply-check', sweep: false };

  const retry = mine
    .filter(([, r]) => r.status === 'queued' && at(r.nextRetryAt) <= t)
    .sort(([, a], [, b]) => at(a.nextRetryAt) - at(b.nextRetryAt))[0];
  if (retry) return { taskId: retry[0], reason: retry[1].reason, sweep: false };

  if (!meta.sweepEnabled || quietHours(now) || sweepRoom(meta, now) <= 0) return null;
  const sweep = sweepOrder(refs.filter((ref) => {
    if (ref.isDaily || ref.thread) return false;
    if (ref.parentTaskId && records[ref.parentTaskId]?.status === 'off') return false;
    const r = records[ref.taskId];
    // Never looked at by a run: only what the batched sort said can be prepared.
    if (!r) return sortVerdict(sort[ref.taskId], ref.fingerprint, now) === 'prepare';
    // A run already looked and rested it: looked at again when it changed or its rest is over.
    return r.status === 'resting' && (r.fingerprint !== ref.fingerprint || (!!r.lookAgainAfter && at(r.lookAgainAfter) <= t));
  }), now)[0];
  return sweep ? { taskId: sweep.taskId, reason: 'sweep', sweep: true } : null;
}

// ───────────── what a run may do ─────────────

/** The extra rule a run gets when the task carries his standing permission. */
export function standingRule(record: TaskWork): string | null {
  const s = record.standing;
  if (!s) return null;
  const left = standingLeft(record);
  if (left === 0) return `Standing permission: all ${STANDING_FOLLOW_UP_LIMIT} follow-ups to ${s.to} were sent. Send nothing more there; ask Adamya what to do next.`;
  return `Standing permission: Adamya allowed follow-ups to ${s.to} in the thread of the email he approved, without asking again (${left} left). Use it only on a reply check that found no reply, at most once per run and not within three days of the last message: post \`attempted\` with followUp { to, subject, body } and no itemId, send exactly those words as a reply in that thread, then post \`progress\`. A short, polite nudge in his voice that adds nothing new. Anything else (a new recipient, a new request, an offer, a deadline) still needs \`propose\`.`;
}

/** Whether he handed the task to OpenClaw (still on): a watch-only record is not handed. */
export function handedToOpenClaw(record: TaskWork | null | undefined): boolean {
  return !!record && record.grant !== 'watch' && ['queued', 'working', 'waiting', 'needs-you'].includes(record.status);
}

/** The updates a watch-only run may not post: they act outward, ask to, or write into his notes. */
export const WATCH_REFUSED: readonly string[] = ['attempted', 'progress', 'propose', 'continue'];

/** The extra rule a run gets on a task he never handed over (grant `watch`). */
export function watchRule(record: TaskWork): string | null {
  if (record.grant !== 'watch') return null;
  return `Watch only: Adamya did not hand this task over. Its notes say it waits on ${record.waiting?.on ?? 'someone'}, so look for that reply and nothing else: if it came, tell him with \`ask\` (one line on what it said) or \`looks-done\`; if not, close with \`waiting\`. Do not prepare anything, propose an email, act outward or post \`progress\` (his notes are his).`;
}

/** Handed to the run verbatim with every claim. */
export const TASK_WORK_RULES: readonly string[] = [
  'Look: read the task, its notes, the brief, email, Canvas, the web and earlier sessions. Always allowed.',
  'Prepare: make things only Adamya sees (a draft in the task\'s notes, what is due, the form found and its fields, a comparison). Allowed on any task that is not off.',
  'Act outward (send an email, submit a form, book, post, message a person) only on approval items Adamya approved, and only with the approved text (his edited text when he edited it). Otherwise propose an approval item with the exact recipient and text, and stop. Post `attempted` with the item id before the act and `progress` with the item id after it.',
  'Never, whatever the grant: spend money or enter payment details; sign or accept terms; submit or write graded coursework, an online assessment or a job application; delete anything; change account or security settings; complete, reword, re-date or remove the task itself.',
  'Coursework: prepare only (what is due, where, the materials gathered), never the work itself.',
  'Found it finished? Do not complete it: close with `looks-done`.',
  'Claim once per run, take one step, and always close with exactly one of waiting, rest, continue, ask, propose, looks-done, retry or release.',
];

// ───────────── in plain words ─────────────

/** One line on where the task stands, for the brief strip. Plain words: no status names, leases or grants. */
export function taskWorkSummary(record: TaskWork | undefined, now: Date): string {
  if (!record) return 'Not handed to OpenClaw';
  if (record.status === 'off') return 'Hands off: OpenClaw will not work on this';
  if (record.status === 'working') return 'OpenClaw is working on this now';
  const pending = pendingItems(record).length;
  if (pending > 0) return `Needs you: ${pending === 1 ? 'one thing' : `${pending} things`} below`;
  const later = (iso: string) => (Date.parse(iso) > now.getTime() ? shortDay(iso) : 'soon');
  if (record.status === 'waiting' && record.waiting) {
    return `Waiting on ${record.waiting.on} since ${shortDay(record.waiting.since)} · looks again ${later(record.waiting.checkAfter)}`;
  }
  if (record.status === 'queued') {
    if (record.reason === 'answered') return 'You answered · OpenClaw picks it up shortly';
    if (record.reason === 'what-follows') return 'A step is done · OpenClaw finds out what comes next shortly';
    if (record.reason === 'retry') {
      return record.nextRetryAt && Date.parse(record.nextRetryAt) > now.getTime()
        ? `OpenClaw tries again ${shortDay(record.nextRetryAt)} at ${new Date(record.nextRetryAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
        : 'OpenClaw takes the next step on its next run';
    }
    return record.lookedAt ? 'Handed to OpenClaw · it takes the next step shortly' : 'Handed to OpenClaw · it starts shortly';
  }
  if (record.status === 'resting') {
    const again = record.lookAgainAfter ? ` · looks again ${later(record.lookAgainAfter)}` : '';
    const why = record.history[record.history.length - 1]?.why;
    if (why === 'Adamya confirmed it is done') return 'You said this is done';
    if (why === 'Adamya declined everything') return `You said no to what it asked${again}`;
    return `OpenClaw looked and found nothing it can do for now${again}`;
  }
  return 'Needs you';
}
