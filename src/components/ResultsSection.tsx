'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Loader2, MinusSquare, PlusSquare } from 'lucide-react';
import { brokenInTest, failedOnceInTest, failedOnceRecord, failedRecord, mornings, worksInTest } from '../../results/kit/report';
import type { HistoryEntry, HistoryMark, LiveState, ResultLine, ResultsReport } from '../../results/kit/types';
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
/** A real-agent test that failed once (the run before passed, or it has none): the page's orange, partial outage. */
const ONCE = { label: 'Failed once', text: 'text-[#cf6d17] dark:text-[#e67e22]', dot: 'bg-[#e67e22]' };
/** A result whose test is off (results/list.md): quiet, neither red nor green; its dot is a ring. */
const OFF = {
  label: 'Test off',
  text: 'text-gray-600 dark:text-gray-300',
  dot: 'border border-gray-400 dark:border-gray-500',
};

/** The live states that need him, in the order they are read. */
const NEEDS_YOU: LiveState[] = ['not-arriving', 'switched-off', 'waiting-on-you', 'unknown'];

const notChecked = (result: ResultLine) => !result.disabled && !result.live && !result.app && !result.agent;
const testOff = (result: ResultLine) => !!result.disabled;

/** "Dec 10, 2026", from the list's YYYY-MM-DD. */
function day(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "since Dec 10, 2026 · <why>": when and why a result's test is off. */
const sinceWhy = (disabled: NonNullable<ResultLine['disabled']>) => `since ${day(disabled.since)} · ${disabled.why}`;

/** A history entry's outcome in his words, and its colour: a test run's, or the live state it changed to. */
const OUTCOMES: Record<HistoryEntry['outcome'], { label: string; text: string; dot: string }> = {
  ...STATES,
  passed: { label: 'Passed', text: GREEN.text, dot: GREEN.dot },
  broken: { label: 'Broken', text: RED.text, dot: RED.dot },
  'not-checked': { ...STATES['not-checked'], label: 'Not checked' },
};
const KINDS: Record<HistoryEntry['kind'], string> = { app: 'App check', agent: 'Agent run', live: 'Live' };
/** The history entries the opened result loads at a time. */
const HISTORY_PAGE = 20;
/** Phones show the newest marks of the strip only, so the sentence keeps its room. */
const MOBILE_MARKS = 6;

/** "Dec 10, 7:17 AM"; with the year when it is not this year's. */
function when(iso: string): string {
  const at = new Date(iso);
  return at.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** The result's newest runs as small marks, oldest on the left, so a flip from passing to failing shows at a glance. */
function Strip({ marks }: { marks: HistoryMark[] }) {
  const oldestFirst = [...marks].reverse();
  const total = oldestFirst.length;
  const words = oldestFirst.map((mark) => OUTCOMES[mark.outcome]?.label.toLowerCase() ?? mark.outcome).join(', ');
  return (
    <span className="flex h-3.5 gap-[2px]" role="img" aria-label={`Last ${total} runs, oldest first: ${words}`}>
      {oldestFirst.map((mark, index) => (
        <span
          key={`${mark.kind}-${mark.at}-${index}`}
          title={`${when(mark.at)} · ${KINDS[mark.kind]} · ${OUTCOMES[mark.outcome]?.label ?? mark.outcome}`}
          className={`w-1.5 rounded-[1px] ${OUTCOMES[mark.outcome]?.dot ?? STATES.unknown.dot} ${
            index < total - MOBILE_MARKS ? 'hidden sm:block' : ''
          }`}
        />
      ))}
    </span>
  );
}

/** The opened result: its runs, newest first, a page at a time. */
function ResultHistory({ id }: { id: string }) {
  const [entries, setEntries] = useState<HistoryEntry[]>();
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (before?: string) => {
      setLoading(true);
      try {
        const query = new URLSearchParams({ result: id, limit: String(HISTORY_PAGE), ...(before ? { before } : {}) });
        const response = await fetch(`/api/results/history?${query}`, { cache: 'no-store' });
        const payload = await response.json();
        if (!response.ok || !payload.success) throw new Error(payload.error || 'The history could not be loaded.');
        setEntries((current) => (before ? [...(current ?? []), ...payload.data.entries] : payload.data.entries));
        setMore(payload.data.more);
        setError('');
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'The history could not be loaded.');
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="mt-2 border-l border-gray-200 pl-3 dark:border-gray-800">
      {!entries && !error && (
        <p className={`flex items-center gap-1.5 text-xs ${QUIET}`}>
          <Loader2 className="h-3 w-3 animate-spin" /> Reading its runs…
        </p>
      )}
      {entries && entries.length === 0 && <p className={`text-xs ${QUIET}`}>No run of it is saved yet.</p>}
      {entries && entries.length > 0 && (
        <ol className="space-y-1.5">
          {entries.map((entry, index) => {
            const outcome = OUTCOMES[entry.outcome] ?? STATES.unknown;
            const facts = [KINDS[entry.kind], when(entry.at), entry.model, entry.commit].filter(Boolean);
            return (
              <li key={`${entry.kind}-${entry.at}-${index}`} className="text-xs">
                <span className={outcome.text}>{outcome.label}</span>
                <span className={QUIET}> · {facts.join(' · ')}</span>
                {entry.detail && entry.outcome !== 'passed' && (
                  <span className={`block break-words ${QUIET}`}>{entry.detail}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {error && <p className="text-xs text-[#e74c3c]">{error}</p>}
      {more && entries && (
        <button
          type="button"
          onClick={() => load(entries[entries.length - 1].at)}
          disabled={loading}
          className={`mt-2 rounded text-xs underline hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-70 dark:hover:text-gray-200 ${QUIET}`}
        >
          {loading ? 'Reading…' : 'Show older runs'}
        </button>
      )}
    </div>
  );
}

/**
 * A result that has a history opens on a press to show its runs; its row carries the strip of its newest runs. One
 * with none stays as it is. `indent`: the row starts with a dot, so the opened runs line up past it.
 */
function Openable({ result, indent = false, children }: { result: ResultLine; indent?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!result.recent?.length) return <div className="flex items-start gap-2.5">{children}</div>;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="group flex w-full items-start gap-2.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        {children}
        <span className="sr-only">{open ? 'Hide its runs' : 'Show its runs'}</span>
        <span className="ml-auto mt-1 flex shrink-0 items-center gap-1.5 pl-2">
          <Strip marks={result.recent} />
          <ChevronDown
            className={`h-3.5 w-3.5 text-gray-400 transition-transform group-hover:text-gray-600 dark:group-hover:text-gray-300 ${open ? 'rotate-180' : ''}`}
            strokeWidth={1.5}
            aria-hidden
          />
        </span>
      </button>
      {/* Under the sentence: past the dot when the row has one. */}
      {open && (
        <div className={indent ? 'ml-[18px]' : ''}>
          {/* Read again when a newer run arrives with the page's refresh. */}
          <ResultHistory key={result.recent[0].at} id={result.id} />
        </div>
      )}
    </>
  );
}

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
    { key: 'once', count: count(failedOnceInTest), words: 'failed once', text: ONCE.text },
    { key: 'arriving', count: count((r) => r.live?.state === 'arriving'), words: 'arriving', text: undefined },
    { key: 'works', count: count(worksInTest), words: 'work in test', text: undefined },
    { key: 'not-checked', count: count(notChecked), words: STATES['not-checked'].count, text: undefined },
    { key: 'disabled', count: count(testOff), words: 'test off', text: undefined },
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

/**
 * The dot of a result in an opened area: a test that is off, else broken in test, then a live state that is not
 * arriving, then failed once, then arriving, then works in test.
 */
function dotOf(result: ResultLine): string {
  if (result.disabled) return OFF.dot;
  if (brokenInTest(result)) return RED.dot;
  if (result.live && result.live.state !== 'arriving') return STATES[result.live.state].dot;
  if (failedOnceInTest(result)) return ONCE.dot;
  if (result.live) return STATES[result.live.state].dot;
  return worksInTest(result) ? GREEN.dot : STATES['not-checked'].dot;
}

/** One small line per way the result is checked: live, then app, then agent. */
function WayLines({ result }: { result: ResultLine }) {
  const { live, app, agent, disabled } = result;
  if (disabled) {
    return (
      <span className="block text-xs">
        <span className={OFF.text}>{OFF.label}</span>
        <span className={QUIET}> · {sinceWhy(disabled)}</span>
      </span>
    );
  }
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
      {agent && agent.failedOnce && (
        <span className="block text-xs">
          <span className={ONCE.text}>{ONCE.label}</span>
          <span className={QUIET}> · {when(agent.last.at)} · {agent.last.detail}</span>
        </span>
      )}
      {agent && !agent.failedOnce && (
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
            <li key={result.id} className="py-2.5 text-sm">
              <Openable result={result} indent>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotOf(result)}`} aria-hidden />
                <span className="min-w-0">
                  <span
                    className={`block ${
                      notChecked(result) ? 'text-gray-400 dark:text-gray-500' : testOff(result) ? QUIET : 'text-gray-800 dark:text-gray-200'
                    }`}
                  >
                    {result.sentence}
                  </span>
                  <WayLines result={result} />
                </span>
              </Openable>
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
  const once = all.filter(failedOnceInTest);
  const needsYou = NEEDS_YOU.map((state) => ({ state, results: all.filter((r) => r.live?.state === state) })).filter(
    (group) => group.results.length > 0,
  );
  const off = all.filter(testOff);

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
                  {broken.map((result) => {
                    const { id, sentence, app, agent } = result;
                    return (
                      <li key={id} className="text-sm">
                        <Openable result={result}>
                          <span className="min-w-0">
                            <span className="block text-gray-900 dark:text-gray-100">{sentence}</span>
                            {app && !app.passed && <span className={`block ${QUIET}`}>{app.detail}</span>}
                            {agent?.broken && (
                              <>
                                <span className={`block ${QUIET}`}>{agent.last.detail}</span>
                                <span className={`block ${QUIET}`}>{failedRecord(agent)}</span>
                              </>
                            )}
                          </span>
                        </Openable>
                      </li>
                    );
                  })}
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
            {once.length > 0 && (
              <div>
                <h3 className={`text-sm font-semibold ${ONCE.text}`}>{ONCE.label}</h3>
                <ul className="mt-2 space-y-2.5">
                  {once.map((result) => (
                    <li key={result.id} className="text-sm">
                      <Openable result={result}>
                        <span className="min-w-0">
                          <span className="block text-gray-900 dark:text-gray-100">{result.sentence}</span>
                          <span className={`block ${QUIET}`}>{result.agent!.last.detail}</span>
                          <span className={`block ${QUIET}`}>
                            {when(result.agent!.last.at)} · {failedOnceRecord(result.agent!)}
                          </span>
                        </span>
                      </Openable>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {off.length > 0 && (
              <div>
                <h3 className={`text-sm font-semibold ${OFF.text}`}>{OFF.label}</h3>
                <ul className="mt-2 space-y-2.5">
                  {off.map((result) => (
                    <li key={result.id} className="text-sm">
                      <Openable result={result}>
                        <span className="min-w-0">
                          <span className="block text-gray-700 dark:text-gray-300">{result.sentence}</span>
                          <span className={`block ${QUIET}`}>Off {sinceWhy(result.disabled!)}</span>
                        </span>
                      </Openable>
                    </li>
                  ))}
                </ul>
              </div>
            )}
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
