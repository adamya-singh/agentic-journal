'use client';

// A new result waits on him: an experiment that stopped running and got its outcome says "New result" wherever it
// is shown, until he opens it and marks it reviewed (lib/experiments/types.ts's needsReview; the store keeps when
// the result came in and when he reviewed it). Here: the box on the sky that lists the ones waiting, and the bar at
// the top of an experiment's Write-up tab with the button.
import React from 'react';
import { STATUS_WORDS, needsReview, shownNumber, type Experiment, type ExperimentsView } from '@/lib/experiments/types';
import { STATUS_COLOURS } from './experiments-css';
import { span } from './GpuQueue';

type Change = (body: Record<string, unknown>) => Promise<string | void>;
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The experiments whose result waits on him, the newest result first. */
export const waiting = (experiments: Experiment[]) => experiments.filter(needsReview).sort((a, b) => (b.resultAt ?? '').localeCompare(a.resultAt ?? ''));

/** On the sky, above the Planned box: the results he has not reviewed. Pressing one opens it. With none there is no box. */
export function ReviewBox({ view, onOpen }: { view: Pick<ExperimentsView, 'experiments'>; onOpen: (id: string) => void }) {
  const all = waiting(view.experiments);
  if (all.length === 0) return null;
  return (
    <div className="xb xb-new">
      {/* On a phone only this shows: it opens the newest. */}
      <button type="button" className="xb-head" onClick={() => onOpen(all[0]!.id)} title="Open the newest result">
        {all.length === 1 ? 'New result' : `New results · ${all.length}`}
      </button>
      <ul className="xb-list" aria-label="Results you have not reviewed, the newest first">
        {all.map((e) => (
          <li key={e.id}>
            <button type="button" className="xb-row" title={e.question} onClick={() => onOpen(e.id)} aria-label={`New result: experiment ${shownNumber(e)}, ${STATUS_WORDS[e.status]}: ${e.question}`}>
              <b>{shownNumber(e)}</b><span className="xb-q">{e.question}</span><em style={{ color: STATUS_COLOURS[e.status] }}>{STATUS_WORDS[e.status]}</em>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * At the top of the Write-up tab. While the result is new: that it is, since when, and the button that says he has
 * read it. Once reviewed: one quiet line, with the way back. An experiment whose result is from before this was
 * kept, or that has not run, shows nothing.
 */
export function ReviewBar({ experiment: e, onChange, now = Date.now() }: { experiment: Experiment; onChange: Change; now?: number }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const mark = async (reviewed: boolean) => {
    setBusy(true);
    setError((await onChange({ op: 'review', id: e.id, reviewed })) ?? '');
    setBusy(false);
  };
  if (needsReview(e)) {
    return (
      <div className="xw-new" role="status">
        <i aria-hidden="true" />
        <span><b>New result</b> · {STATUS_WORDS[e.status]} · came in {span(Math.max(0, now - Date.parse(e.resultAt!)) / 1000)} ago</span>
        <button type="button" className="xw-b go" disabled={busy} onClick={() => void mark(true)}>{busy ? 'Saving…' : 'Mark reviewed'}</button>
        {error !== '' && <span className="xw-err" role="alert">{error}</span>}
      </div>
    );
  }
  if (!e.reviewedAt) return null;
  return (
    <p className="xw-reviewed">
      Reviewed {dayOf(e.reviewedAt)} · <button type="button" className="xw-link" disabled={busy} onClick={() => void mark(false)}>Mark as new again</button>
      {error !== '' && <span className="xw-err" role="alert"> {error}</span>}
    </p>
  );
}
