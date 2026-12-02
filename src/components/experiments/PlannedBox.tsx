'use client';

// The Planned box, at the right of the sky under "+ Experiment": the experiments that are planned and not yet ready
// to queue, the next to do first. Shut, it shows the first three (on a phone, only its header); pressed, all of them,
// scrolling inside it. One that becomes ready to queue leaves the box for the sky. With nothing planned there is no box.
import React from 'react';
import { PLANNED_SHOWN, type ExperimentsView } from '@/lib/experiments/types';

export function PlannedBox({ view, onOpen, startOpen = false }: {
  view: Pick<ExperimentsView, 'planned' | 'experiments'>;
  onOpen: (id: string) => void;
  startOpen?: boolean;
}) {
  const [open, setOpen] = React.useState(startOpen);
  const box = React.useRef<HTMLDivElement>(null);
  const head = React.useRef<HTMLButtonElement>(null);
  const listId = React.useId();

  // Open, it shuts on Escape (which is then not the sky's) and on a press anywhere else.
  React.useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (box.current?.contains(document.activeElement)) head.current?.focus();
      setOpen(false);
    };
    const press = (event: PointerEvent) => { if (event.target instanceof Node && !box.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', press, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', press, true); };
  }, [open]);

  const all = view.planned;
  if (all.length === 0) return null;
  const rows = open ? all : all.slice(0, PLANNED_SHOWN);
  const more = all.length - rows.length;
  const questionOf = new Map(view.experiments.map((e) => [e.id, e.question]));

  return (
    <div ref={box} className={`xb${open ? ' open' : ''}`}>
      <button ref={head} type="button" className="xb-head" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}
        title={open ? 'Show fewer' : 'Show every planned experiment'}>
        Planned · {all.length}<i aria-hidden="true" />
      </button>
      <ul id={listId} className="xb-list" aria-label="Planned experiments, the next to do first">
        {rows.map(({ id, hint }) => {
          const question = questionOf.get(id) ?? '';
          return (
            <li key={id}>
              <button type="button" className="xb-row" title={question} onClick={() => { setOpen(false); onOpen(id); }}
                aria-label={`Planned experiment ${id}${hint ? `, ${hint}` : ''}: ${question}`}>
                <b>{id}</b><span className="xb-q">{question}</span>{hint !== '' && <em>{hint}</em>}
              </button>
            </li>
          );
        })}
      </ul>
      {more > 0 && <button type="button" className="xb-more" onClick={() => setOpen(true)}>+{more} more</button>}
    </div>
  );
}
