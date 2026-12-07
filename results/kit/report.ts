// Joins the list with the latest readings. A result with no reading counts as not checked.
import type { ListedArea } from './list';
import type { ResultsState } from './state';
import type { ResultsReport } from './types';

export function buildReport(areas: ListedArea[], state: ResultsState, now: Date): ResultsReport {
  const counts = { total: 0, arriving: 0, notArriving: 0, waitingOnYou: 0, switchedOff: 0, unknown: 0, notChecked: 0 };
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
      const live = state.results[result.id]?.live;
      counts.total += 1;
      counts[live ? key[live.state] : 'notChecked'] += 1;
      return { id: result.id, sentence: result.sentence, ...(live ? { live } : {}) };
    }),
  }));
  return { generatedAt: now.toISOString(), counts, areas: report };
}
