// The experiment record: every experiment of a project, by direction of work. The Experiments page shows it on
// Sunrise's sky (what is in play now) and under the horizon (the history, back to the project's start).
import type { SunriseData } from '../sunrise/data.ts';

export const EXPERIMENT_STATUSES = ['worked', 'failed', 'mixed', 'finding', 'running', 'ready', 'planned'] as const;
export type ExperimentStatus = typeof EXPERIMENT_STATUSES[number];
export const STATUS_WORDS: Record<ExperimentStatus, string> = { worked: 'Worked', failed: "Didn't work", mixed: 'Partly', finding: 'Finding', running: 'Running', ready: 'Ready to queue', planned: 'Planned' };

export interface Experiment {
  id: string;            // "07": its number, in the order it was run
  when: string;          // YYYY-MM-DD, the day it started
  day: string;           // the date as shown: "Aug 3", "Nov 12–17"
  order: number;         // breaks ties between experiments on the same day
  direction: string;     // a Direction's id
  status: ExperimentStatus;
  question: string;
  answer: string;        // one line; '' while it runs
  numbers: string[];     // the few figures that carry the result
  details: string;
  buildsOn: string[];    // ids of earlier experiments; the first is the one it grew out of
  notes: string;         // his own notes
  flagged: boolean;      // needs follow-up
  groups: string[];      // his own groupings; an experiment can be in several
  picture: string;       // which 3D scene stands for it (components/experiments/scenes.ts's PICTURES)
  model: string;         // the network it trained, drawn in its workspace: one of MODELS, or ''
  resultAt?: string;     // when its result came in (it stopped running and got an outcome), ISO; left out for results from before this was kept
  reviewedAt?: string;   // when he marked that result reviewed, ISO
}

/** The outcomes: what an experiment is once it has run. */
export const RESULT_STATUSES: readonly ExperimentStatus[] = ['worked', 'failed', 'mixed', 'finding'];
/** Its result is in and he has not marked it reviewed: it waits on him, and says so wherever it is shown. */
export const needsReview = (e: Pick<Experiment, 'status' | 'resultAt' | 'reviewedAt'>): boolean =>
  RESULT_STATUSES.includes(e.status) && e.resultAt !== undefined && (e.reviewedAt === undefined || e.reviewedAt < e.resultAt);

export interface Direction {
  id: string;
  name: string;
  hue: number;           // 0 to 9: which of the page's ten colours
  order: number;
  active?: boolean;      // on the sky. Left out, a direction is active while it has recent or running work.
}

export interface ExperimentStore {
  version: 1;
  id?: string;           // the project's id ("so-arm-101", "qwen"). Not kept in the first project's file: the store fills it in on reading.
  project: string;       // the project's name, as shown
  directions: Direction[];
  experiments: Experiment[];
}

// ---- Projects. The Experiments page keeps one record per project and shows one at a time.
/** The project the page began with. Its files are where they always were, and a request that names no project means this one. */
export const FIRST_PROJECT = 'so-arm-101';
/** A project's id: lower-case letters, digits and single hyphens. "gpu" is taken: "exp-gpu" is the GPU's workspace. */
export const PROJECT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export interface Project {
  id: string;
  name: string;
  order: number;
  root: string;          // its checkout on the training machine ("/home/win10ubuntu/projects/qwen-feature-playground"); '' when it has none
  tools?: boolean;       // its checkout has the Journal's launch tools (tools/journal_launch.sh, journal_metrics.py). The first project's always has; left out, a project has none, so its experiments get no launch plan
}
/** One pill of the project switch: its name, how many experiments, and what waits in it. */
export interface ProjectSummary { id: string; name: string; count: number; running: number; fresh: number }
/** One of his own notes on a project, shown at the foot of its page, newest first. */
export interface ProjectNote { id: string; text: string; at: string }   // `at`: ISO time it was written

/**
 * The id an experiment goes by in the workspace's stores (its work, its tabs, its chats). The first project keeps the
 * id it always had ("exp-62": what is kept under it stays); any other project's is "exp-<project>-<number>" ("exp-qwen-00").
 */
export const workspaceId = (project: string | undefined, id: string) => (project === undefined || project === FIRST_PROJECT ? `exp-${id}` : `exp-${project}-${id}`);
/** The experiment a workspace id names, or null when the id is a task's or the GPU's. Experiment ids are numbers ("07", "112"). */
export function experimentOfWorkspace(taskId: string): { project: string; id: string } | null {
  const found = /^exp-(?:([a-z0-9]+(?:-[a-z0-9]+)*)-)?(\d+)$/.exec(taskId);
  return found ? { project: found[1] ?? FIRST_PROJECT, id: found[2]! } : null;
}

/**
 * What the GPU's history says was on it ("60", "qwen:00", "~name" or null; gpu-history.ts), read: an experiment of a
 * project (a bare number is the first project's), jobs in no record (by the queue's name for them), or nothing.
 */
export function onGpuOf(on: string | null): { project: string; id: string } | { name: string } | null {
  if (on === null) return null;
  if (on.startsWith('~')) return { name: on.slice(1) };
  const colon = on.indexOf(':');
  return colon < 0 ? { project: FIRST_PROJECT, id: on } : { project: on.slice(0, colon), id: on.slice(colon + 1) };
}

/** The networks the experiments trained: a name and a line about it, by key. */
export const MODELS: Record<string, readonly [string, string]> = {
  mlp: ['The step-by-step clone', 'One small network, one action per look.'],
  chunk: ['The chunk policy', 'Same inputs, but one look now produces 3 seconds of motion.'],
  cnn: ['The vision policy (CNN, 2.71M weights)', 'The v2 trunk is shown. Runs before Sep 10 used the older v1 trunk, which shrank the image to a 4×4 grid.'],
  act: ['ACT (51.6M weights)', 'It runs the first 30 of its 90 planned steps, then looks again.'],
  pi05: ['pi0.5 with LoRA rank 16', 'A pretrained vision-language-action model; only small adapter weights were trained, for 10k steps.'],
  'qwen-sae': ['Qwen3-8B with the layer-36 SAE (TopK 64, 65,536 features)', 'Qwen reads the chat; the SAE rewrites its layer-36 activations as 64 active features out of 65,536.'],
};

/** Which ring of the sky an experiment in play sits on, nearest the sun first. */
export const SKY_RINGS = [
  ['Running', 'right now'], ['Needs you', 'new results, flagged'], ['Latest', 'per direction'], ['Recent', 'last two weeks'],
  // Past the fourth ring: what is in play but found no room nearer the sun.
  ['Also in play', 'no room nearer'], ['', ''], ['', ''], ['', ''],
] as const;

/** One line of the Planned box. `hint` says what it waits on, when the record knows ("needs a rehearsal"), else ''. */
export interface PlannedEntry { id: string; hint: string }
/** By experiment id, for the ones with a launch plan: whether the plan can be sent as it stands (launches.ts's planReadiness). */
export type PlanReadiness = Record<string, 'ok' | 'blocked'>;
/** How many of the planned show before the box is opened. */
export const PLANNED_SHOWN = 3;

export interface ExperimentsView {
  id: string;                         // the project's id
  project: string;                    // the project's name
  directions: (Direction & { active: boolean; count: number })[];
  experiments: Experiment[];          // all of them, oldest first
  sky: Record<string, number>;        // id -> ring, for the ones on the sky
  planned: PlannedEntry[];            // the Planned box: planned and not ready to queue, the next to do first
  sunrise: SunriseData;               // the sky as Sunrise's engine reads it; there an experiment goes by its workspaceId ("exp-62", "exp-qwen-00")
}

// ---- The write-up of one experiment: what the "Write-up" tab of its workspace shows.
export const PREDICTION_RESULTS = ['held', 'failed', 'half', 'open'] as const;
export const PREDICTION_WORDS: Record<typeof PREDICTION_RESULTS[number], string> = { held: 'Held', failed: 'Failed', half: 'Half', open: 'Not yet known' };
export const STAGE_STATES = ['done', 'trouble', 'running', 'waiting'] as const;

// ---- The post a write-up reads as: sections that open as a sentence or two and zoom into the whole story.
export const POST_TONES = ['accent', 'blue', 'soft', 'grey', 'good', 'bad', 'warn'] as const;
export type PostTone = typeof POST_TONES[number];
export type PostFigure =
  /** One bar per row, out of `of`: a scoreboard against its baselines. */
  | { type: 'bars'; of: number; rows: { label: string; value: number; note: string; tone: PostTone; strong: boolean }[] }
  /** Curves over one x axis. `end` labels a line's last point, `marks` are level lines (a bar set beforehand), `callouts` point at one spot. */
  | { type: 'lines'; x: string; log: boolean;
      series: { name: string; tone: PostTone; dashed: boolean; thin: boolean; points: [number, number][]; end: string }[];
      marks: { y: number; label: string }[]; callouts: { x: number; y: number; label: string; tone: PostTone }[] }
  /** One row per policy, one cell per case, one small bar per try: each character of a cell is a `legend` code. */
  | { type: 'outcomes'; column: string; legend: { code: string; label: string; tone: PostTone }[]; rows: { label: string; cells: string[]; total: string; gap: boolean }[] }
  /** One upright bar per case, each with its own tone and a word on top. */
  | { type: 'columns'; x: string; log: boolean; bars: { label: string; value: number; tone: PostTone; top: string }[]; marks: { y: number; label: string }[] };
export type PostBlock =
  | { kind: 'text'; text: string }                       // a paragraph, as markdown (bold, italic, code, links)
  | { kind: 'listing'; text: string }                    // fixed-width lines, like a queue's log
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'figure'; figure: PostFigure; caption: string }
  | { kind: 'command'; text: string }
  | { kind: 'files'; files: { path: string; note: string }[] }
  | { kind: 'predictions'; items: { text: string; result: 'held' | 'failed' | 'half' | 'open' }[] }   // written down before the run
  | { kind: 'checks'; items: { text: string; ok: boolean }[] }                                        // what makes it fair (ok) and its limits
  | { kind: 'next'; items: { title: string; why: string }[] };                                        // follow-ups, each one press from being an experiment
export interface PostSection {
  name: string;                        // "Problem", "Why · training length"
  gist: string;                        // what it says in a sentence or two: all that shows until he zooms in
  story: PostBlock[];                  // one zoom in: the paragraph and its chart
  detail: PostBlock[];                 // two zooms in: settings, every number, files. May be empty.
}
export interface RunPost { title: string; tldr: string; sections: PostSection[] }

export interface WriteupPart {
  title: string;                       // "Do the two skills stack in one policy?"
  why: string;
  did: string;
  predictions: { text: string; result: typeof PREDICTION_RESULTS[number] }[];   // written down before the run
  table: { head: string[]; rows: { cells: string[]; mark: '' | 'baseline' | 'ours' }[] } | null;   // a number needs its baseline in the same table
  conclusion: string;
}
export interface Writeup {
  // Without a post: what it asks, part by part
  question: string;                    // the short version: what it asks,
  measure: string;                     // what is measured,
  outcome: string;                     // and what came out
  setup: string;                       // what a new intern needs to know first
  parts: WriteupPart[];
  trust: { text: string; ok: boolean }[];   // fair-comparison checks (ok) and limits (not ok)
  meaning: string;                     // what it means for the decision
  lesson: string;                      // the one lesson
  next: { title: string; why: string }[];   // follow-ups, each one press from being an experiment
  log: string;                         // the research-log entry, as markdown
  // How the run went
  run: {
    state: string;                     // "Finished" or "Running: order, 9 of 18 trainers"
    line: string;                      // "Nov 21 · 6 of 6 stages · nothing left in the queue"
    watch: { title: string; note: string; href: string }[];   // videos and curves; href may be ''
    command: string;                   // how to run it live on the training machine
    stages: { name: string; note: string; state: typeof STAGE_STATES[number] }[];
    housekeeping: { text: string; ok: boolean }[];
    files: { path: string; note: string }[];
  };
  // When given, the tab reads as this post and shows none of the fields above but run.state and run.line.
  post?: RunPost | null;
  updated: string;                     // ISO time it was last written
}
