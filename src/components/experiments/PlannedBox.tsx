'use client';

// The Planned box, at the right of the sky under "+ Experiment": the experiments that are planned and not yet ready
// to queue, oldest first. It shows the first three (on a phone, only its header); pressing it anywhere but on a line
// opens the Planned workspace (PlannedWorkspace.tsx), where every one of them is a card. A line opens that experiment.
// None of them has a number: an experiment is given its number when it starts. Each leads with its planned number
// ("P13", types.ts's planNumber), quiet, which is only for telling the planned ones apart. One that becomes ready to
// queue leaves the box for the sky. With nothing planned there is no box.
import React from 'react';
import { PLANNED_SHOWN, planNumber, type ExperimentsView } from '@/lib/experiments/types';

export function PlannedBox({ view, onOpen, onOpenAll }: {
  view: Pick<ExperimentsView, 'planned' | 'experiments'>;
  /** Opens one planned experiment, by its key. */
  onOpen: (id: string) => void;
  /** Opens the Planned workspace. */
  onOpenAll: () => void;
}) {
  const all = view.planned;
  if (all.length === 0) return null;
  const rows = all.slice(0, PLANNED_SHOWN);
  const more = all.length - rows.length;
  const byKey = new Map(view.experiments.map((e) => [e.id, e]));

  return (
    // A press on the box that is not on a line (its padding, the space under the lines) opens the workspace too.
    <div className="xb xb-planned" onClick={(event) => { if (event.target === event.currentTarget) onOpenAll(); }}>
      <button type="button" className="xb-head" onClick={onOpenAll} title="Open the Planned workspace: every planned experiment as a card">
        Planned · {all.length}<i aria-hidden="true" />
      </button>
      <ul className="xb-list" aria-label="Planned experiments, the oldest first" onClick={(event) => { if (!(event.target instanceof Element) || event.target.closest('.xb-row') === null) onOpenAll(); }}>
        {rows.map(({ id, hint }) => {
          const e = byKey.get(id), question = e?.question ?? '', plan = e ? planNumber(e) : '';
          return (
            <li key={id}>
              <button type="button" className="xb-row" title={question} onClick={() => onOpen(id)}
                aria-label={`Planned experiment${plan ? ` ${plan}` : ''}${hint ? `, ${hint}` : ''}: ${question}`}>
                {plan !== '' && <span className="xb-pn">{plan}</span>}<span className="xb-q">{question}</span>{hint !== '' && <em>{hint}</em>}
              </button>
            </li>
          );
        })}
      </ul>
      {more > 0 && <button type="button" className="xb-more" onClick={onOpenAll}>+{more} more</button>}
    </div>
  );
}
