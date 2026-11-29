// Some applications are not a form but a message to a person: a note to a founder on Work at a Startup, "reach out
// to the hiring manager". For those, the moment the application is fully drafted and held for review, Adamya gets one
// Telegram message per application with what was asked and the message OpenClaw wrote, and when it sends itself. He
// reads the words a person will read, a day before they go. The twice-a-day list (review-notify.ts) still names it.
// Never in quiet hours: a draft finished at night is sent when they end. A failed send is retried on later ticks,
// four tries per draft. A draft that changes while held is sent again. JOB_MESSAGE_NOTIFY_DISABLED=1 turns it off.
// Until they send, he is also reminded twice a day (from 09:00 and from 17:00): one message listing every message
// draft still held, when each sends itself, and how it opens. A draft first sent in the last few hours is left out.
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { jobsDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { journalOriginFor } from '@/lib/same-origin';
import { localDay, quietHours } from '@/lib/task-work';
import { telegramAvailable, telegramSend, telegramSendArgs, telegramTarget } from '@/lib/telegram';
import type { JobApplicationQuestion } from '@/lib/types';
import { readJobApplicationsStore } from '../application-store-utils';
import { readJobListings } from '../job-store-utils';
import { heldForReview, REVIEW_NOTIFY_HOURS, sendsLine, type HeldApplication, type ReviewNotifyDeps } from './review-notify';

const TRIES_PER_DRAFT = 4;
/** Telegram takes 4096 characters; the rest of the message needs some of them. */
const ANSWER_MAX = 3200;
const ASKED_MAX = 400;
const KEEP_DAYS = 60;
/** A reminder does not repeat a draft he was sent this recently. */
const REMIND_AFTER_MS = 3 * 60 * 60_000;
const REMINDER_MAX_LINES = 12;
const REMINDER_OPENING_MAX = 140;

const MESSAGE_TO_A_PERSON =
  /\breach(?:ing)? out to\b|\bstart a conversation\b|\b(?:message|note|intro(?:duction)?|email) (?:to|for) (?:the |our )?(?:founders?|co-?founders?|ceo|cto|team|hiring (?:manager|team)|recruiter)\b/i;
const BARE_MESSAGE = /^(?:your )?(?:message|note)(?: to .+)?:?$/i;

/**
 * A free-text answer that is itself a message to a person at the company, not a field in a form: a
 * question that says so ("Reach out to Hashim", "Your message", "Note to the hiring manager"). Being
 * on Work at a Startup is not enough: a company there can add its own form questions ("Why Verdant?",
 * a start date, a LinkedIn link), and those are reviewed on the Jobs page like any other answer.
 */
export function isMessageToAPerson(question: JobApplicationQuestion): boolean {
  if (question.kind !== 'text' || typeof question.answer !== 'string' || !question.answer.trim()) return false;
  if (question.resolution === 'pending' || question.resolution === 'skipped') return false;
  return (
    BARE_MESSAGE.test(question.prompt.trim()) ||
    MESSAGE_TO_A_PERSON.test(`${question.prompt}\n${question.section ?? ''}\n${question.helpText ?? ''}`)
  );
}

/** By `listingId:questionId`: the draft last sent (or tried), so each goes once and a changed one goes again. */
export interface MessageNotifyState {
  told?: Record<string, { hash: string; at: string; tries: number; sent: boolean }>;
  /** One local day's reminders: which of the day's two went (0 the morning's, 1 the evening's) and the tries used. */
  reminders?: { day: string; sent: number[]; tries: number };
}
const stateFile = () => path.join(jobsDataDir(), 'message-notify.json');
function readState(): MessageNotifyState {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf-8')) as MessageNotifyState;
  } catch {
    return {};
  }
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export function buildMessageNotice(
  held: HeldApplication,
  question: JobApplicationQuestion,
  origin: string,
  now: Date,
  again = false,
): string {
  const answer = String(question.answer).trim();
  const to = oneLine(question.section ?? '');
  const asked = oneLine([question.prompt, question.helpText].filter(Boolean).join(': '));
  return [
    `${again ? 'Changed draft' : 'Ready to send'}: your message to ${oneLine(held.company)} (${oneLine(held.role)})`,
    `It ${sendsLine(held, now)}.`,
    '',
    ...(to && to.toLowerCase() !== oneLine(question.prompt).toLowerCase() ? [to] : []),
    `Asked: ${clip(asked, ASKED_MAX)}`,
    '',
    'What OpenClaw will send:',
    clip(answer, ANSWER_MAX),
    '',
    `Change it or send it now: ${origin}/jobs`,
  ].join('\n');
}

export interface MessageReminderItem { held: HeldApplication; opening: string }

/** The twice-a-day list of message drafts still waiting to send. */
export function buildMessageReminder(items: MessageReminderItem[], origin: string, now: Date): string {
  const n = items.length;
  const lines = [`${n} message${n === 1 ? '' : 's'} to founders ${n === 1 ? 'is' : 'are'} drafted and waiting to send`];
  for (const { held, opening } of items.slice(0, REMINDER_MAX_LINES)) {
    lines.push(`• ${clip(oneLine(held.company), 30)}, ${clip(oneLine(held.role), 45)}: ${sendsLine(held, now)}`);
    lines.push(`  “${clip(oneLine(opening), REMINDER_OPENING_MAX)}”`);
  }
  if (n > REMINDER_MAX_LINES) lines.push(`+ ${n - REMINDER_MAX_LINES} more`);
  lines.push(`Read or change them: ${origin}/jobs`);
  return lines.join('\n');
}

/**
 * Pure: which of the day's reminders is due now, if any. The morning's goes between 09:00 and 17:00,
 * the evening's from 17:00; a morning that was missed is not made up in the evening.
 */
export function reminderDue(now: Date, reminders: MessageNotifyState['reminders']): number | null {
  const today = reminders?.day === localDay(now) ? reminders : { sent: [] as number[], tries: 0 };
  const slot = REVIEW_NOTIFY_HOURS.findLastIndex((hour) => now.getHours() >= hour);
  if (slot < 0 || today.sent.includes(slot) || today.tries >= TRIES_PER_DRAFT * REVIEW_NOTIFY_HOURS.length) return null;
  return slot;
}

const telegramDeps: ReviewNotifyDeps = { available: telegramAvailable, target: telegramTarget, send: telegramSend };
let inFlight = false;

/** Sends a notice for every held message draft not yet sent. Never throws; safe to call on every tick. */
export async function notifyMessagesReadyToSend(
  now = new Date(),
  deps: ReviewNotifyDeps = telegramDeps,
): Promise<{ decision: 'disabled' | 'quiet' | 'nothing' | 'no-telegram' | 'sent' | 'failed' | 'busy'; messages: string[] }> {
  if (inFlight) return { decision: 'busy', messages: [] };
  inFlight = true;
  const messages: string[] = [];
  try {
    if (process.env.JOB_MESSAGE_NOTIFY_DISABLED === '1') return { decision: 'disabled', messages };
    if (quietHours(now)) return { decision: 'quiet', messages };
    const store = readJobApplicationsStore();
    const held = heldForReview(store.applications, readJobListings().listings, store.candidateFacts);
    const oldest = now.getTime() - KEEP_DAYS * 86_400_000;
    const saved = readState();
    const told = Object.fromEntries(Object.entries(saved.told ?? {}).filter(([, entry]) => Date.parse(entry.at) >= oldest));
    let reminders = saved.reminders;
    const save = () => writeJsonFileAtomic(stateFile(), { told, ...(reminders ? { reminders } : {}) });
    const drafts = held.flatMap((item) =>
      store.applications[item.listingId].questions.filter(isMessageToAPerson).map((question) => {
        const key = `${item.listingId}:${question.id}`;
        return { item, question, key, hash: hashOf(String(question.answer).trim()), before: told[key] };
      }),
    );
    const due = drafts.filter(({ hash, before }) => !before || before.hash !== hash || (!before.sent && before.tries < TRIES_PER_DRAFT));
    // Reminded: the drafts he has already been sent, and not in the last few hours.
    const slot = reminderDue(now, reminders);
    const toRemind = slot !== null
      ? drafts.filter(({ hash, before }) =>
          before?.sent && before.hash === hash && now.getTime() - Date.parse(before.at) >= REMIND_AFTER_MS)
      : [];
    if (due.length === 0 && toRemind.length === 0) return { decision: 'nothing', messages };
    const target = deps.available() ? await deps.target() : null;
    if (!target) return { decision: 'no-telegram', messages };

    let failed = false;
    for (const { item, question, key, hash, before } of due) {
      const sameDraft = before?.hash === hash;
      const message = buildMessageNotice(item, question, journalOriginFor(true), now, Boolean(before?.sent) && !sameDraft);
      // Counted before it goes, so a send that hangs still uses one of the draft's tries.
      told[key] = { hash, at: now.toISOString(), tries: (sameDraft ? before!.tries : 0) + 1, sent: false };
      save();
      try {
        await deps.send(telegramSendArgs(target, message));
        told[key].sent = true;
        save();
        messages.push(message);
      } catch (error) {
        failed = true;
        console.error('Job message notify: send failed:', error instanceof Error ? error.message : error);
      }
    }
    if (slot !== null && toRemind.length > 0) {
      const today = localDay(now);
      const day = reminders?.day === today ? reminders : { day: today, sent: [] as number[], tries: 0 };
      const message = buildMessageReminder(
        toRemind.map(({ item, question }) => ({ held: item, opening: String(question.answer) })), journalOriginFor(true), now,
      );
      reminders = { ...day, tries: day.tries + 1 };
      save();
      try {
        await deps.send(telegramSendArgs(target, message));
        reminders = { ...reminders, sent: [...day.sent, slot] };
        save();
        messages.push(message);
      } catch (error) {
        failed = true;
        console.error('Job message reminder: send failed:', error instanceof Error ? error.message : error);
      }
    }
    return { decision: messages.length > 0 ? 'sent' : failed ? 'failed' : 'nothing', messages };
  } catch (error) {
    console.error('Job message notify failed:', error instanceof Error ? error.message : error);
    return { decision: 'failed', messages };
  } finally {
    inFlight = false;
  }
}
