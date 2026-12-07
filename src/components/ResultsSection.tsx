'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, MinusSquare, PlusSquare } from 'lucide-react';
import { brokenInTest, failedRecord, mornings, worksInTest } from '../../results/kit/report';
import type { LiveState, ResultLine, ResultsReport } from '../../results/kit/types';
import { ResultsReview } from './ResultsReview';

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
const RED = STATES['not-arriving'];
const GREEN = STATES.arriving;
const QUIET = 'text-gray-500 dark:text-gray-400';

/** The live states that need him, in the order they are read. */
const NEEDS_YOU: LiveState[] = ['not-arriving', 'switched-off', 'waiting-on-you', 'unknown'];

const notChecked = (result: ResultLine) => !result.live && !result.app && !result.agent;

/**
 * "1 broken in test · 3 not arriving · 21 arriving · 2 work in test · 116 not checked yet": a zero count is left out,
 * except arriving. The ones that need him come first, in their colour.
 */
function Counts({ results }: { results: ResultLine[] }) {
  const count = (test: (result: ResultLine) => boolean) => results.filter(test).length;
  const parts = [
    { key: 'broken', count: count(brokenInTest), words: 'broken in test', text: RED.text },
    ...NEEDS_YOU.map((state) => ({
      key: state,
      count: count((r) => r.live?.state === state),
      words: STATES[state].count,
      text: STATES[state].text,
    })),
    { key: 'arriving', count: count((r) => r.live?.state === 'arriving'), words: 'arriving', text: undefined },
    { key: 'works', count: count(worksInTest), words: 'work in test', text: undefined },
    { key: 'not-checked', count: count(notChecked), words: STATES['not-checked'].count, text: undefined },
  ].filter((part) => part.count > 0 || part.key === 'arriving');
  return (
    <>
      {parts.map((part, index) => (
        <React.Fragment key={part.key}>
          {index > 0 && ' · '}
          <span className={part.text}>
            {part.count} {part.words}
          </span>
        </React.Fragment>
      ))}
    </>
  );
}

/** The dot of a result in an opened area: broken in test wins, then its live state, then works in test. */
function dotOf(result: ResultLine): string {
  if (brokenInTest(result)) return RED.dot;
  if (result.live) return STATES[result.live.state].dot;
  return worksInTest(result) ? GREEN.dot : STATES['not-checked'].dot;
}

/** One small line per way the result is checked: live, then app, then agent. */
function WayLines({ result }: { result: ResultLine }) {
  const { live, app, agent } = result;
  if (notChecked(result)) {
    return <span className={`block text-xs ${STATES['not-checked'].text}`}>{STATES['not-checked'].label}</span>;
  }
  return (
    <>
      {live && (
        <span className="block text-xs">
          <span className={STATES[live.state].text}>{STATES[live.state].label}</span>
          <span className={QUIET}> · {live.detail}</span>
        </span>
      )}
      {app && (
        <span className="block text-xs">
          <span className={app.passed ? GREEN.text : RED.text}>{app.passed ? 'Works in test' : 'Broken in test'}</span>
          {!app.passed && <span className={QUIET}> · {app.detail}</span>}
        </span>
      )}
      {agent && (
        <span className="block text-xs">
          <span className={agent.broken ? RED.text : GREEN.text}>{mornings(agent)}</span>
          {agent.broken && <span className={QUIET}> · {agent.last.detail}</span>}
        </span>
      )}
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
          {results.map((result) => (
            <li key={result.id} className="flex items-start gap-2.5 py-2.5 text-sm">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotOf(result)}`} aria-hidden />
              <span className="min-w-0">
                <span
                  className={`block ${notChecked(result) ? 'text-gray-400 dark:text-gray-500' : 'text-gray-800 dark:text-gray-200'}`}
                >
                  {result.sentence}
                </span>
                <WayLines result={result} />
              </span>
            </li>
          ))}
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
  const broken = all.filter(brokenInTest);
  const needsYou = NEEDS_YOU.map((state) => ({ state, results: all.filter((r) => r.live?.state === state) })).filter(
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
            {needsYou.length === 0 && broken.length === 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400">Nothing needs you. Every checked result is arriving.</p>
            )}
            {broken.length > 0 && (
              <div>
                <h3 className={`text-sm font-semibold ${RED.text}`}>Broken in test</h3>
                <ul className="mt-2 space-y-2.5">
                  {broken.map(({ id, sentence, app, agent }) => (
                    <li key={id} className="text-sm">
                      <p className="text-gray-900 dark:text-gray-100">{sentence}</p>
                      {app && !app.passed && <p className={QUIET}>{app.detail}</p>}
                      {agent?.broken && (
                        <>
                          <p className={QUIET}>{agent.last.detail}</p>
                          <p className={QUIET}>{failedRecord(agent)}</p>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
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
          <ResultsReview />
        </>
      )}
    </section>
  );
}
