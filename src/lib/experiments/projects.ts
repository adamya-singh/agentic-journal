// The projects of the Experiments page, and where each one's files are. The page keeps one record per project and
// shows one at a time. experiments/projects.json under the backend data dir lists them ({version: 1, projects}); a
// machine with no file has the two the page began with (SO-ARM-101 and Qwen Feature Playground), and the file is
// written when a project is added.
//
// The first project's files are where they always were (experiments/experiments.json, writeups.json, launches.json,
// charts.json, notes.json, monitor/). Every other project's files have the same names under
// experiments/projects/<id>/. projectDir decides this for every module.
import fs from 'node:fs';
import path from 'node:path';
import { backendDataDir, writeJsonFileAtomic } from '../backend-data.ts';
import { FIRST_PROJECT, PROJECT_ID, type Project } from './types.ts';

export class ExperimentError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const experimentsDir = () => path.join(backendDataDir(), 'experiments');

/** The folder of a project's files: the first project's are experiments/ itself, any other's experiments/projects/<id>/. */
export function projectDir(project: string = FIRST_PROJECT): string {
  if (project === FIRST_PROJECT) return experimentsDir();
  if (!PROJECT_ID.test(project)) throw new ExperimentError(`There is no project "${project}".`, 404);
  return path.join(experimentsDir(), 'projects', project);
}
/** A project's file, as its error messages name it: "experiments/projects/qwen/writeups.json". */
export const projectFileName = (project: string, name: string) => (project === FIRST_PROJECT ? `experiments/${name}` : `experiments/projects/${project}/${name}`);

/** The SO-ARM-101 checkout on the training machine. LAUNCH_ROOT names another. */
export const launchRoot = () => process.env.LAUNCH_ROOT || '/home/win10ubuntu/projects/SO-ARM-101';
export const QWEN_PROJECT = 'qwen';
const QWEN_ROOT = '/home/win10ubuntu/projects/qwen-feature-playground';

const file = () => path.join(experimentsDir(), 'projects.json');
type Kept = { version: 1; projects: Project[] };

/** The first project's name, from its record (no record yet: the seed's). */
function firstName(): string {
  try {
    const name = (JSON.parse(fs.readFileSync(path.join(experimentsDir(), 'experiments.json'), 'utf8')) as { project?: unknown }).project;
    if (typeof name === 'string' && name.trim() !== '') return name;
  } catch { /* no record yet, or one the store will complain about */ }
  return 'SO-ARM-101';
}

/** Every project, in the order the switch shows them. */
export function readProjects(): Project[] {
  let kept: Kept;
  try {
    kept = JSON.parse(fs.readFileSync(file(), 'utf8')) as Kept;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new ExperimentError('The list of projects could not be read. Check experiments/projects.json.', 500);
    return [
      { id: FIRST_PROJECT, name: firstName(), order: 0, root: launchRoot(), tools: true },
      { id: QWEN_PROJECT, name: 'Qwen Feature Playground', order: 1, root: QWEN_ROOT },
    ];
  }
  const projects = (Array.isArray(kept.projects) ? kept.projects : []).filter((p) => typeof p?.id === 'string' && PROJECT_ID.test(p.id));
  return projects.sort((a, b) => a.order - b.order);
}

/** The project a request names, or a 404 that says there is none. No project named is the first. */
export function requireProject(id: string = FIRST_PROJECT): Project {
  const found = readProjects().find((p) => p.id === id);
  if (found) return found;
  if (id === FIRST_PROJECT) return { id, name: firstName(), order: 0, root: launchRoot(), tools: true };
  throw new ExperimentError(`There is no project "${id}".`, 404);
}

/**
 * The project a request names (`?project=` or a body's `project`), checked: none named is the first project, so the
 * training machine's tools and OpenClaw's skills, which send bare experiment numbers, mean SO-ARM-101 as they always did.
 */
export function askedProject(value: unknown): string {
  if (value === undefined || value === null || value === '') return FIRST_PROJECT;
  if (typeof value !== 'string') throw new ExperimentError('Name the project by its id, as text.');
  return requireProject(value).id;
}

/**
 * Where a project's checkout is on the training machine: the first project's is LAUNCH_ROOT when set. '' when it
 * has none.
 */
export const projectRoot = (project: Project) => (project.id === FIRST_PROJECT ? launchRoot() : project.root);

/** Whether a project's checkout has the Journal's launch tools (tools/journal_launch.sh, tools/journal_metrics.py). */
export const hasLaunchTools = (project: Project) => project.id === FIRST_PROJECT || project.tools === true;

/** Adds a project to the list (the list is written here, the first time with the two it began with). */
export function keepProject(project: Omit<Project, 'order'>): Project {
  const projects = readProjects();
  const added: Project = { ...project, order: projects.reduce((most, p) => Math.max(most, p.order), -1) + 1 };
  writeJsonFileAtomic(file(), { version: 1, projects: [...projects, added] } satisfies Kept);
  return added;
}
