// The daily results notice: one Telegram message, at the first tick from 09:00 (never in quiet hours) that finds a
// result broken in test, not arriving, switched off or waiting on him; at most one a local day. Nothing goes when all
// is arriving and nothing is broken in test. A result whose test is off (disabled in results/list.md) is never in it:
// the report carries no test or live state for it.
// Only the Journal on its own data folder sends it: a test or a throwaway instance runs with BACKEND_DATA_DIR set or
// outside production, and the CLI never loads this file. RESULTS_NOTIFY=0 turns it off.
// Sent straight to Telegram's bot API (src/lib/telegram.ts): `openclaw message send` never exits, so retries resent.
import { journalOriginFor } from '@/lib/same-origin';
import { localDay, quietHours } from '@/lib/task-work';
import { telegramAvailable, telegramSend, telegramSendArgs, telegramTarget } from '@/lib/telegram';
import { brokenInTest } from './report';
import type { ResultsState } from './state';
import type { LiveState, ResultLine, ResultsReport } from './types';

export const NOTICE_FROM_HOUR = 9;
const MAX_LINES = 8;

/** After the results broken in test: not arriving, then switched off, then waiting on you. */
const TOLD: LiveState[] = ['not-arriving', 'switched-off', 'waiting-on-you'];

const onThisJournal = () => process.env.NODE_ENV === 'production' && !process.env.BACKEND_DATA_DIR;

/** Whether the day's notice may go now (before looking at what it would say). */
export function noticeDue(state: ResultsState, now: Date): boolean {
  if (process.env.RESULTS_NOTIFY === '0' || !onThisJournal()) return false;
  if (quietHours(now) || now.getHours() < NOTICE_FROM_HOUR) return false;
  return state.noticeDay !== localDay(now);
}

/** What failed in test: the app check's sentence, else the agent's last run. */
const testDetail = (result: ResultLine) => (result.app?.passed === false ? result.app.detail : result.agent!.last.detail);

/** The message, or null when every checked result is arriving and nothing is broken in test. */
export function noticeMessage(report: ResultsReport): string | null {
  const all = report.areas.flatMap((area) => area.results);
  const lines = [
    ...all.filter(brokenInTest).map((result) => `• ${result.sentence} — Broken in test. ${testDetail(result)}`),
    ...TOLD.flatMap((state) =>
      all.filter((result) => result.live?.state === state).map((result) => `• ${result.sentence} — ${result.live!.detail}`),
    ),
  ];
  if (lines.length === 0) return null;
  const { brokenInTest: broken, notArriving, switchedOff, waitingOnYou } = report.counts;
  const head = [
    broken && `${broken} broken in test`,
    notArriving && `${notArriving} not arriving`,
    switchedOff && `${switchedOff} switched off`,
    waitingOnYou && `${waitingOnYou} waiting on you`,
  ].filter(Boolean).join(', ');
  return [
    `Results: ${head}`,
    ...lines.slice(0, MAX_LINES),
    ...(lines.length > MAX_LINES ? [`+ ${lines.length - MAX_LINES} more`] : []),
    `${journalOriginFor(true)}/uptime#results`,
  ].join('\n');
}

/** Sends one message. Never throws. */
export async function sendNotice(message: string): Promise<void> {
  try {
    const target = telegramAvailable() ? await telegramTarget() : null;
    if (!target) {
      console.warn('Results notice: no Telegram chat; not sent');
      return;
    }
    await telegramSend(telegramSendArgs(target, message));
  } catch (error) {
    console.error('Results notice: send failed:', error instanceof Error ? error.message : error);
  }
}
