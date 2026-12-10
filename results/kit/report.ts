// Joins the list with the latest live readings and test runs. A result with none of live, app or agent counts as
// not checked. A result whose test is off (disabled in the list) carries none of them either: it is counted on its own,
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
    broken: !last.passed && (recent.length === 1 || !recent[1].passed),
  };
}

/** Its app check failed, or its agent is broken. */
export const brokenInTest = (result: ResultLine): boolean => result.app?.passed === false || !!result.agent?.broken;

/** It has an app check or an agent record, and none is broken. */
export const worksInTest = (result: ResultLine): boolean => !!(result.app || result.agent) && !brokenInTest(result);

/** "6 of the last 7 mornings"; "1 of 1 morning" after the first. */
export function mornings(agent: NonNullable<ResultLine['agent']>): string {
  return agent.of === 1 ? `${agent.passed} of 1 morning` : `${agent.passed} of the last ${agent.of} mornings`;
}

/** For a broken agent: "Failed the last 2 mornings; 3 of the last 7 passed." (broken means the last two failed). */
export function failedRecord(agent: NonNullable<ResultLine['agent']>): string {
  if (agent.of === 1) return 'Failed its only morning.';
  if (agent.passed === 0) return `Failed the last ${agent.of} mornings.`;
  return `Failed the last 2 mornings; ${agent.passed} of the last ${agent.of} passed.`;
}

/** `recent`: each result's newest history marks, newest first (the page's strip); left out, the lines carry none. */
export function buildReport(areas: ListedArea[], state: ResultsState, now: Date, runs: RunsFile, recent: Record<string, HistoryMark[]> = {}): ResultsReport {
  const counts = {
    total: 0,
    brokenInTest: 0,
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
      if (worksInTest(line)) counts.worksInTest += 1;
      if (result.disabled) counts.disabled += 1;
      else if (!live && !app && !agent) counts.notChecked += 1;
      return line;
    }),
  }));
  return { generatedAt: now.toISOString(), counts, areas: report };
}
