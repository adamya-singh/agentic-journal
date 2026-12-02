'use client';
// A project's timeline (lib/task-project.ts) as every task of the project shows it: in the brief, where a task's
// own stages used to be pictured, and above the workspace's tabs, where a job's rounds are. Done stops are green,
// the one the project is at is lit, and the task whose workspace this is has a ring. A stop that is another open
// task opens it.
import React from 'react';
import type { ProjectTimeline } from '@/lib/task-project';

/** Styles; the pane adds them to its own (and derives the dark ones). `.srp-path` and `.srw-rail` are the pane's and the job rail's. */
export const PROJECT_RAIL_CSS = `
.srw-proj{flex:none;max-width:900px}
.srw-proj-name{display:flex;align-items:baseline;gap:8px;min-width:0;margin:0;padding:6px 26px 0;font:500 10.5px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:#8a6a52}
.srw-proj-name b{flex:none;font-weight:600;color:var(--a)}
.srw-proj-name span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srw-proj-name em{flex:none;margin-left:auto;font-style:normal;letter-spacing:.04em;text-transform:none}
.srw-proj .srw-rail{max-width:none;padding-top:0}
.srw-proj .srp-path{animation:none}
/* Nine stops fit the workspace's width before it scrolls. */
.srw-proj .srp-path li{min-width:92px}
/* The task this workspace is for: a ring around its stop. */
.srw-proj .srp-path li.here{color:#22130a;font-weight:600}
.srw-proj .srp-path li.here::before{outline:2px solid var(--a);outline-offset:3px}
.srw-proj .srp-path li button{all:unset;display:block;width:100%;box-sizing:border-box;cursor:pointer;border-radius:6px}
.srw-proj .srp-path li button:hover{text-decoration:underline;text-underline-offset:3px}
.srw-proj .srp-path li button:hover small{text-decoration:none}
.srw-proj .srp-path li button:focus-visible{outline:2px solid var(--a);outline-offset:2px}
/* In the brief the column is narrow: the stops keep their room and the rest is a sideways scroll. */
.srw-proj.in-brief{max-width:none;margin:2px 0 4px}
.srw-proj.in-brief .srw-proj-name{padding:0 2px}
.srw-proj.in-brief .srw-rail{padding:0 0 8px}
.srw-proj.in-brief .srp-path li{min-width:96px}
.cols-1 .srw-proj-name{padding:4px 6px 0}
`;

export function ProjectRail({ project, onOpen, inBrief = false }: { project: ProjectTimeline; onOpen?: (taskId: string) => void; inBrief?: boolean }) {
  const rail = React.useRef<HTMLDivElement>(null);
  // A long project scrolls sideways: it opens on this task's stop, else on where the project is now.
  React.useEffect(() => {
    const host = rail.current;
    const stop = host?.querySelector<HTMLElement>('li.here') ?? host?.querySelector<HTMLElement>('li.now');
    if (!host || !stop || host.scrollWidth <= host.clientWidth) return;
    const box = host.getBoundingClientRect(), at = stop.getBoundingClientRect();
    host.scrollLeft += at.left - box.left - (host.clientWidth - at.width) / 2;
  }, [project.id, project.stops.length]);
  if (project.stops.length === 0) return null;
  return (
    <div className={`srw-proj${inBrief ? ' in-brief' : ''}`}>
      <p className="srw-proj-name"><b>Project</b><span>{project.name}</span><em>{project.done} of {project.stops.length}</em></p>
      <div ref={rail} className="srw-rail" aria-label={`The project's timeline: ${project.name}`}>
        <ol className="srp-path">
          {project.stops.map((stop) => {
            const words = <>{stop.label}{stop.note && <small>{stop.note}</small>}</>;
            const opens = !!stop.taskId && !stop.here && !!onOpen;
            return (
              <li key={stop.key} className={[stop.state, stop.here ? 'here' : ''].filter(Boolean).join(' ') || undefined} aria-current={stop.here ? 'step' : undefined}>
                {opens ? <button type="button" title="Open this task" onClick={() => onOpen!(stop.taskId!)}>{words}</button> : words}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
