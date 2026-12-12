// Joins the list with the latest live readings and test runs. A result with none of live, app or agent counts as
// not checked. An app check is steady, so one failure is broken in test. An agent run (a real model) is not: its
// result reads broken in test only when its last two runs failed; when only the last one failed (the one before
// passed, or it has no earlier run) it reads "failed once", counted on its own, neither broken nor working. A result whose test is off (disabled in the list) carries none of them either: it is counted on its own,
// never as broken, working, arriving or not checked; its saved runs stay in its history. The words helpers below are shared by the page, the CLI and the notice; this file only imports types,
// so the page can import it.
import type { HistoryMark } from './history';
import type { ListedArea } from './list';
import type { AgentRun, RunsFile } from './runs';
import type { ResultsState } from './state';
import type { ResultLine, ResultsReport } from './types';

/** The agent's record from its runs (newest first), or undefined when it has none. */
function agentRecord(runs: AgentRun[] | undefined): ResultLine['agent'] {
  const recent = (runs ?? []).slice(0, 7);
  if (recent.length === 0) return undefined;
  const last = recent[0];
  return {
    passed: recent.filter((run) => run.passed).length,
    of: recent.length,
    last,
    broken: !last.passed && recent.length > 1 && !recent[1].passed,
    failedOnce: !last.passed && (recent.length === 1 || recent[1].passed),
  };
}

/** Its app check failed, or its agent's last two runs failed. */
export const brokenInTest = (result: ResultLine): boolean => result.app?.passed === false || !!result.agent?.broken;

/** Not broken in test, and its agent's last run failed after a pass (or as its first run). */
export const failedOnceInTest = (result: ResultLine): boolean => !brokenInTest(result) && !!result.agent?.failedOnce;

/** It has an app check or an agent record, none is broken, and its agent's last run did not fail. */
export const worksInTest = (result: ResultLine): boolean =>
  !!(result.app || result.agent) && !brokenInTest(result) && !failedOnceInTest(result);

/** "6 of the last 7 mornings"; "1 of 1 morning" after the first. */
export function mornings(agent: NonNullable<ResultLine['agent']>): string {
  return agent.of === 1 ? `${agent.passed} of 1 morning` : `${agent.passed} of the last ${agent.of} mornings`;
}

/** For a broken agent: "Failed the last 2 mornings; 3 of the last 7 passed." (broken means the last two failed). */
export function failedRecord(agent: NonNullable<ResultLine['agent']>): string {
  if (agent.passed === 0) return `Failed the last ${agent.of} mornings.`;
  return `Failed the last 2 mornings; ${agent.passed} of the last ${agent.of} passed.`;
}

/** For an agent that failed once: "The run before it passed. Broken if the next run fails too." */
export function failedOnceRecord(agent: NonNullable<ResultLine['agent']>): string {
  const before = agent.of === 1 ? 'Failed its first run.' : 'The run before it passed.';
  return `${before} Broken if the next run fails too.`;
}

/** `recent`: each result's newest history marks, newest first (the page's strip); left out, the lines carry none. */
export function buildReport(areas: ListedArea[], state: ResultsState, now: Date, runs: RunsFile, recent: Record<string, HistoryMark[]> = {}): ResultsReport {
  const counts = {
    total: 0,
    brokenInTest: 0,
    failedOnce: 0,
    worksInTest: 0,
    arriving: 0,
    notArriving: 0,
    waitingOnYou: 0,
    switchedOff: 0,
    unknown: 0,
    notChecked: 0,
    disabled: 0,
  };
  const key = {
    arriving: 'arriving',
    'not-arriving': 'notArriving',
    'waiting-on-you': 'waitingOnYou',
    'switched-off': 'switchedOff',
    unknown: 'unknown',
  } as const;
  const report = areas.map((area) => ({
    id: area.id,
    title: area.title,
    results: area.results.map((result) => {
      const on = !result.disabled;
      const live = on ? state.results[result.id]?.live : undefined;
      const app = on ? runs.app[result.id] : undefined;
      const agent = on ? agentRecord(runs.agent[result.id]) : undefined;
      const line: ResultLine = {
        id: result.id,
        sentence: result.sentence,
        ...(result.disabled ? { disabled: result.disabled } : {}),
        ...(live ? { live } : {}),
        ...(app ? { app } : {}),
        ...(agent ? { agent } : {}),
        ...(recent[result.id]?.length ? { recent: recent[result.id] } : {}),
      };
      counts.total += 1;
      if (live) counts[key[live.state]] += 1;
      if (brokenInTest(line)) counts.brokenInTest += 1;
      if (failedOnceInTest(line)) counts.failedOnce += 1;
      if (worksInTest(line)) counts.worksInTest += 1;
      if (result.disabled) counts.disabled += 1;
      else if (!live && !app && !agent) counts.notChecked += 1;
      return line;
    }),
  }));
  return { generatedAt: now.toISOString(), counts, areas: report };
}
