// Some applications are not a form but a message to a person: a note to a founder on Work at a Startup, "reach out
// to the hiring manager". For those, the moment the application is fully drafted and held for review, Adamya gets one
// Telegram message per application with what was asked and the message OpenClaw wrote, and when it sends itself. He
// reads the words a person will read, a day before they go. The twice-a-day list (review-notify.ts) still names it.
// Never in quiet hours: a draft finished at night is sent when they end. A failed send is retried on later ticks,
// four tries per draft. A draft that changes while held is sent again. JOB_MESSAGE_NOTIFY_DISABLED=1 turns it off.
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { jobsDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { journalOriginFor } from '@/lib/same-origin';
import { quietHours } from '@/lib/task-work';
import { telegramAvailable, telegramSend, telegramSendArgs, telegramTarget } from '@/lib/telegram';
import type { JobApplicationQuestion } from '@/lib/types';
import { readJobApplicationsStore } from '../application-store-utils';
import { readJobListings } from '../job-store-utils';
import { heldForReview, sendsLine, type HeldApplication, type ReviewNotifyDeps } from './review-notify';

const TRIES_PER_DRAFT = 4;
/** Telegram takes 4096 characters; the rest of the message needs some of them. */
const ANSWER_MAX = 3200;
const ASKED_MAX = 400;
const KEEP_DAYS = 60;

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
    const told = Object.fromEntries(Object.entries(readState().told ?? {}).filter(([, entry]) => Date.parse(entry.at) >= oldest));
    const due = held.flatMap((item) =>
      store.applications[item.listingId].questions.filter(isMessageToAPerson).map((question) => {
        const key = `${item.listingId}:${question.id}`;
        return { item, question, key, hash: hashOf(String(question.answer).trim()), before: told[key] };
      }),
    ).filter(({ hash, before }) => !before || before.hash !== hash || (!before.sent && before.tries < TRIES_PER_DRAFT));
    if (due.length === 0) return { decision: 'nothing', messages };
    const target = deps.available() ? await deps.target() : null;
    if (!target) return { decision: 'no-telegram', messages };

    let failed = false;
    for (const { item, question, key, hash, before } of due) {
      const sameDraft = before?.hash === hash;
      const message = buildMessageNotice(item, question, journalOriginFor(true), now, Boolean(before?.sent) && !sameDraft);
      // Counted before it goes, so a send that hangs still uses one of the draft's tries.
      told[key] = { hash, at: now.toISOString(), tries: (sameDraft ? before!.tries : 0) + 1, sent: false };
      writeJsonFileAtomic(stateFile(), { told });
      try {
        await deps.send(telegramSendArgs(target, message));
        told[key].sent = true;
        writeJsonFileAtomic(stateFile(), { told });
        messages.push(message);
      } catch (error) {
        failed = true;
        console.error('Job message notify: send failed:', error instanceof Error ? error.message : error);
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
