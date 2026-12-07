// An experiment as the task workspace reads it. Sunrise opens an experiment to the same workspace a task gets
// (the brief, the work surfaces, the chats with OpenClaw), so the workspace's services are told an experiment is
// there under its workspace id and given its brief from its project's record: "exp-<number>" in the first project
// (SO-ARM-101: every workspace kept before projects keeps opening), "exp-<project>-<number>" in another
// ("exp-qwen-00"; types.ts's workspaceId). Experiments are not tasks: they are on no list, are never due and are
// never done or let go.
import type { BriefTaskRef, TaskBrief } from '../task-brief.ts';
import { readStore } from './store.ts';
import { projectRoot, readProjects, requireProject } from './projects.ts';
import { readWriteup, writeupSummary } from './writeups.ts';
import { chartsSummary } from './charts.ts';
import { FIRST_PROJECT, STATUS_WORDS, experimentOfWorkspace, workspaceId, type Experiment, type Project } from './types.ts';
import { HEAT_LIMIT, gpuHistoryDir, lastReading, onGpuOf, weekSummary } from './gpu-history.ts';

const PREFIX = 'exp-';
/** The id an experiment goes by in the workspace's stores (its work, its tabs, its chats). */
export const experimentTaskId = (id: string, project: string = FIRST_PROJECT) => workspaceId(project, id);
/** The number of the experiment a workspace id names, or null when the id is a task's or the GPU's. */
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

/** What the workspace's stores need to know an experiment is there: an id and its words. */
export function experimentRef(taskId: string): BriefTaskRef | null {
  if (taskId === GPU_TASK_ID) return { task: { id: taskId, text: GPU_TITLE }, listType: 'want-to-do' };
  const found = find(taskId);
  return found ? { task: { id: taskId, text: found.experiment.question }, listType: 'want-to-do' } : null;
}

/** The brief of an experiment: what it asked and found, its numbers, what it built on and led to, and his notes. */
export function experimentBrief(taskId: string, now = new Date()): TaskBrief | null {
  if (taskId === GPU_TASK_ID) return gpuBrief(now);
  const found = find(taskId);
  if (!found) return null;
  const { experiment: e, all, direction, project } = found;
  const writeup = readWriteup(e.id, project.id);
  // What a chat is told of the experiment: his notes, kept short so the write-up after them is never the part cut,
  // and where its runs are on W&B with the charts its Write-up tab draws.
  const told = [e.notes.trim().slice(0, 500), chartsSummary(e.id, project.id), writeup ? writeupSummary(e.id, writeup, project.id) : ''].filter(Boolean).join('\n\n');
  const related = (other: Experiment, rel: string) => ({ taskId: experimentTaskId(other.id, project.id), short: clip(`${other.id} · ${other.question}`, 60), rel, day: other.day, state: 'done' as const, src: 'rule' as const });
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
      { k: 'Experiment', v: `${e.id}, ${e.day}`, src: 'rule' },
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
  const onWords = on === null ? 'nothing (idle)' : 'name' in on ? `jobs in no project's record (${on.name})` : on.project === FIRST_PROJECT ? `experiment ${on.id}` : `${names.get(on.project) ?? on.project}'s experiment ${on.id} (workspace ${workspaceId(on.project, on.id)})`;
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
