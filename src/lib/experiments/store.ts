import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { SEED } from './seed.ts';
import { SEED_QWEN } from './seed-qwen.ts';
import { ExperimentError, QWEN_PROJECT, keepProject, projectDir, projectFileName, readProjects, requireProject } from './projects.ts';
import {
  EXPERIMENT_STATUSES, FIRST_PROJECT, PROJECT_ID, RESULT_STATUSES, STATUS_WORDS, needsReview,
  type Direction, type Experiment, type ExperimentStore, type Project, type ProjectSummary,
} from './types.ts';

// Every function here is synchronous on purpose (as the action cards' store): Node runs each to completion, so
// two requests in this process can't interleave a read-modify-write of experiments.json.
//
// Each project has its own record (projects.ts says where its files are). Every function takes the project last;
// left out, it is the first project, so whatever names only an experiment's number keeps meaning SO-ARM-101's.

export { ExperimentError, experimentsDir, projectDir } from './projects.ts';

const storeFile = (project: string) => path.join(projectDir(project), 'experiments.json');
/** What a project's record is before anything was written for it: the seed it has, or nothing. */
const SEEDS: Record<string, ExperimentStore> = { [FIRST_PROJECT]: SEED, [QWEN_PROJECT]: SEED_QWEN };

/**
 * A project's record. A machine with no file yet starts from the project's seed (a new project from nothing); the
 * file is written on the first change. Reading never writes. An unknown project is a 404.
 */
export function readStore(project: string = FIRST_PROJECT): ExperimentStore {
  // The first project is always there; any other must be on the list.
  const known = project === FIRST_PROJECT ? null : requireProject(project);
  let store: ExperimentStore;
  try {
    store = JSON.parse(fs.readFileSync(storeFile(project), 'utf8')) as ExperimentStore;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new ExperimentError(`The experiment record could not be read. Check ${projectFileName(project, 'experiments.json')}.`, 500);
    store = SEEDS[project] ? structuredClone(SEEDS[project]) : { version: 1, project: known?.name ?? project, directions: [], experiments: [] };
  }
  return { ...store, id: project };
}
/** The first project's file is kept as it always was, without its id. */
function writeStore(store: ExperimentStore) {
  const project = store.id ?? FIRST_PROJECT;
  const kept: ExperimentStore = { ...store };
  if (project === FIRST_PROJECT) delete kept.id;
  writeJsonFileAtomic(storeFile(project), kept);
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const line = (max: number) => z.string().trim().max(max);
const list = (max: number, each: number) => z.array(line(each).min(1)).max(max);
const fields = {
  when: day,
  day: line(40),
  direction: line(60).min(1),
  status: z.enum(EXPERIMENT_STATUSES),
  question: line(300).min(1),
  answer: line(600),
  numbers: list(8, 80),
  details: line(4000),
  buildsOn: list(8, 12),
  notes: z.string().max(20000),
  flagged: z.boolean(),
  groups: list(12, 40),
  picture: line(40),
  model: line(20),
};
const patchSchema = z.object(fields).partial().strict();
const createSchema = z.object({ ...fields, question: fields.question.default('New experiment') }).partial().strict();

const shownDay = (when: string) => new Date(`${when}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fail = (error: z.ZodError) => new ExperimentError(error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join(' '));

function check(store: ExperimentStore, e: Experiment) {
  if (store.directions.length === 0) throw new ExperimentError('This project has no direction yet: add one under the horizon first, then the experiment.');
  if (!store.directions.some((d) => d.id === e.direction)) throw new ExperimentError(`There is no direction "${e.direction}".`);
  const known = new Set(store.experiments.map((other) => other.id));
  const missing = e.buildsOn.filter((id) => !known.has(id) || id === e.id);
  if (missing.length > 0) throw new ExperimentError(`It can't build on ${missing.join(', ')}: ${missing.length === 1 ? 'that is not another experiment' : 'those are not other experiments'}.`);
}

/**
 * One change to an experiment's fields. When it stops running and gets an outcome, its result is new: it waits for
 * him to mark it reviewed (`needsReview`), unless he set the outcome himself (`seen`). Going back to running or
 * planned, there is no result to review.
 */
export function updateExperiment(id: string, input: unknown, { now = new Date(), seen = false, project = FIRST_PROJECT }: { now?: Date; seen?: boolean; project?: string } = {}): Experiment {
  const parsed = patchSchema.safeParse(input);
  if (!parsed.success) throw fail(parsed.error);
  const store = readStore(project);
  const index = store.experiments.findIndex((e) => e.id === id);
  if (index < 0) throw new ExperimentError(`There is no experiment ${id}.`, 404);
  const before = store.experiments[index]!;
  const patch = parsed.data;
  const next: Experiment = { ...before, ...patch };
  // A new date shows as that date unless he wrote how it should show.
  if (patch.when !== undefined && patch.when !== before.when && patch.day === undefined) next.day = shownDay(patch.when);
  if (next.day === '') next.day = shownDay(next.when);
  check(store, next);
  const had = RESULT_STATUSES.includes(before.status), has = RESULT_STATUSES.includes(next.status);
  if (has && !had) {
    next.resultAt = now.toISOString();
    if (seen) next.reviewedAt = next.resultAt; else delete next.reviewedAt;
  } else if (!has) { delete next.resultAt; delete next.reviewedAt; }
  store.experiments[index] = next;
  writeStore(store);
  return next;
}

/**
 * He marks an experiment's result reviewed, or (false) it is put back to wait for him: by him, having pressed too
 * soon, or by whoever found something new in a result he had already read. Only an experiment with an outcome has
 * a result to review.
 */
export function reviewExperiment(id: string, reviewed: boolean, now = new Date(), project: string = FIRST_PROJECT): Experiment {
  const store = readStore(project);
  const e = store.experiments.find((other) => other.id === id);
  if (!e) throw new ExperimentError(`There is no experiment ${id}.`, 404);
  if (!RESULT_STATUSES.includes(e.status)) throw new ExperimentError(`Experiment ${id} has no result to review: it is ${STATUS_WORDS[e.status].toLowerCase()}.`);
  if (reviewed) {
    e.resultAt ??= now.toISOString();
    e.reviewedAt = now.toISOString();
  } else {
    e.resultAt = now.toISOString();
    delete e.reviewedAt;
  }
  writeStore(store);
  return e;
}

export function addExperiment(input: unknown, today: string, project: string = FIRST_PROJECT): Experiment {
  const parsed = createSchema.safeParse(input ?? {});
  if (!parsed.success) throw fail(parsed.error);
  const store = readStore(project);
  const number = store.experiments.reduce((most, e) => Math.max(most, Number.parseInt(e.id, 10) || 0), -1) + 1;
  const last = [...store.experiments].sort((a, b) => a.order - b.order).at(-1);
  const when = parsed.data.when ?? today;
  const created: Experiment = {
    id: String(number).padStart(2, '0'), when, day: parsed.data.day || shownDay(when), order: (last?.order ?? -1) + 1,
    direction: parsed.data.direction ?? last?.direction ?? store.directions[0]?.id ?? '', status: parsed.data.status ?? 'running',
    question: parsed.data.question ?? 'New experiment', answer: parsed.data.answer ?? '', numbers: parsed.data.numbers ?? [], details: parsed.data.details ?? '',
    buildsOn: parsed.data.buildsOn ?? [], notes: parsed.data.notes ?? '', flagged: parsed.data.flagged ?? false, groups: parsed.data.groups ?? [],
    picture: parsed.data.picture || 'stack', model: parsed.data.model ?? '',
  };
  check(store, created);
  store.experiments.push(created);
  writeStore(store);
  return created;
}

export function removeExperiment(id: string, project: string = FIRST_PROJECT): void {
  const store = readStore(project);
  if (!store.experiments.some((e) => e.id === id)) throw new ExperimentError(`There is no experiment ${id}.`, 404);
  store.experiments = store.experiments.filter((e) => e.id !== id).map((e) => ({ ...e, buildsOn: e.buildsOn.filter((other) => other !== id) }));
  writeStore(store);
}

/** Puts a direction on the sky or takes it off; null goes back to "while it has recent work". */
export function setDirectionActive(id: string, active: boolean | null, project: string = FIRST_PROJECT): Direction {
  const store = readStore(project);
  const direction = store.directions.find((d) => d.id === id);
  if (!direction) throw new ExperimentError(`There is no direction "${id}".`, 404);
  if (active === null) delete direction.active;
  else direction.active = active;
  writeStore(store);
  return direction;
}

const slugOf = (name: string, fallback: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || fallback;

export function addDirection(input: unknown, project: string = FIRST_PROJECT): Direction {
  const parsed = z.object({ name: line(40).min(1) }).strict().safeParse(input);
  if (!parsed.success) throw fail(parsed.error);
  const store = readStore(project);
  const name = parsed.data.name;
  if (store.directions.some((d) => d.name.toLowerCase() === name.toLowerCase())) throw new ExperimentError(`There is already a direction called "${name}".`);
  const slug = slugOf(name, 'direction');
  let id = slug;
  for (let n = 2; store.directions.some((d) => d.id === id); n++) id = `${slug}-${n}`;
  const used = new Set(store.directions.map((d) => d.hue % 10));
  let hue = 0;
  while (used.has(hue) && hue < 9) hue++;
  const direction: Direction = { id, name, hue, order: store.directions.reduce((most, d) => Math.max(most, d.order), -1) + 1 };
  store.directions.push(direction);
  writeStore(store);
  return direction;
}

// ---- Projects

/**
 * A new project, with its own record and nothing in it (no directions: the first experiment waits for one). Its id is
 * its name as a slug ("Qwen Feature Playground" is "qwen-feature-playground"), never "gpu" (the GPU's workspace is
 * "exp-gpu"). `root` is its checkout on the training machine, when it has one.
 */
export function addProject(input: unknown): Project {
  const parsed = z.object({
    name: line(40).min(1, 'Give the project a name.'),
    root: z.string().trim().max(300).refine((r) => r === '' || (r.startsWith('/') && !/[\n\0'"`$\\]/.test(r)), 'Give its checkout as an absolute path, or leave it out.').default(''),
  }).strict().safeParse(input);
  if (!parsed.success) throw fail(parsed.error);
  const { name, root } = parsed.data;
  const projects = readProjects();
  const taken = (id: string) => id === 'gpu' || projects.some((p) => p.id === id);
  if (projects.some((p) => p.name.toLowerCase() === name.toLowerCase() || readNameOf(p).toLowerCase() === name.toLowerCase())) throw new ExperimentError(`There is already a project called "${name}".`);
  const slug = slugOf(name, 'project');
  let id = slug;
  for (let n = 2; taken(id); n++) id = `${slug}-${n}`;
  if (!PROJECT_ID.test(id)) throw new ExperimentError(`"${name}" can't be made into a project id.`);
  return keepProject({ id, name, root });
}
/** A project's name as its record says it (the list's when the record can't be read). */
function readNameOf(project: Project): string {
  try { return readStore(project.id).project; } catch { return project.name; }
}

/** The project switch: every project in order, with how many experiments it has, how many run and how many new results wait. */
export function projectSummaries(): ProjectSummary[] {
  return readProjects().map((p) => {
    try {
      const store = readStore(p.id);
      return { id: p.id, name: store.project, count: store.experiments.length, running: store.experiments.filter((e) => e.status === 'running').length, fresh: store.experiments.filter(needsReview).length };
    } catch {
      // One project's record that can't be read does not take the switch down: its pill shows nothing waiting.
      return { id: p.id, name: p.name, count: 0, running: 0, fresh: 0 };
    }
  });
}
