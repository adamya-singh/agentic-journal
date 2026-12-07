'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, MinusSquare, PlusSquare } from 'lucide-react';
import type { LiveState, ResultLine, ResultsReport } from '../../results/kit/types';

const REFRESH_MS = 60_000;

type LineState = LiveState | 'not-checked';

/** Colours are the Status page's own: red outage, amber degraded, blue paused, grey no data. */
const STATES: Record<LineState, { label: string; count: string; text: string; dot: string }> = {
  'not-arriving': { label: 'Not arriving', count: 'not arriving', text: 'text-[#e74c3c]', dot: 'bg-[#e74c3c]' },
  'switched-off': { label: 'Switched off', count: 'switched off', text: 'text-[#3498db]', dot: 'bg-[#3498db]' },
  'waiting-on-you': { label: 'Waiting on you', count: 'waiting on you', text: 'text-[#d4ac0d]', dot: 'bg-[#d4ac0d]' },
  unknown: { label: 'Could not check', count: 'could not check', text: 'text-gray-400', dot: 'bg-gray-400' },
  arriving: { label: 'Arriving', count: 'arriving', text: 'text-[#2fcc66]', dot: 'bg-[#2fcc66]' },
  'not-checked': {
    label: 'Not checked yet',
    count: 'not checked yet',
    text: 'text-gray-400 dark:text-gray-500',
    dot: 'bg-[#b3bac5] dark:bg-gray-700',
  },
};

/** The order counts are read in; the first four are the ones that need him. */
const ORDER: LineState[] = ['not-arriving', 'switched-off', 'waiting-on-you', 'unknown', 'arriving', 'not-checked'];
const NEEDS_YOU = ORDER.slice(0, 4);

const stateOf = (result: ResultLine): LineState => result.live?.state ?? 'not-checked';

/** "3 not arriving · 21 arriving · 116 not checked yet": a zero count is left out, except arriving. */
function Counts({ results }: { results: ResultLine[] }) {
  const parts = ORDER.map((state) => ({ state, count: results.filter((r) => stateOf(r) === state).length })).filter(
    ({ state, count }) => count > 0 || state === 'arriving',
  );
  return (
    <>
      {parts.map(({ state, count }, index) => (
        <React.Fragment key={state}>
          {index > 0 && ' · '}
          <span className={NEEDS_YOU.includes(state) ? STATES[state].text : undefined}>
            {count} {STATES[state].count}
          </span>
        </React.Fragment>
      ))}
    </>
  );
}

function AreaRow({
  title,
  results,
  expanded,
  onToggle,
}: {
  title: string;
  results: ResultLine[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const Toggle = expanded ? MinusSquare : PlusSquare;
  return (
    <div className="px-4 py-3 sm:px-8">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-start gap-2.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <Toggle className="mt-1 h-4 w-4 shrink-0 text-gray-400" strokeWidth={1.5} aria-hidden />
        <span className="min-w-0">
          <span className="font-medium text-gray-800 dark:text-gray-200">{title}</span>
          <span className="text-sm text-gray-400 dark:text-gray-500">
            {' · '}
            <Counts results={results} />
          </span>
        </span>
      </button>
      {expanded && (
        <ul className="ml-1.5 mt-2 divide-y divide-gray-100 border-l border-gray-200 pl-4 sm:pl-6 dark:divide-gray-800 dark:border-gray-800">
          {results.map((result) => {
            const state = STATES[stateOf(result)];
            return (
              <li key={result.id} className="flex items-start gap-2.5 py-2.5 text-sm">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${state.dot}`} aria-hidden />
                <span className="min-w-0">
                  <span className={result.live ? 'text-gray-800 dark:text-gray-200' : 'text-gray-400 dark:text-gray-500'}>
                    {result.sentence}
                  </span>
                  <span className="block text-xs">
                    <span className={state.text}>{state.label}</span>
                    {result.live && <span className="text-gray-500 dark:text-gray-400"> · {result.live.detail}</span>}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The Results section of the Status page: what the Journal owes him, and which of it is not arriving. */
export function ResultsSection() {
  const [report, setReport] = useState<ResultsReport>();
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/results', { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.error || 'Results could not be loaded.');
      setReport(payload.data);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Results could not be loaded.');
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const all = report?.areas.flatMap((area) => area.results) ?? [];
  const needsYou = NEEDS_YOU.map((state) => ({ state, results: all.filter((r) => stateOf(r) === state) })).filter(
    (group) => group.results.length > 0,
  );

  return (
    <section
      id="results"
      className="mt-6 scroll-mt-[calc(var(--app-header-h)+1rem)] overflow-hidden rounded-md border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
    >
      <div className="border-b border-gray-200 px-4 py-4 sm:px-8 dark:border-gray-800">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Results</h2>
        {report && (
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
            <Counts results={all} />
          </p>
        )}
      </div>

      {error && (
        <p className="mx-4 my-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:mx-8 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {!report && !error && (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Reading results…
        </div>
      )}

      {report && (
        <>
          <div className="space-y-5 border-b border-gray-200 px-4 py-5 sm:px-8 dark:border-gray-800">
            {needsYou.length === 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400">Nothing needs you. Every checked result is arriving.</p>
            )}
            {needsYou.map(({ state, results }) => (
              <div key={state}>
                <h3 className={`text-sm font-semibold ${STATES[state].text}`}>{STATES[state].label}</h3>
                <ul className="mt-2 space-y-2.5">
                  {results.map((result) => (
                    <li key={result.id} className="text-sm">
                      <p className="text-gray-900 dark:text-gray-100">{result.sentence}</p>
                      <p className="text-gray-500 dark:text-gray-400">{result.live?.detail}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="divide-y divide-gray-100 dark:divide-gray-800">
            {report.areas.map((area) => (
              <AreaRow
                key={area.id}
                title={area.title}
                results={area.results}
                expanded={expanded[area.id] ?? false}
                onToggle={() => setExpanded((current) => ({ ...current, [area.id]: !current[area.id] }))}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
