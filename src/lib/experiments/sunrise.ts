// The experiment record as Sunrise reads it. Pure: the route, the page and the tests share it.
//
// The sun is today. On the sky are the experiments in play, one slice per active direction: running ones nearest
// the sun, then the ones that wait on him (a new result he has not marked reviewed, a follow-up flag, one ready to
// queue), then each direction's latest result, then other results from the
// last two weeks. Everything else is history, under the horizon. The engine's ring program holds 16 things, so
// the sky holds at most that many; the rest of what is recent stays in the history.
//
// Planned experiments are not on the sky: they wait in the Planned box, in the order they were planned. One that is
// ready to queue (its launch plan's rehearsal passed) is on the sky, though it is still planned and has not run.
// Neither has a number yet (types.ts's shownNumber): a form names one by its planned number ("P13", types.ts's
// planNumber) and its question.
import type { HorizonItem, HorizonZone } from '../horizon.ts';
import type { FormSpec } from '../sunrise/form-spec.ts';
import type { SunriseData } from '../sunrise/data.ts';
import { FIRST_PROJECT, STATUS_WORDS, needsReview, numbered, shownLabel, workspaceId, type Direction, type Experiment, type ExperimentStatus, type ExperimentStore, type ExperimentsView, type PlanReadiness, type PlannedEntry } from './types.ts';

// On the sky and in the workspace an experiment goes by its workspace id, made from its key: "exp-<key>" in the first
// project, "exp-<project>-<key>" in any other (types.ts's workspaceId; lib/experiments/brief.ts reads the same id).
const taskId = (id: string, project?: string) => workspaceId(project, id);

const SKY_MAX = 16;
const RECENT_DAYS = 14;
const ACTIVE_DAYS = 21;
const ZONES: Exclude<HorizonZone, 'hold'>[] = ['ignition', 'climb', 'altitude', 'orbit'];
// The far side's bounds (engine.ts's farBounds): fixed, so a ring is a place and not a stretch of the calendar.
const BOUNDS = { climb: 156, altitude: 324 };
const ringHours = (ring: number, through: number) =>
  ring === 0 ? through * 48 : ring === 1 ? 48 + through * (BOUNDS.climb - 48) : ring === 2 ? BOUNDS.climb + through * (BOUNDS.altitude - BOUNDS.climb) : BOUNDS.altitude + through * 1500;

const clip = (text: string, limit: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};
const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`);

export const byTime = (a: Experiment, b: Experiment) => (a.when < b.when ? -1 : a.when > b.when ? 1 : a.order - b.order || a.id.localeCompare(b.id));

/** A direction is on the sky when he says so; left unsaid, while it has work running or from the last three weeks. */
export function activeDirections(store: ExperimentStore): Set<string> {
  const latest = Math.max(0, ...store.experiments.map((e) => dayMs(e.when)));
  const active = new Set<string>();
  for (const direction of store.directions) {
    const mine = store.experiments.filter((e) => e.direction === direction.id);
    const recent = mine.some((e) => e.status === 'running' || (latest - dayMs(e.when)) / 864e5 <= ACTIVE_DAYS);
    if (direction.active ?? recent) active.add(direction.id);
  }
  return active;
}

/**
 * Where an experiment is placed: as its status says, but one marked ready whose plan can't be sent (no plan, or a
 * rehearsal that did not pass) is placed as planned. With no `plans` given, the status is believed.
 */
export function placedStatus(e: Experiment, plans?: PlanReadiness): ExperimentStatus {
  return e.status === 'ready' && plans !== undefined && plans[e.id] !== 'ok' ? 'planned' : e.status;
}

/**
 * The Planned box: every experiment placed as planned, in the order they were planned, the oldest first. They have no
 * number to sort by: a number is given when one starts.
 */
export function plannedBox(store: ExperimentStore, plans?: PlanReadiness): PlannedEntry[] {
  return store.experiments
    .filter((e) => placedStatus(e, plans) === 'planned')
    .sort((a, b) => a.order - b.order || byTime(a, b))
    .map((e) => ({ id: e.id, hint: plans?.[e.id] === 'blocked' ? 'needs a rehearsal' : e.status === 'ready' ? 'no launch plan' : '' }));
}

/** Which experiments are on the sky, and on which ring. Planned ones are not: they are in the Planned box. */
export function skyRings(store: ExperimentStore, plans?: PlanReadiness): Record<string, number> {
  const active = activeDirections(store);
  const sorted = [...store.experiments].sort(byTime);
  const latest = Math.max(0, ...sorted.map((e) => dayMs(e.when)));
  const rings: Record<string, number> = {};
  const mine = sorted.filter((e) => active.has(e.direction) && placedStatus(e, plans) !== 'planned');
  // A new result waits on his look, and one ready to queue on his press, as a flagged one does.
  for (const e of mine) if (e.status === 'running') rings[e.id] = 0; else if (e.flagged || e.status === 'ready' || needsReview(e)) rings[e.id] = 1;
  for (const id of active) {
    const last = [...mine].reverse().find((e) => e.direction === id && rings[e.id] === undefined);
    if (last) rings[last.id] = 2;
  }
  for (const e of [...mine].reverse()) if (rings[e.id] === undefined && (latest - dayMs(e.when)) / 864e5 <= RECENT_DAYS) rings[e.id] = 3;
  // Over the engine's limit, the outer rings give way first, oldest first.
  const kept = Object.keys(rings).sort((a, b) => rings[a]! - rings[b]! || byTime(sorted.find((e) => e.id === b)!, sorted.find((e) => e.id === a)!)).slice(0, SKY_MAX);
  return Object.fromEntries(kept.map((id) => [id, rings[id]!]));
}

/** An experiment as a Sunrise form: its direction and outcome, its question, and its answer as the line under it. */
export function experimentForm(e: Experiment, direction: Direction | undefined, ring: number | undefined, project?: string): FormSpec {
  // Its number leads the name, so a card can be told from its neighbours and matched to the record at a glance. One
  // that has not started has no number yet: its planned number leads instead ("P13 · question").
  const shown = shownLabel(e);
  const question = clip(e.question, 60), name = numbered(e, clip(e.question, shown === '' ? 60 : 60 - shown.length - 3));
  const next = e.status === 'running' ? 'Running now' : e.status === 'ready' ? 'Ready to queue' : e.status === 'planned' ? 'Planned' : needsReview(e) ? 'New result' : ring === 1 ? 'Needs follow-up' : clip(e.answer, 60);
  // Its 3D picture comes first, and shows however small the form is: on the sky every experiment is its picture
  // with its name beside it, as a tile is.
  const parts: FormSpec['parts'] = [{ kind: 'media', look: `scene:${e.picture || 'stack'}`, from: 0 }];
  if (e.numbers.length > 0) parts.push({ kind: 'chips', items: e.numbers.slice(0, 4).map((n) => clip(n, 40)) });
  if (e.notes.trim() !== '') parts.push({ kind: 'quote', text: clip(e.notes, 160), by: 'your note' });
  return {
    id: taskId(e.id, project), listType: 'want-to-do', shape: 'tile', icon: e.status === 'running' ? 'timer' : e.status === 'ready' ? 'flame' : e.status === 'planned' ? 'clock' : e.status === 'worked' ? 'check' : e.status === 'finding' ? 'spark' : 'chart',
    kind: `${direction?.name ?? 'No direction'} · ${STATUS_WORDS[e.status].toLowerCase()}`, name, next,
    what: clip(e.answer || e.details || 'No result yet.', 240), did: [],
    say: [question.replace(/[.…]*$/, ''), e.status === 'running' ? 'Running now.' : e.status === 'ready' ? 'Ready to queue: one press sends its jobs.' : e.status === 'planned' ? 'Planned, not started.' : clip(e.answer, 120)],
    // Not ready in Sunrise's sense: OpenClaw has started nothing here, so the workspace credits it with nothing.
    parts, ready: false, hasWork: false, filling: e.status === 'running',
  };
}

export function experimentsView(store: ExperimentStore, now: Date, plans?: PlanReadiness): ExperimentsView {
  const experiments = [...store.experiments].sort(byTime);
  const directionOf = new Map(store.directions.map((d) => [d.id, d]));
  const active = activeDirections(store);
  const sky = skyRings(store, plans);
  const forms: Record<string, FormSpec> = {};
  // A form says what is true of it now: one marked ready that can't be sent reads as planned.
  for (const e of experiments) forms[taskId(e.id, store.id)] = experimentForm({ ...e, status: placedStatus(e, plans) }, directionOf.get(e.direction), sky[e.id], store.id);
  const items: HorizonItem[] = [];
  for (const ring of [0, 1, 2, 3]) {
    // Within a ring the newest sits nearest the sun.
    const here = experiments.filter((e) => sky[e.id] === ring).reverse();
    here.forEach((e, index) => {
      const through = here.length < 2 ? 0.4 : 0.12 + 0.76 * index / (here.length - 1);
      const name = directionOf.get(e.direction)?.name ?? 'Other';
      items.push({
        id: taskId(e.id, store.id), listType: 'want-to-do', title: e.question, short: clip(e.question, 44), label: name, group: name,
        weight: 5 - ring, due: '', implied: false, hours: ringHours(ring, through), zone: ZONES[ring]!, day: e.day, left: '',
      });
    });
  }
  const sunrise: SunriseData = {
    horizon: {
      now: now.toISOString(), items, further: [], holds: [], stale: [], waiting: [], undated: [], undatedRest: [], wants: [], wantTracks: [], wantsBySection: {},
      cleared: [], dailies: [], dailyWeek: [],
      hiddenStale: 0, letGoThisWeek: 0, bounds: BOUNDS,
    },
    forms, today: [], current: {}, started: {},
  };
  return {
    id: store.id ?? FIRST_PROJECT,
    project: store.project,
    directions: [...store.directions].sort((a, b) => a.order - b.order).map((d) => ({ ...d, active: active.has(d.id), count: experiments.filter((e) => e.direction === d.id).length })),
    experiments, sky, planned: plannedBox(store, plans), sunrise,
  };
}
