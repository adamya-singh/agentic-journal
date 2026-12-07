'use client';

// The project switch, at the top-left of the sky: one pill per project with how many experiments it has, the showing
// one lit, then "+", which becomes a box for a new project's name. A project he is not looking at says what waits
// in it ("1 running", "3 new results") beside a small light.
import React from 'react';
import type { ProjectSummary } from '@/lib/experiments/types';

/** What waits in a project he is not looking at, in words: running wins over new results. '' for nothing. */
const waiting = (p: ProjectSummary) => (p.running > 0 ? `${p.running} running` : p.fresh > 0 ? `${p.fresh} new result${p.fresh === 1 ? '' : 's'}` : '');

export function ProjectSwitch({ projects, showing, onShow, onAdd }: { projects: ProjectSummary[]; showing: string; onShow: (id: string) => void; onAdd: (name: string) => void }) {
  const [adding, setAdding] = React.useState(false);
  const row = React.useRef<HTMLDivElement>(null);
  // Enter, Escape or leaving the box ends it once: the box going away after Enter must not add the name again.
  const ended = React.useRef(false);
  const start = () => { ended.current = false; setAdding(true); };
  const end = (name: string) => {
    if (ended.current) return;
    ended.current = true;
    setAdding(false);
    if (name !== '') onAdd(name);
  };
  // The lit one stays in view when the row is wider than its room.
  React.useEffect(() => {
    const host = row.current?.parentElement, lit = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!host || !lit) return;
    if (lit.offsetLeft < host.scrollLeft || lit.offsetLeft + lit.offsetWidth > host.scrollLeft + host.clientWidth) host.scrollLeft = Math.max(0, lit.offsetLeft - 8);
  }, [showing, projects.length]);
  return (
    <div ref={row} className="xs-proj-in" style={{ display: 'contents' }}>
      {projects.map((p) => {
        const on = p.id === showing, wait = on ? '' : waiting(p);
        return (
          <button key={p.id} type="button" aria-pressed={on} onClick={() => { if (!on) onShow(p.id); }}
            title={on ? `Showing ${p.name}` : `Show ${p.name}${wait ? `: ${wait}` : ''}`}
            aria-label={`${p.name}, ${p.count} experiment${p.count === 1 ? '' : 's'}${wait ? `, ${wait}` : ''}${on ? ', showing' : ''}`}>
            {p.name}<small>{p.count}</small>
            {wait !== '' && <span className="xs-wait"><i aria-hidden="true" />{wait}</span>}
          </button>
        );
      })}
      {adding
        ? <input autoFocus aria-label="New project name" placeholder="New project" maxLength={40}
            onKeyDown={(event) => { if (event.key === 'Enter') end(event.currentTarget.value.trim()); else if (event.key === 'Escape') end(''); }}
            onBlur={(event) => end(event.currentTarget.value.trim())} />
        : <button type="button" className="xs-more" aria-label="Add a project" title="Add a project" onClick={start}>+</button>}
    </div>
  );
}
