// An experiment as the task workspace reads it. Sunrise opens an experiment to the same workspace a task gets
// (the brief, the work surfaces, the chats with OpenClaw), so the workspace's services are told an experiment is
// there under its workspace id and given its brief from its project's record: "exp-<key>" in the first project
// (SO-ARM-101: every workspace kept before projects keeps opening), "exp-<project>-<key>" in another
// ("exp-qwen-00"; types.ts's workspaceId). The id is made from the experiment's key, never its number, so a planned
// experiment's chats are still there once it starts and is given its number. Experiments are not tasks: they are on
// no list, are never due and are never done or let go.
//
// Three are in no record: the GPU's workspace ("exp-gpu"), each project's Planned box's ("exp-planned",
// "exp-qwen-planned"; types.ts's plannedWorkspaceId), whose brief lists that project's planned experiments, and each
// project's own chats ("exp-project", "exp-qwen-project"; projectChatId), whose brief is the whole project.
import type { BriefTaskRef, TaskBrief } from '../task-brief.ts';
import { readStore } from './store.ts';
import { planReadiness } from './launches.ts';
import { activeDirections, plannedBox } from './sunrise.ts';
import { projectRoot, readProjects, requireProject } from './projects.ts';
import { readWriteup, writeupSummary } from './writeups.ts';
import { chartsSummary } from './charts.ts';
import { readNotes } from './notes.ts';
import { keptQueue } from './queue-read.ts';
import {
  FIRST_PROJECT, PLAN_KEYS_FROM, STATUS_WORDS, experimentOfWorkspace, findExperiment, needsReview, numbered, planNumber, plannedWorkspaceOf, projectChatOf, shownNumber, unstarted, workspaceId,
  type Experiment, type ExperimentStore, type PlanReadiness, type Project,
} from './types.ts';
import { HEAT_LIMIT, gpuHistoryDir, lastReading, onGpuOf, weekSummary } from './gpu-history.ts';

const PREFIX = 'exp-';
/** The id an experiment goes by in the workspace's stores (its work, its tabs, its chats). */
export const experimentTaskId = (id: string, project: string = FIRST_PROJECT) => workspaceId(project, id);
/** The key of the experiment a workspace id names, or null when the id is a task's, the GPU's or a Planned box's. */
export const experimentIdOf = (taskId: string) => experimentOfWorkspace(taskId)?.id ?? null;

const clip = (text: string, limit: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`;
};
function find(taskId: string): { experiment: Experiment; all: Experiment[]; direction: string; project: Project } | null {
  const named = experimentOfWorkspace(taskId);
  if (named === null) return null;
  let project: Project, store;
  try { project = requireProject(named.project); store = readStore(named.project); } catch { return null; }   // a project there is none of opens nothing
  const experiment = store.experiments.find((e) => e.id === named.id);
  if (!experiment) return null;
  return { experiment, all: store.experiments, direction: store.directions.find((d) => d.id === experiment.direction)?.name ?? 'Experiments', project: { ...project, name: store.project } };
}

/** The GPU has a workspace too (its history, and chats about it), under this id. It is in no record. */
export const GPU_TASK_ID = `${PREFIX}gpu`;
const GPU_TITLE = 'The GPU on the training machine: how it has been used';

/** A project's Planned box, as its workspace is opened on it: the project and its record, or null when there is no such project. */
function findPlanned(taskId: string): { project: Project; store: ExperimentStore } | null {
  const named = plannedWorkspaceOf(taskId);
  if (named === null) return null;
  try {
    const project = requireProject(named), store = readStore(named);
    return { project: { ...project, name: store.project }, store };
  } catch { return null; }
}
const plannedTitle = (project: Project) => `${project.name}: planned experiments`;

/** A project's own chats, as they are opened: the project and its record, or null when there is no such project. */
function findProjectChat(taskId: string): { project: Project; store: ExperimentStore } | null {
  const named = projectChatOf(taskId);
  if (named === null) return null;
  try {
    const project = requireProject(named), store = readStore(named);
    return { project: { ...project, name: store.project }, store };
  } catch { return null; }
}
const projectChatTitle = (project: Project) => `${project.name}: the whole project`;

/** What the workspace's stores need to know an experiment is there: an id and its words. */
export function experimentRef(taskId: string): BriefTaskRef | null {
  if (taskId === GPU_TASK_ID) return { task: { id: taskId, text: GPU_TITLE }, listType: 'want-to-do' };
  const planned = findPlanned(taskId);
  if (planned) return { task: { id: taskId, text: plannedTitle(planned.project) }, listType: 'want-to-do' };
  const whole = findProjectChat(taskId);
  if (whole) return { task: { id: taskId, text: projectChatTitle(whole.project) }, listType: 'want-to-do' };
  const found = find(taskId);
  return found ? { task: { id: taskId, text: found.experiment.question }, listType: 'want-to-do' } : null;
}

/** The brief of an experiment: what it asked and found, its numbers, what it built on and led to, and his notes. */
export function experimentBrief(taskId: string, now = new Date()): TaskBrief | null {
  if (taskId === GPU_TASK_ID) return gpuBrief(now);
  const planned = findPlanned(taskId);
  if (planned) return plannedBrief(taskId, planned.project, planned.store, now);
  const whole = findProjectChat(taskId);
  if (whole) return projectBrief(taskId, whole.project, whole.store, now);
  const found = find(taskId);
  if (!found) return null;
  const { experiment: e, all, direction, project } = found;
  const writeup = readWriteup(e.id, project.id);
  // What a chat is told of the experiment: his notes, kept short so the write-up after them is never the part cut,
  // and where its runs are on W&B with the charts its Write-up tab draws.
  const told = [e.notes.trim().slice(0, 500), chartsSummary(e.id, project.id), writeup ? writeupSummary(e.id, writeup, project.id) : ''].filter(Boolean).join('\n\n');
  const related = (other: Experiment, rel: string) => ({ taskId: experimentTaskId(other.id, project.id), short: clip(numbered(other, other.question), 60), rel, day: other.day, state: 'done' as const, src: 'rule' as const });
  return {
    id: taskId, listType: 'want-to-do', kind: 'build', title: e.question, short: clip(e.question, 44), group: direction, course: null,
    when: { due: null, day: e.day, left: null, zone: 'undated', implied: false, where: null, note: null },
    stakes: e.answer || null,
    next: null,
    steps: [],
    facts: [
      // Which project it is, and where that project's checkout is on the training machine, so a chat looks in the right one.
      { k: 'Project', v: `${project.name} (id "${project.id}"; GET /api/experiments?project=${project.id})`, src: 'rule' },
      ...(projectRoot(project) ? [{ k: 'Checkout', v: `${projectRoot(project)} on the training machine (ssh win11)`, src: 'rule' as const }] : []),
      ...experimentFacts(e),
      { k: 'Outcome', v: STATUS_WORDS[e.status], src: 'rule' },
      ...e.numbers.map((number, index) => ({ k: index === 0 ? 'Numbers' : '', v: number, src: 'rule' as const })),
    ],
    links: [],
    flags: e.flagged ? [{ level: 'info', text: 'You flagged this for follow-up.', src: 'rule' }] : [],
    related: [
      ...e.buildsOn.flatMap((id) => { const other = all.find((x) => x.id === id); return other ? [related(other, 'builds on')] : []; }),
      ...all.filter((other) => other.buildsOn.includes(e.id)).map((other) => related(other, 'led to')),
    ],
    runway: false,
    sections: [
      ...(e.details ? [{ title: 'Details', markdown: e.details, src: 'rule' as const }] : []),
      ...(e.notes.trim() ? [{ title: 'Your notes', markdown: e.notes, src: 'notes' as const }] : []),
    ],
    history: [], notesMarkdown: told || null, images: [], generatedAt: now.toISOString(), hook: null, agent: null,
  };
}

/** The GPU's brief: the newest reading, what is on it and the last week, which is also what a chat about it is told. */
function gpuBrief(now: Date): TaskBrief {
  const reading = lastReading(now.getTime()), week = weekSummary(now.getTime());
  const on = onGpuOf(reading?.on ?? null);
  const names = (() => { try { return new Map(readProjects().map((p) => [p.id, p.name])); } catch { return new Map<string, string>(); } })();
  // The history keeps the experiment's key: it is named by the number it is shown by, and its key when that differs.
  const onWords = on === null ? 'nothing (idle)' : 'name' in on ? `jobs in no project's record (${on.name})`
    : on.project === FIRST_PROJECT ? keyWords(on.project, on.id) : `${names.get(on.project) ?? on.project}'s ${keyWords(on.project, on.id)} (workspace ${workspaceId(on.project, on.id)})`;
  const told = [
    reading
      ? `Newest reading of the GPU (${new Date(reading.at).toISOString()}): ${Math.round(reading.busy)} % busy, ${(reading.memory / 1024).toFixed(1)} GB of memory in use, ${Math.round(reading.heat)} °C (it slows itself down at ${HEAT_LIMIT} °C), ${reading.power} W${reading.fan === null ? '' : `, fan at ${Math.round(reading.fan)} %`}. On it: ${onWords}.${reading.cpu === null ? '' : ` The machine's processors are ${Math.round(reading.cpu)} % busy all together (the busiest one ${Math.round(reading.core ?? reading.cpu)} %)${reading.ram === null ? '' : `, with ${(reading.ram / 1024).toFixed(1)} GB of its own memory in use`}.`}`
      : 'There is no reading of the GPU from the last ten minutes: the training machine may be off or unreachable.',
    week.readings > 0 ? `Last 7 days: about ${Math.round(week.working)} h working (over 10 % busy), ${Math.round(week.idle)} h idle, ${Math.round(week.unread)} h with no reading; the most memory in use was ${(week.mostMemory / 1024).toFixed(1)} GB.` : '',
    `Every reading (one each half minute, 30 days) is a line of ${gpuHistoryDir()}/<YYYY-MM-DD>.jsonl: [time in s, busy %, memory MiB, heat °C, power W, fan %, what was on it (a bare number is an SO-ARM-101 experiment, "<project>:<number>" another project's, "~name" jobs in no record), processors busy %, machine memory MiB, busiest processor %]. The queue itself is \`tsp -l\` on the training machine (ssh win11).`,
  ].filter(Boolean).join('\n\n');
  return {
    id: GPU_TASK_ID, listType: 'want-to-do', kind: 'build', title: GPU_TITLE, short: 'The GPU', group: 'Training machine', course: null,
    when: { due: null, day: '', left: null, zone: 'undated', implied: false, where: null, note: null },
    stakes: null, next: null, steps: [],
    facts: reading ? [{ k: 'On it', v: onWords, src: 'rule' }] : [],
    links: [], flags: [], related: [], runway: false, sections: [],
    history: [], notesMarkdown: told, images: [], generatedAt: now.toISOString(), hook: null, agent: null,
  };
}

/** An experiment of a project's record, named by its key, as a line about the GPU says it: "experiment 82 (key 9001)". */
function keyWords(project: string, key: string): string {
  let e: Experiment | undefined;
  try { e = findExperiment(readStore(project).experiments, key); } catch { e = undefined; }
  if (!e || e.id !== key) return `experiment ${key}`;
  const shown = shownNumber(e);
  const plan = planNumber(e);
  return shown === '' ? `the planned experiment ${plan === '' ? '' : `${plan} `}"${clip(e.question, 60)}" (key ${key})` : shown === key ? `experiment ${shown}` : `experiment ${shown} (key ${key})`;
}

const FILED = "what its write-up, launch plan, charts and chats are filed under, and what the training machine's tools are given";
/** How a chat is told what "P13" means: he names a planned experiment by its planned number; API calls send the key. */
const planWords = (plan: string, key: string) => `He calls it ${plan}, its planned number (only among the planned experiments: not a timeline number, and gone once it starts); in API calls send its key, ${key} (the routes take "${plan}" too).`;
/**
 * Its number and date, and its key when that is not its number: a chat names it by the one and files by the other.
 * A planned one has no number: its planned number ("P13"), which is how he names it, and its key.
 */
function experimentFacts(e: Experiment): TaskBrief['facts'] {
  const shown = shownNumber(e), plan = planNumber(e);
  if (shown === '') return [
    { k: 'Experiment', v: `${plan === '' ? 'Planned' : `${plan}, planned`}, no number yet (it is given one when it starts), ${e.day}`, src: 'rule' },
    { k: 'Key', v: `${e.id}, not a number: ${FILED}.${plan === '' ? '' : ` ${planWords(plan, e.id)}`}`, src: 'rule' },
  ];
  return [
    { k: 'Experiment', v: `${shown}, ${e.day}`, src: 'rule' },
    ...(shown === e.id ? [] : [{ k: 'Key', v: `${e.id}, not its number: ${FILED}. The Journal's routes take either.`, src: 'rule' as const }]),
  ];
}

/** What a chat is told in its first turn is cut at about 1,500 characters of notes (task-chat.ts): the Planned brief's notes stay under it. */
const PLANNED_NOTES_MAX = 1450;
/** A planned experiment's details in the Planned brief: at most this much each, less when many share the room. */
const PLANNED_DETAILS_MAX = 240;

/**
 * The brief of a project's Planned box: what a chat about the planned experiments needs. Each one in the box's order
 * (the order they were planned), by its planned number ("P13", which is how he names it) and its key, with its
 * direction, what it builds on, whether it has a launch plan and whether that plan's rehearsal passed: none has a
 * number yet. The ones ready to queue (on the sky) follow.
 */
function plannedBrief(taskId: string, project: Project, store: ExperimentStore, now: Date): TaskBrief {
  let plans: PlanReadiness | undefined;
  try { plans = planReadiness(project.id); } catch { plans = undefined; }   // unreadable launches: each is placed as its status says
  const box = plannedBox(store, plans);
  const byKey = new Map(store.experiments.map((e) => [e.id, e]));
  const inBox = box.map((p) => byKey.get(p.id)!).filter(Boolean);
  const ready = store.experiments.filter((e) => unstarted(e) && !box.some((p) => p.id === e.id)).sort((a, b) => a.order - b.order);
  const directionOf = (id: string) => store.directions.find((d) => d.id === id)?.name ?? id;
  const other = (key: string) => { const o = byKey.get(key); return o ? shownNumber(o) || planNumber(o) || `key ${o.id}` : key; };
  const plan = (e: Experiment) => (plans?.[e.id] === 'ok' ? 'launch plan, rehearsal passed' : plans?.[e.id] === 'blocked' ? 'launch plan, rehearsal not passed' : 'no launch plan');
  // "P13: question (…; key 9013; …)"; one planned before plan keys has no planned number and goes by its key alone.
  const line = (e: Experiment) => `${planNumber(e) === '' ? '' : `${planNumber(e)}: `}${clip(e.question, 90)} (${directionOf(e.direction)}; key ${e.id}${e.buildsOn.length > 0 ? `; builds on ${e.buildsOn.map(other).join(', ')}` : ''}; ${plan(e)})`;
  const query = project.id === FIRST_PROJECT ? '' : `?project=${project.id}`;
  const head = [
    `A planned experiment has no number: it is given the next number when it starts (running, or an outcome), and keeps its key for good. Its write-up, launch plan, charts and chats are filed under the key, and the training machine's tools are given the key.`,
    `Change one: POST /api/experiments {"op": "update", "project": "${project.id}", "id": "<key>", "patch": {...}}. Plan a new one: {"op": "create", "project": "${project.id}", "experiment": {"status": "planned", "question": "...", "direction": "<direction id>"}}. Whole record: GET /api/experiments${query}`,
  ].join('\n');
  const described = [...inBox, ...ready].filter((e) => e.details.trim() !== '');
  const title = '\n\nTheir details:';
  const each = described.length === 0 ? 0 : Math.min(PLANNED_DETAILS_MAX, Math.floor((PLANNED_NOTES_MAX - head.length - title.length) / described.length) - 14);
  const details = each >= 30 ? described.map((e) => `\n- ${planNumber(e) || `key ${e.id}`}: ${clip(e.details, each)}`).join('') : '';
  return {
    id: taskId, listType: 'want-to-do', kind: 'build', title: plannedTitle(project), short: 'Planned', group: project.name, course: null,
    when: { due: null, day: '', left: null, zone: 'undated', implied: false, where: null, note: null },
    stakes: null, next: null, steps: [],
    facts: [
      { k: 'Project', v: `${project.name} (id "${project.id}"; GET /api/experiments${query || `?project=${project.id}`})`, src: 'rule' },
      ...(projectRoot(project) ? [{ k: 'Checkout', v: `${projectRoot(project)} on the training machine (ssh win11)`, src: 'rule' as const }] : []),
      { k: 'Planned', v: inBox.length === 0 ? 'nothing is planned' : `${inBox.length} in the box, the oldest first, each by its planned number and key, none with a number yet`, src: 'rule' },
      // How he names them: "P13" is the planned number, made from the key; a chat sends the key.
      { k: 'Planned numbers', v: `He names a planned experiment by its planned number, P1, P2, …: P13 is key ${13 + PLAN_KEYS_FROM - 1} (the key less ${PLAN_KEYS_FROM - 1}). It is only for the planned ones, not a timeline number, and goes when one starts. In API calls send the key (the routes take "P13" too).`, src: 'rule' },
      ...inBox.map((e, index) => ({ k: index === 0 ? 'In the box' : '', v: line(e), src: 'rule' as const })),
      ...ready.map((e, index) => ({ k: index === 0 ? 'Ready to queue (on the sky)' : '', v: line(e), src: 'rule' as const })),
    ],
    links: [], flags: [], related: [], runway: false, sections: [],
    history: [], notesMarkdown: details ? `${head}${title}${details}` : head, images: [], generatedAt: now.toISOString(), hook: null, agent: null,
  };
}

// ---- The whole project's own chats ("Ask OpenClaw about this project", ProjectChat.tsx).
/** How many characters the list of experiments that have run may take in the project's brief: the newest, the running and the new results are listed, the oldest past it counted. */
const PROJECT_STARTED_MAX = 4500;
/** The same for the planned ones (the Planned box's own chats list them all). */
const PROJECT_PLANNED_MAX = 2600;
/** His notes on the project, as many as fit in what a chat's first turn carries of notes (task-chat.ts cuts at 1,500). */
const PROJECT_NOTES_MAX = PLANNED_NOTES_MAX;
/** The GPU's line is told as last read when that is this recent; older, the newest kept reading is told instead. */
const QUEUE_FRESH_MS = 10 * 60_000;

const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const hoursWords = (seconds: number) => (seconds < 5400 ? `about ${Math.max(1, Math.round(seconds / 60))} min` : `about ${Math.round(seconds / 3600)} h`);

/**
 * The brief of a project's own chats: the whole project, as a chat about it needs it first. The project and its
 * checkout, its directions with their counts, every experiment that has run by its number with its question and its
 * one-line answer (running ones and new results he has not reviewed first, then the newest; the oldest past
 * PROJECT_STARTED_MAX are counted, with how to read them), the planned ones by their planned numbers and keys, the
 * GPU's line, which calls read more, and his own notes on the project. It reads only the Journal's own files: nothing
 * of the project's checkout (Qwen's ChatGPT export is never read) beyond what the record already says.
 */
function projectBrief(taskId: string, project: Project, store: ExperimentStore, now: Date): TaskBrief {
  let plans: PlanReadiness | undefined;
  try { plans = planReadiness(project.id); } catch { plans = undefined; }
  const q = `project=${project.id}`;
  const directionOf = (id: string) => store.directions.find((d) => d.id === id)?.name ?? id;
  const active = activeDirections(store);
  const started = store.experiments.filter((e) => !unstarted(e));
  const numberOf = (e: Experiment) => Number.parseInt(shownNumber(e), 10);

  const directions = [...store.directions].sort((a, b) => a.order - b.order).map((d) => {
    const mine = store.experiments.filter((e) => e.direction === d.id);
    const ran = mine.filter((e) => !unstarted(e)).length, running = mine.filter((e) => e.status === 'running').length, planned = mine.filter(unstarted).length;
    return `${d.name} (id "${d.id}"): ${ran === 0 ? 'none run yet' : `${ran} run`}${running > 0 ? `, ${running} running` : ''}${planned > 0 ? `, ${planned} planned` : ''}${active.has(d.id) ? ', on the sky' : ''}`;
  });

  // Running ones and new results first, then the newest: what a chat about the project is most likely asked about.
  const rank = (e: Experiment) => (e.status === 'running' ? 0 : needsReview(e) ? 1 : 2);
  const ordered = [...started].sort((a, b) => rank(a) - rank(b) || numberOf(b) - numberOf(a) || b.order - a.order);
  const state = (e: Experiment) => `${e.status === 'running' ? 'running' : STATUS_WORDS[e.status]}${needsReview(e) ? ', a new result he has not reviewed' : ''}${e.flagged ? ', flagged for follow-up' : ''}`;
  const startedLine = (e: Experiment) => `${shownNumber(e)} · ${e.day} · ${directionOf(e.direction)} · ${state(e)}: ${clip(e.question, 110)}${e.answer.trim() ? ` → ${clip(e.answer, 150)}` : ''}`;
  const listed: string[] = [];
  let used = 0, cut = ordered.length;
  for (const [index, e] of ordered.entries()) {
    const line = startedLine(e);
    if (used + line.length > PROJECT_STARTED_MAX) { cut = index; break; }
    listed.push(line);
    used += line.length;
  }
  const left = ordered.slice(cut);
  const numbers = started.map(numberOf).filter(Number.isFinite);
  const span = (list: number[]) => { const low = Math.min(...list), high = Math.max(...list); const pad = (n: number) => String(n).padStart(2, '0'); return low === high ? pad(low) : `${pad(low)} to ${pad(high)}`; };
  const leftNumbers = left.map(numberOf).filter(Number.isFinite);

  const box = plannedBox(store, plans);
  const byKey = new Map(store.experiments.map((e) => [e.id, e]));
  const inBox = box.map((p) => byKey.get(p.id)).filter((e): e is Experiment => e !== undefined);
  const ready = store.experiments.filter((e) => unstarted(e) && !box.some((p) => p.id === e.id)).sort((a, b) => a.order - b.order);
  const plannedLine = (e: Experiment, isReady: boolean) => `${planNumber(e) || `key ${e.id}`}: ${clip(e.question, 90)} (${directionOf(e.direction)}; key ${e.id}${isReady ? '; ready to queue' : ''})`;
  const plannedLines: string[] = [];
  let plannedUsed = 0;
  for (const [e, isReady] of [...inBox.map((e) => [e, false] as const), ...ready.map((e) => [e, true] as const)]) {
    const line = plannedLine(e, isReady);
    if (plannedUsed + line.length > PROJECT_PLANNED_MAX) break;
    plannedLines.push(line);
    plannedUsed += line.length;
  }
  const unstartedCount = inBox.length + ready.length;

  const facts: TaskBrief['facts'] = [
    { k: 'Project', v: `${project.name} (id "${project.id}"; the whole record: GET /api/experiments?${q})`, src: 'rule' },
    ...(projectRoot(project) ? [{ k: 'Checkout', v: `${projectRoot(project)} on the training machine (ssh win11)`, src: 'rule' as const }] : []),
    ...directions.map((v, index) => ({ k: index === 0 ? 'Directions' : '', v, src: 'rule' as const })),
    {
      k: 'Experiments',
      v: started.length === 0 ? 'none has run yet' : `${started.length === 1 ? '1 has run (number' : `${started.length} have run (numbers`} ${span(numbers)}), ${started.filter((e) => e.status === 'running').length} running, ${started.filter(needsReview).length} new results he has not reviewed, ${started.filter((e) => e.flagged).length} flagged for follow-up. Listed by number: the running ones and new results first, then the newest`,
      src: 'rule',
    },
    ...listed.map((v, index) => ({ k: index === 0 ? 'Run' : '', v, src: 'rule' as const })),
    ...(left.length > 0 ? [{ k: 'Not listed', v: `${left.length} older ${left.length === 1 ? 'one' : 'ones'}${leftNumbers.length > 0 ? ` (${span(leftNumbers)})` : ''}: read one with GET /api/experiments/writeup?id=<number>&${q}, or all of them in GET /api/experiments?${q} ("data.experiments")`, src: 'rule' as const }] : []),
    { k: 'Planned', v: unstartedCount === 0 ? 'nothing is planned' : `${inBox.length} in the Planned box, the oldest first${ready.length > 0 ? `, then ${ready.length} ready to queue` : ''}; none has a number yet (one is given when it starts). He names one by its planned number: P13 is key ${13 + PLAN_KEYS_FROM - 1}, only while it is planned; in API calls send the key (the routes take "P13" too)`, src: 'rule' },
    ...plannedLines.map((v, index) => ({ k: index === 0 ? 'Planned ones' : '', v, src: 'rule' as const })),
    ...(plannedLines.length < unstartedCount ? [{ k: '', v: `${unstartedCount - plannedLines.length} more planned: GET /api/experiments?${q} ("data.planned")`, src: 'rule' as const }] : []),
    ...gpuFacts(project, now),
    {
      k: 'Read more',
      v: `one experiment's write-up GET /api/experiments/writeup?id=<number or key>&${q}, its charts /api/experiments/charts?id=…&${q}, its launch plan /api/experiments/launch?id=…&${q}; his notes in full GET /api/experiments/notes?${q}; the GPU's line GET /api/experiments/queue, its history GET /api/experiments/gpu?hours=24. Change one when he asks: POST /api/experiments {"op": "update", "project": "${project.id}", "id": "<key or number>", "patch": {...}}; plan one: {"op": "create", "project": "${project.id}", "experiment": {"status": "planned", "question": "...", "direction": "<direction id>"}}`,
      src: 'rule',
    },
  ];
  return {
    id: taskId, listType: 'want-to-do', kind: 'build', title: projectChatTitle(project), short: 'Project', group: project.name, course: null,
    when: { due: null, day: '', left: null, zone: 'undated', implied: false, where: null, note: null },
    stakes: null, next: null, steps: [],
    facts,
    links: [], flags: [], related: [], runway: false, sections: [],
    history: [], notesMarkdown: projectNotes(project), images: [], generatedAt: now.toISOString(), hook: null, agent: null,
  };
}

/** His own notes on the project (the page's Notes), newest first, as many as fit; the call that reads them all comes first, so it is never the part cut. */
function projectNotes(project: Project): string {
  let notes: ReturnType<typeof readNotes> = [];
  try { notes = readNotes(project.id); } catch { notes = []; }
  if (notes.length === 0) return 'He has written no notes on this project yet (the Notes at the foot of its page).';
  let told = `His own notes on the project (the Notes at the foot of its page), newest first. All of them in full: GET /api/experiments/notes?project=${project.id}`;
  for (const note of notes) {
    const head = `\n\n${note.at.slice(0, 10)}:\n`;
    const room = PROJECT_NOTES_MAX - told.length - head.length;
    if (room < 40) break;
    const text = note.text.trim();
    told += head + (text.length <= room ? text : `${text.slice(0, room - 1).trimEnd()}…`);
  }
  return told;
}

/** The GPU's line, for a project: what is on it now and what of the project's waits, as last read; else the newest reading kept. */
function gpuFacts(project: Project, now: Date): TaskBrief['facts'] {
  const names = (() => { try { return new Map(readProjects().map((p) => [p.id, p.name])); } catch { return new Map<string, string>(); } })();
  const whose = (of: string | null, key: string | null, name: string) => (of === null || key === null ? `"${name}" (jobs in no project's record)`
    : of === project.id ? keyWords(of, key) : `${names.get(of) ?? of}'s ${keyWords(of, key)}`);
  const line = keptQueue();
  if (line && line.ok && now.getTime() - line.readAt < QUEUE_FRESH_MS) {
    const on = line.nodes.find((n) => n.running);
    const stage = (n: NonNullable<typeof on>) => n.stages[n.stage]?.name;
    const onWords = on ? `${whose(on.project, on.experiment, on.name)}${stage(on) ? `, ${stage(on)} stage` : ''}, ${on.jobs.done} of ${on.jobs.total} jobs done${on.leftSeconds !== null ? `, ${hoursWords(on.leftSeconds)} left` : ''}` : 'nothing';
    const waiting = line.nodes.filter((n) => !n.running && n.project === project.id && n.experiment !== null);
    return [
      { k: 'GPU', v: `Read ${utc(line.readAt)}. On it: ${onWords}. ${line.jobsLeft} jobs left in the whole line${line.freeAt !== null ? `, free about ${utc(line.freeAt)}` : ''}.`, src: 'rule' },
      ...(waiting.length > 0 ? [{ k: '', v: `Waiting, of this project: ${waiting.map((n) => `${keyWords(project.id, n.experiment!)}${n.startsAt !== null ? ` (starts about ${utc(n.startsAt)})` : ''}`).join('; ')}.`, src: 'rule' as const }] : []),
    ];
  }
  const reading = lastReading(now.getTime());
  if (!reading) return [{ k: 'GPU', v: 'No reading of the GPU from the last ten minutes: the training machine may be off or unreachable. GET /api/experiments/queue asks it now.', src: 'rule' }];
  const on = onGpuOf(reading.on);
  const onWords = on === null ? 'nothing (idle)' : 'name' in on ? `"${on.name}" (jobs in no project's record)` : whose(on.project, on.id, on.id);
  return [{ k: 'GPU', v: `Newest reading ${utc(reading.at)}: ${Math.round(reading.busy)} % busy. On it: ${onWords}. The line itself: GET /api/experiments/queue.`, src: 'rule' }];
}
