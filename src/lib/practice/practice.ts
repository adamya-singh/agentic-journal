// One track's practice with the track already given: `const lc = practice(LEETCODE); lc.ensureToday(now)`. The
// modules underneath take the track as their first argument; this only binds it, so call sites read as before.
import { digest, practiceCommand, usageOf } from './cli.ts';
import { candidatesFor, rankTopics, restingOn, topicRoi, weightResting } from './roi.ts';
import { applyAttempt, attemptWords, stepFor } from './score.ts';
import {
  ensureToday, next, problemsOf, readStore, recordAccount, repick, report, setPaidToo, setPick, setScore, setUsername, syncAccount, untriedRun, viewOf,
} from './store.ts';
import { topicIn, trackInfo, type Track } from './track.ts';

export function practice(track: Track) {
  const bind = <A extends unknown[], R>(fn: (track: Track, ...args: A) => R) => (...args: A): R => fn(track, ...args);
  return {
    track,
    info: trackInfo(track),
    usage: usageOf(track),
    topicOf: (id: string) => topicIn(track, id),
    // The rules (pure)
    topicRoi: bind(topicRoi),
    rankTopics: bind(rankTopics),
    candidatesFor: bind(candidatesFor),
    restingOn: bind(restingOn),
    weightResting: bind(weightResting),
    stepFor: bind(stepFor),
    attemptWords: bind(attemptWords),
    applyAttempt: bind(applyAttempt),
    // The record
    readStore: bind(readStore),
    problemsOf: bind(problemsOf),
    untriedRun,
    ensureToday: bind(ensureToday),
    setPick: bind(setPick),
    repick: bind(repick),
    next: bind(next),
    setPaidToo: bind(setPaidToo),
    report: bind(report),
    setScore: bind(setScore),
    setUsername: bind(setUsername),
    syncAccount: bind(syncAccount),
    recordAccount: bind(recordAccount),
    viewOf: bind(viewOf),
    // The CLI
    digest: bind(digest),
    command: bind(practiceCommand),
  };
}
export type Practice = ReturnType<typeof practice>;
