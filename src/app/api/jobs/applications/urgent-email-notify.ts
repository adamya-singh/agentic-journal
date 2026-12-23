// The employer emails that cannot wait for his next look at the Journal: an online assessment, an interview or an
// offer, and an email verification OpenClaw could not finish. One Telegram message each, sent as it is recorded and
// tried again on the five-minute pass (four tries). It says the company, what it is, when it is due or booked, and
// where to open it in the Journal, never a link or words from the email. The same thing said again within a day (a
// reminder, a second copy) sends nothing. Never in quiet hours: what comes at night goes when they end.
// JOB_URGENT_NOTIFY_DISABLED=1 turns it off.
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { jobsDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { journalOriginFor } from '@/lib/same-origin';
import { quietHours } from '@/lib/task-work';
import { telegramAvailable, telegramSend, telegramSendArgs, telegramTarget } from '@/lib/telegram';
import type { ReviewNotifyDeps } from './review-notify';

const TRIES = 4;
const DAY_MS = 24 * 60 * 60_000;
const KEEP_MS = 30 * DAY_MS;
/** A message that could not go for this long (no Telegram, no Journal) is not sent any more. */
const STALE_MS = 2 * DAY_MS;
/** An email this old is a backlog being read, not news, unless what it is about is still to come. */
const NEWS_MS = 3 * DAY_MS;

export interface UrgentNotice {
  kind: 'assessment' | 'interview' | 'offer' | 'verification-failed';
  listingId: string;
  company: string;
  /** When the email came (or the verification was given up). */
  receivedAt: string;
  /** Where he opens it, inside the Journal ("/?task=…"). */
  href: string;
  /** A reminder of something he may have been told of already. */
  reminder?: boolean;
  /** The posting is a guess; the task names the others. */
  guess?: boolean;
  deadline?: string;
  interviewAt?: string;
  /** Told apart from another one of the same kind for the same posting. */
  detail?: string;
  problem?: string;
  /** The verification email was refused: its sender or link is not the employer's. */
  suspicious?: boolean;
}
interface Entry extends UrgentNotice { id: string; at: string; tries: number; sentAt?: string }

const stateFile = () => path.join(jobsDataDir(), 'urgent-email-notify.json');
function readEntries(): Entry[] {
  try {
    const file = JSON.parse(fs.readFileSync(stateFile(), 'utf-8')) as { notices?: Entry[] };
    return Array.isArray(file.notices) ? file.notices : [];
  } catch {
    return [];
  }
}
const saveEntries = (notices: Entry[]) => writeJsonFileAtomic(stateFile(), { notices });

const differs = (a: string | undefined, b: string | undefined) => !!a && !!b && a.trim().toLowerCase() !== b.trim().toLowerCase();
/** The same thing he was told of: no detail contradicts it, and a time he was not told is news. */
function sameThing(told: Entry, notice: UrgentNotice): boolean {
  // One assessment sent for two postings is one task, so its two emails are one thing too.
  if (told.kind !== notice.kind || (told.listingId !== notice.listingId && told.href !== notice.href)) return false;
  if (notice.interviewAt && Date.parse(notice.interviewAt) !== Date.parse(told.interviewAt ?? '')) return false;
  return notice.reminder === true || !differs(told.detail, notice.detail);
}

/** Puts one message on its way (sendUrgentNotices sends it); false when it is old news or he was told within a day. */
export function queueUrgentNotice(notice: UrgentNotice, now = new Date()): boolean {
  const ahead = [notice.deadline, notice.interviewAt].some((time) => Date.parse(time ?? '') > now.getTime());
  if (!ahead && now.getTime() - Date.parse(notice.receivedAt) > NEWS_MS) return false;
  const entries = readEntries().filter((entry) => now.getTime() - Date.parse(entry.at) < KEEP_MS);
  if (entries.some((entry) => now.getTime() - Date.parse(entry.at) < DAY_MS && sameThing(entry, notice))) return false;
  saveEntries([...entries, { ...notice, id: randomUUID(), at: now.toISOString(), tries: 0 }]);
  return true;
}

const WHAT: Record<Exclude<UrgentNotice['kind'], 'verification-failed'>, string> = { assessment: 'an online assessment', interview: 'an interview', offer: 'an offer' };
const when = (iso: string) => new Date(iso).toLocaleString('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone: 'America/New_York',
});
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

export function buildUrgentNotice(notice: UrgentNotice, origin: string): string {
  const company = oneLine(notice.company);
  const time = (label: string, iso: string | undefined) => (Number.isFinite(Date.parse(iso ?? '')) ? [`${label} ${when(iso!)}`] : []);
  const open = `Open it: ${origin}${notice.href}`;
  const because = notice.problem ? `: ${oneLine(notice.problem).replace(/\.$/, '')}` : '';
  if (notice.kind === 'verification-failed' && notice.suspicious) {
    return [
      `An email asking you to verify your address for ${company} looks suspicious`,
      `OpenClaw did not open it${because}. Do not press anything in it: check on ${company}’s own site whether your email must be verified.`,
      open,
    ].join('\n');
  }
  if (notice.kind === 'verification-failed') {
    return [
      `${company} is waiting for you to verify your email`,
      `Your application does not go on until you do, and OpenClaw could not do it${because}.`,
      open,
    ].join('\n');
  }
  return [
    `${company} sent you ${notice.reminder ? 'a reminder about ' : ''}${WHAT[notice.kind]}`,
    ...time('Due', notice.deadline),
    ...time('Booked for', notice.interviewAt),
    ...(notice.guess ? ['It does not say which of your applications there it is for. The Journal picked the likeliest and lists the others.'] : []),
    open,
  ].join('\n');
}

const telegramDeps: ReviewNotifyDeps = { available: telegramAvailable, target: telegramTarget, send: telegramSend };
let inFlight = false;

/** Sends every message still to go. Never throws; safe to call after every email and on every tick. */
export async function sendUrgentNotices(
  now = new Date(), deps: ReviewNotifyDeps = telegramDeps,
): Promise<{ decision: 'disabled' | 'quiet' | 'nothing' | 'no-telegram' | 'sent' | 'failed' | 'busy'; messages: string[] }> {
  const messages: string[] = [];
  if (process.env.JOB_URGENT_NOTIFY_DISABLED === '1') return { decision: 'disabled', messages };
  if (inFlight) return { decision: 'busy', messages };
  inFlight = true;
  try {
    if (quietHours(now)) return { decision: 'quiet', messages };
    const waiting = () => readEntries().find((entry) => !entry.sentAt && entry.tries < TRIES && !tried.has(entry.id)
      && now.getTime() - Date.parse(entry.at) < STALE_MS);
    const tried = new Set<string>();
    if (!waiting()) return { decision: 'nothing', messages };
    const target = deps.available() ? await deps.target() : null;
    if (!target) return { decision: 'no-telegram', messages };
    // Read again each time: an email recorded while one is being sent is added to the file.
    for (let entry = waiting(); entry; entry = waiting()) {
      const { id } = entry;
      tried.add(id);
      const change = (patch: (one: Entry) => Partial<Entry>) => saveEntries(readEntries().map((one) => (one.id === id ? { ...one, ...patch(one) } : one)));
      // Counted before it goes, so a send that hangs still uses one of its tries.
      change((one) => ({ tries: one.tries + 1 }));
      const message = buildUrgentNotice(entry, journalOriginFor(true));
      try {
        await deps.send(telegramSendArgs(target, message));
        change(() => ({ sentAt: now.toISOString() }));
        messages.push(message);
      } catch (error) {
        console.error('Urgent job email notify: send failed:', error instanceof Error ? error.message : error);
      }
    }
    return { decision: messages.length > 0 ? 'sent' : 'failed', messages };
  } catch (error) {
    console.error('Urgent job email notify failed:', error instanceof Error ? error.message : error);
    return { decision: 'failed', messages };
  } finally {
    inFlight = false;
  }
}
