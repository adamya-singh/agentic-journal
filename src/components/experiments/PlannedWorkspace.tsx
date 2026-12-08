'use client';

// The Planned workspace: what opens when he presses the Planned box on the sky (/experiments?open=planned). It is the
// workspace a task gets (TaskPane, under the project's plannedWorkspaceId, "exp-planned" or "exp-qwen-planned"), with
// chats about what to run next, and one sheet, "Planned": every experiment that has not started, as a card, the ones
// ready to queue first and then the box's own, oldest first. None has a number: an experiment is given its number when
// it starts. Each card carries its planned number instead ("P13", types.ts's planNumber), which is only for telling
// the planned ones apart, and the sheet can be narrowed to one by it ("P13", "p13", "13") or by words. Pressing a card puts that experiment's workspace in this one's place (ExperimentsView.tsx swaps them
// without closing the pane), and its "‹ Planned" brings this one back with the cards where he left them.
import React from 'react';
import { TaskPane } from '@/components/sunrise/TaskPane';
import { experimentOfWorkspace, numbered, planNumber, plannedWorkspaceId, type Experiment, type ExperimentsView } from '@/lib/experiments/types';
import { HUES } from './experiments-css';
import { SceneCanvas } from './SceneCanvas';
import { clip } from './naming';

/** Where he left the sheet: the direction he filtered by, what he typed in Find, and how far down he was. Kept per project for the session. */
export interface PlannedPlace { filter: string | null; find?: string; scroll: number }
const places = new Map<string, PlannedPlace>();
const PLACE_KEY = 'experiments-planned-place';
export function plannedPlace(project: string): PlannedPlace {
  const kept = places.get(project);
  if (kept) return kept;
  try {
    const stored = JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? '{}') as Record<string, PlannedPlace>;
    const one = stored[project];
    if (one && typeof one.scroll === 'number') return { filter: typeof one.filter === 'string' ? one.filter : null, find: typeof one.find === 'string' ? one.find : '', scroll: one.scroll };
  } catch { /* nothing kept: the top of the sheet, every direction */ }
  return { filter: null, scroll: 0 };
}
function keepPlace(project: string, place: PlannedPlace) {
  places.set(project, place);
  try {
    const stored = JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? '{}') as Record<string, PlannedPlace>;
    sessionStorage.setItem(PLACE_KEY, JSON.stringify({ ...stored, [project]: place }));
  } catch { /* kept for this visit only */ }
}

/** One card: the experiment, and the small tags for what the record knows of it. */
export interface PlannedCard { e: Experiment; tags: { word: string; kind: 'wait' | 'ok' | 'flag' }[] }
/** The cards of the sheet: the ready to queue first (they are on the sky), then the box's, in its order. */
export function plannedCards(view: Pick<ExperimentsView, 'experiments' | 'planned'>): PlannedCard[] {
  const byKey = new Map(view.experiments.map((e) => [e.id, e]));
  const inBox = new Set(view.planned.map((p) => p.id));
  const ready = view.experiments.filter((e) => e.status === 'ready' && !inBox.has(e.id)).map((e) => ({ e, hint: '' }));
  const box = view.planned.flatMap((p) => { const e = byKey.get(p.id); return e ? [{ e, hint: p.hint }] : []; });
  return [...ready, ...box].map(({ e, hint }) => ({
    e,
    tags: [
      ...(e.status === 'ready' ? [{ word: 'ready to queue', kind: 'ok' as const }] : []),
      // What the box says it waits on: "needs a rehearsal", "no launch plan" (or "launch plan ready", when it says so).
      ...(hint !== '' ? [{ word: hint, kind: /ready/i.test(hint) ? 'ok' as const : 'wait' as const }] : []),
      ...(e.flagged ? [{ word: 'follow-up', kind: 'flag' as const }] : []),
    ],
  }));
}
const firstLine = (text: string) => text.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? '';
/**
 * Whether a card is what he typed in Find: a planned number ("P13", "p13" or "13") finds that one alone; other words
 * are looked for in its question, details and notes.
 */
export function findsCard(e: Experiment, typed: string): boolean {
  const needle = typed.trim().toLowerCase();
  if (needle === '') return true;
  const plan = /^p?\s*(\d+)$/.exec(needle);
  if (plan) return planNumber(e) === `P${Number.parseInt(plan[1]!, 10)}`;
  return `${planNumber(e)} ${e.question} ${e.details} ${e.notes}`.toLowerCase().includes(needle);
}

/** The "Planned" sheet: the cards, the direction pills over them, and "+ Plan an experiment". */
export function PlannedSheet({ view, onOpen, onPlan }: {
  view: Pick<ExperimentsView, 'id' | 'project' | 'directions' | 'experiments' | 'planned'>;
  onOpen: (id: string) => void;
  /** Adds one as planned (in the direction showing, if one is chosen) and opens it; answers with what went wrong. */
  onPlan: (direction: string | null) => Promise<string | void>;
}) {
  const [place, setPlace] = React.useState(() => plannedPlace(view.id));
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const cards = plannedCards(view);
  const byKey = new Map(view.experiments.map((e) => [e.id, e]));
  // The directions with planned work, in their own order, each with how many.
  const directions = view.directions
    .map((d) => ({ d, count: cards.filter((c) => c.e.direction === d.id).length }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => a.d.order - b.d.order);
  const filter = directions.some(({ d }) => d.id === place.filter) ? place.filter : null;
  const find = place.find ?? '';
  const shown = cards.filter((c) => (filter === null || c.e.direction === filter) && findsCard(c.e, find));

  // Back where he was: the sheet scrolls in the workspace's surface, which is drawn with it.
  // The workspace lays itself out over its first frames (its columns follow the sky's width), so the place is put
  // back each time the sheet changes size, until he moves it himself or it has settled; until then a scroll the
  // browser made (clamping to a shorter sheet) is not taken for his.
  React.useLayoutEffect(() => {
    const scroller = root.current?.closest<HTMLElement>('.srw-work');
    const sheet = root.current;
    if (!scroller || !sheet) return;
    const target = plannedPlace(view.id).scroll;
    let settling = target > 0;
    const put = () => { if (settling) scroller.scrollTop = target; };
    const settled = () => { settling = false; watch?.disconnect(); };
    put();
    const watch = settling && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(put) : null;
    watch?.observe(sheet);
    watch?.observe(scroller);
    const timer = window.setTimeout(settled, 900);
    const seen = () => { if (!settling || Math.abs(scroller.scrollTop - target) <= 1) keepPlace(view.id, { ...plannedPlace(view.id), scroll: scroller.scrollTop }); };
    const his = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;
    scroller.addEventListener('scroll', seen, { passive: true });
    for (const type of his) scroller.addEventListener(type, settled, { passive: true });
    return () => {
      window.clearTimeout(timer);
      watch?.disconnect();
      scroller.removeEventListener('scroll', seen);
      for (const type of his) scroller.removeEventListener(type, settled);
    };
  }, [view.id]);
  const choose = (id: string | null) => { const next = { ...plannedPlace(view.id), filter: id }; keepPlace(view.id, next); setPlace(next); };
  const look = (typed: string) => { const next = { ...plannedPlace(view.id), find: typed }; keepPlace(view.id, next); setPlace(next); };
  const plan = async () => {
    setBusy(true);
    setError((await onPlan(filter)) ?? '');
    setBusy(false);
  };

  return (
    <div className="xq" ref={root}>
      <div className="xq-head">
        <h2>Planned, <em>oldest first.</em></h2>
        <p>None has a number yet: an experiment is given its number when it starts. Until then P1, P2, … tell the planned ones apart. Press one to open it.</p>
      </div>
      {cards.length > 0 && (
        <div className="xq-dirs">
          {directions.length > 1 && (
            <span className="xq-pills" role="group" aria-label="Show the planned experiments of one direction">
              <button type="button" className="xq-dir" aria-pressed={filter === null} onClick={() => choose(null)}>All<small>{cards.length}</small></button>
              {directions.map(({ d, count }) => (
                <button key={d.id} type="button" className="xq-dir" aria-pressed={filter === d.id} style={{ '--c': HUES[d.hue % 10] } as React.CSSProperties} onClick={() => choose(filter === d.id ? null : d.id)}>
                  <i />{d.name}<small>{count}</small>
                </button>
              ))}
            </span>
          )}
          <input type="search" className="xq-find" value={find} placeholder="Find P13, or words" aria-label="Find a planned experiment by its P number or its words"
            onChange={(event) => look(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && find !== '') { event.preventDefault(); look(''); } }} />
        </div>
      )}
      {cards.length === 0 && <p className="xq-quiet">Nothing is planned in {view.project}.</p>}
      {cards.length > 0 && shown.length === 0 && <p className="xq-quiet">No planned experiment here is “{find.trim()}”.</p>}
      <div className="xq-grid">
        {shown.map(({ e, tags }) => {
          const direction = view.directions.find((d) => d.id === e.direction);
          const on = e.buildsOn.flatMap((id) => { const other = byKey.get(id); return other ? [numbered(other, clip(other.question, 48))] : []; });
          const note = firstLine(e.notes), plan = planNumber(e);
          return (
            <button key={e.id} type="button" className="xq-card" style={{ '--c': HUES[(direction?.hue ?? 9) % 10] } as React.CSSProperties} onClick={() => onOpen(e.id)}
              aria-label={`Planned experiment${plan ? ` ${plan}` : ''}, ${direction?.name ?? 'no direction'}${tags.length > 0 ? `, ${tags.map((t) => t.word).join(', ')}` : ''}: ${e.question}`}>
              <span className="xq-pic xh-pic"><SceneCanvas scene={e.picture || 'stack'} sharp={2} label="" /></span>
              <span className="xq-text">
                <span className="xq-of"><i />{direction?.name ?? 'No direction'}{plan !== '' && <span className="xq-pn">{plan}</span>}</span>
                <span className="xq-q">{e.question}</span>
                {e.details.trim() !== '' && <span className="xq-d">{e.details}</span>}
                {on.length > 0 && <span className="xq-on">Builds on {on.join('; ')}</span>}
                {note !== '' && <span className="xq-note">{note}</span>}
                {tags.length > 0 && <span className="xq-tags">{tags.map((t) => <span key={t.word} className={`xq-tag ${t.kind}`}>{t.word}</span>)}</span>}
              </span>
            </button>
          );
        })}
        <button type="button" className="xq-card xq-plan" disabled={busy} onClick={() => void plan()}>
          <span>{busy ? 'Adding…' : '+ Plan an experiment'}</span>
          <small>{filter === null ? 'Planned, in this project. It opens for you to write its question.' : `Planned, in ${directions.find(({ d }) => d.id === filter)?.d.name}. It opens for you to write its question.`}</small>
        </button>
      </div>
      {error !== '' && <p className="xq-err" role="alert">{error}</p>}
    </div>
  );
}

/** At the head of the brief: how many wait, in which directions. */
function PlannedBrief({ view }: { view: ExperimentsView }) {
  const cards = plannedCards(view);
  const ready = cards.filter((c) => c.e.status === 'ready').length;
  const counts = view.directions.map((d) => ({ d, count: cards.filter((c) => c.e.direction === d.id).length })).filter(({ count }) => count > 0);
  return (
    <div className="xp">
      <div className="xp-in">
        <p className="xp-d">
          {cards.length === 0 ? `Nothing is planned in ${view.project}.` : `${cards.length - ready} planned${ready > 0 ? `, ${ready} ready to queue` : ''} in ${view.project}.`}
          {' '}An experiment is given its number when it starts; until then it goes by its planned number, P1, P2, …, and its question.
        </p>
        {counts.length > 0 && (
          <ul className="xq-counts">
            {counts.map(({ d, count }) => <li key={d.id} className="xp-dir" style={{ '--a': HUES[d.hue % 10] } as React.CSSProperties}><i />{d.name}<b>{count}</b></li>)}
          </ul>
        )}
        <p className="xp-rel">A chat here is told every planned experiment: ask it what to run next.</p>
      </div>
    </div>
  );
}

/** The Planned workspace. `onOpen` puts an experiment's workspace in its place; `onPlan` adds one as planned. */
export function PlannedWorkspace({ view, onOpen, onPlan, onClose, onGoto }: {
  view: ExperimentsView;
  onOpen: (id: string) => void;
  onPlan: (direction: string | null) => Promise<string | void>;
  onClose: () => void;
  onGoto: (id: string, project: string) => void;
}) {
  const count = plannedCards(view).length;
  return (
    <TaskPane
      taskId={plannedWorkspaceId(view.id)}
      named={`${view.project}: planned experiments`}
      data={view.sunrise}
      record
      briefHead={<PlannedBrief view={view} />}
      sheets={[{ id: 'planned', label: 'Planned', tag: String(count), node: <PlannedSheet view={view} onOpen={onOpen} onPlan={onPlan} /> }]}
      onClose={onClose}
      onGoto={(id) => { const found = experimentOfWorkspace(id); if (found) onGoto(found.id, found.project); }}
      onChanged={() => {}}
      onLetGo={() => {}}
      onUndo={() => {}}
    />
  );
}
