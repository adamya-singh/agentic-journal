// The shapes every results check and the report share. A result is one sentence in results/list.md; a live check
// looks at the real system, read-only, and says whether that result is arriving.
import type { CronJob } from '@/lib/uptime/cron-jobs';
import type { HistoryEntry, HistoryMark } from './history';
import type { Disabled } from './list';
import type { AgentRun, SavedApp } from './runs';

export type { AgentRun, CronJob, Disabled, HistoryEntry, HistoryMark, SavedApp };

/** How a result stands on the real system. */
export type LiveState =
  | 'arriving'        // it arrived when it should have
  | 'not-arriving'    // it did not, and nothing he must do explains it: something is broken
  | 'waiting-on-you'  // it is not moving because of an action only he can take (a sign-in, a review, an answer, an approval)
  | 'switched-off'    // the thing that produces it is turned off
  | 'unknown';        // the check could not tell

export interface LiveReading {
  state: LiveState;
  /** One plain sentence he reads, 100 characters at most: "No sync since Dec 4. Sign in to YouTube in OpenClaw's browser." */
  detail: string;
  /** ISO time the current state began, when the data says so. */
  since?: string;
  /** ISO time the result last arrived, when the data says so. */
  lastArrivedAt?: string;
}

export interface LiveCheck {
  /** A name from results/list.md. One live check per result at most. */
  result: string;
  /** Synchronous: it reads files and the jobs list it is given, and never waits. Null: nothing to judge yet. */
  check(ctx: LiveContext): LiveReading | null;
}

export interface LiveContext {
  now: Date;
  /** A file under the Journal's data folder, or null when it is missing or unreadable. Checks only read. */
  text(relPath: string): string | null;
  /** A JSON file under the data folder, or null when it is missing or unreadable. */
  json<T = unknown>(relPath: string): T | null;
  /** The entries of a folder under the data folder, with their modified time (ISO); empty when it is missing. */
  list(relDir: string): { name: string; modifiedAt: string }[];
  /** OpenClaw's recurring scheduled jobs, as the gateway lists them. Throws when the gateway could not list them. */
  crons(): CronJob[];
  /** One job by its exact name or declaration key, or null. An enabled copy wins over a switched-off one. */
  cron(nameOrKey: string): CronJob | null;
}

/** A reading as saved and shown: with the time it was taken. */
export type SavedLive = LiveReading & { checkedAt: string };

export interface ResultsReport {
  generatedAt: string;
  /**
   * `brokenInTest`: its app check failed or its agent is broken (its last two runs failed). `failedOnce`: not broken,
   * and its agent's last run failed after a pass or as its first run. `worksInTest`: it has a test, none is broken and
   * its agent's last run did not fail.
   * The live counts are of results with a live reading; `notChecked` is of results with no live, app or agent.
   * `disabled`: results whose test is off (results/list.md); they are in none of the other counts.
   */
  counts: {
    total: number;
    brokenInTest: number;
    failedOnce: number;
    worksInTest: number;
    arriving: number;
    notArriving: number;
    waitingOnYou: number;
    switchedOff: number;
    unknown: number;
    notChecked: number;
    disabled: number;
  };
  areas: Array<{ id: string; title: string; results: ResultLine[] }>;
}

export interface ResultLine {
  id: string;
  sentence: string;
  /** Its test is off (results/list.md): then it has no live, app or agent here, only its history. */
  disabled?: Disabled;
  /** Present when the result has a live check. */
  live?: SavedLive;
  /** The last app check. */
  app?: SavedApp;
  /**
   * The agent's record over its last runs (at most seven). broken: the last two runs failed. failedOnce: the last run
   * failed and the one before passed, or it has no run before it. A real model is not steady, so one failure is not broken.
   */
  agent?: { passed: number; of: number; last: AgentRun; broken: boolean; failedOnce: boolean };
  /** Its newest entries in the history (test runs and live changes), newest first; absent when it has none. */
  recent?: HistoryMark[];
}
