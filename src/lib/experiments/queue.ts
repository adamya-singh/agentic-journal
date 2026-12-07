// The GPU's queue, as the Experiments page shows it: the training machine's task spooler list (`tsp -l`) read as a
// line of experiments, the one on the GPU first. Nothing here reaches the machine (queue-read.ts does); this file
// only reads the text it sent back.
//
// A queue script ends each experiment's jobs with an `[analysis]` job that names their id range (`--jobs 513-541`,
// or `--stage analysis 290-428`). While that job has not run, the range is one place in line. Jobs waiting outside
// any range are grouped by the first word of their label.
//
// There is one GPU for every project, so the line is every project's. A place belongs to a project when its jobs run
// inside that project's checkout (the path is in their commands); then only that project's record is searched for the
// experiment. With no checkout in the commands, each project's record is tried in turn, the first project first.
import { FIRST_PROJECT } from './types.ts';

export interface QueueJob {
  id: number;
  state: 'queued' | 'running' | 'finished' | 'skipped';
  exit: number | null;      // of a finished job
  seconds: number | null;   // how long a finished job ran
  label: string;            // "zs-eval-base_s202-3deg"; '' when it has none
  command: string;
}

export interface QueueStage {
  name: string;             // "eval", as the labels say it
  total: number;
  done: number;             // finished well
  failed: number;           // finished badly, or skipped because the job it needed failed
  running: boolean;
}

export interface QueueNode {
  key: string;
  project: string | null;      // whose jobs these are: the project's id, when the Journal can tell (its record names them, or the commands run in its checkout)
  experiment: string | null;   // the experiment's id in that project's record, when the Journal can tell
  name: string;                // what the queue calls it: "zero shift 20261129"
  analysis: number | null;     // the id of its [analysis] job; null for jobs no analysis job speaks for
  running: boolean;
  stages: QueueStage[];
  stage: number;               // which stage it is on (0-based): the running one, or the first with work left
  jobs: { total: number; done: number; failed: number };
  current: { id: number; label: string; startedAt: number | null; leftSeconds: number | null } | null;   // the job on the GPU; its time left is estimated
  startedAt: number | null;    // when its first job started, in ms
  leftSeconds: number | null;  // estimated from finished jobs of the same kind; null when too little like it has run
  startsAt: number | null;     // estimated, for a waiting one; null when anything ahead of it has no estimate
}

/** One look at the GPU: busy in %, memory in MiB, heat in °C, power in W, fan in %. Fan and the power limit are null when the card does not say. */
export interface GpuReading { name: string; busy: number; memoryUsed: number; memoryTotal: number; heat: number; power: number; fan: number | null; powerLimit: number | null }

/** The machine around the GPU: its processors busy in % (all cores together), how many there are, the busiest one in %, and its memory in MiB. */
export interface MachineReading { cpu: number | null; cores: number | null; core: number | null; ramUsed: number | null; ramTotal: number | null }

export interface GpuQueueView {
  ok: boolean;
  error: string;               // why there is no reading; '' when ok
  host: string;
  readAt: number;              // ms, by the Journal's clock
  gpu: GpuReading | null;
  machine: MachineReading | null;
  nodes: QueueNode[];          // the front of the line first
  jobsLeft: number;
  freeAt: number | null;       // estimated; null when unknown or nothing is in line
}

/** One line of `tsp -l`. */
export function parseJobLine(line: string): QueueJob | null {
  const row = /^(\d+)\s+(queued|running|finished|skipped)\s+(\(no output\)|\S+)\s+(.*)$/.exec(line.trim());
  if (!row) return null;
  const state = row[2] as QueueJob['state'];
  let rest = row[4], exit: number | null = null, seconds: number | null = null;
  if (state === 'finished') {
    const done = /^(-?\d+)\s+([\d.]+)\/[\d.]+\/[\d.]+\s+(.*)$/.exec(rest);
    if (done) { exit = Number(done[1]); seconds = Number(done[2]); rest = done[3]; }
  }
  rest = rest.replace(/^\[\d+\]&&\s*/, '');            // "[513]&& ": it waits on job 513
  const named = /^\[([^\]]+)\]/.exec(rest);
  return { id: Number(row[1]), state, exit, seconds, label: named ? named[1] : '', command: named ? rest.slice(named[0].length) : rest };
}

/**
 * The sections of what the machine sent: `@@gpu`, `@@now <epoch>`, `@@list`, `@@start <job> <epoch>` lines, and of the
 * machine itself `@@cpu <busy %> <cores> <busiest core %>` and `@@ram <used MiB> <total MiB>`.
 */
export function parseReading(raw: string): { gpu: GpuReading | null; machine: MachineReading | null; now: number | null; jobs: QueueJob[]; starts: Map<number, number> } {
  let section = '', gpu: GpuReading | null = null, now: number | null = null;
  const machine: MachineReading = { cpu: null, cores: null, core: null, ramUsed: null, ramTotal: null };
  const number = (word: string | undefined) => (word !== undefined && /^\d+(\.\d+)?$/.test(word) ? Number(word) : null);
  const jobs: QueueJob[] = [], starts = new Map<number, number>();
  for (const line of raw.split('\n')) {
    const mark = /^@@(\w+)\s*(.*)$/.exec(line);
    if (mark) {
      section = mark[1];
      const [a, b, c] = mark[2].trim().split(/\s+/);
      if (section === 'now' && /^\d+$/.test(a ?? '')) now = Number(a) * 1000;
      if (section === 'cpu') { machine.cpu = number(a); machine.cores = number(b); machine.core = number(c); }
      if (section === 'ram') { machine.ramUsed = number(a); machine.ramTotal = number(b); }
      if (section === 'start' && /^\d+$/.test(a ?? '') && /^\d+$/.test(b ?? '')) starts.set(Number(a), Number(b) * 1000);
      continue;
    }
    if (section === 'gpu' && !gpu) {
      const cells = line.split(',').map((cell) => cell.trim());
      const n = cells.slice(1, 6).map(Number), extra = (cell: string | undefined) => (cell !== undefined && cell !== '' && Number.isFinite(Number(cell)) ? Number(cell) : null);
      if (cells.length >= 6 && n.every(Number.isFinite)) gpu = { name: cells[0].replace(/^NVIDIA\s+(GeForce\s+)?/i, ''), busy: n[0], memoryUsed: n[1], memoryTotal: n[2], heat: n[3], power: n[4], fan: extra(cells[6]), powerLimit: extra(cells[7]) };
    } else if (section === 'list') {
      const job = parseJobLine(line);
      if (job) jobs.push(job);
    }
  }
  return { gpu, machine: machine.cpu === null && machine.ramUsed === null ? null : machine, now, jobs, starts };
}

const active = (job: QueueJob) => job.state === 'queued' || job.state === 'running';
/** "zs-eval-base_s202-3deg" is the "eval" stage of "zs"; "analysis" is its own. */
const prefixOf = (label: string) => (label.includes('-') ? label.split('-')[0] : '');
const kindOf = (label: string) => (label.includes('-') ? label.split('-')[1].replace(/[_\d].*$/, '') || label.split('-')[1] : label || 'job');
const estimateKey = (job: QueueJob) => `${prefixOf(job.label)}/${kindOf(job.label)}`;
const flat = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * The names an analysis job gives its experiment, the most exact first: the queue script with its first argument
 * (one script can queue several experiments: `queue_vla_baselines_20261129.sh pi05`), the note, the results folder,
 * the queue script alone.
 */
function namesIn(command: string): string[] {
  const names: string[] = [];
  for (const pattern of [/(queue_[a-z0-9_]+\.sh\s+[a-z][\w.]*)(?=\s|$)/i, /--note\s+\S*?([\w-]+)\.md/, /--dir\s+\S*\/([\w-]+)/, /queue_([a-z0-9_]+)\.sh/i]) {
    const found = pattern.exec(command);
    if (found && found[1] !== 'analysis') names.push(found[1]);
  }
  return names;
}

/**
 * One project as the line is told of it: its checkout on the training machine ('' for none) and what its record says
 * about each experiment that can be in line, by key. `numbers`: a started experiment's number, when it is not its
 * key, to its key, so `--experiment 82` finds the one filed under 9001.
 */
export interface QueueProject { id: string; root: string; texts: Record<string, string>; numbers?: Record<string, string> }

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
/** The project whose checkout the commands run in: its path is in one of them (the longest path, when checkouts nest). */
function projectInCommands(projects: QueueProject[], commands: string[]): QueueProject | null {
  let found: QueueProject | null = null;
  for (const project of projects) {
    const root = project.root.replace(/\/+$/, '');
    if (root === '' || (found && found.root.length >= root.length)) continue;
    const at = new RegExp(`${escaped(root)}(?=[/\\s'";&|)]|$)`);
    if (commands.some((command) => at.test(command))) found = project;
  }
  return found;
}

/**
 * The line, the one on the GPU first. `projects` is every project, the first first, with what its record says about
 * each running or planned experiment (its write-up, mostly), by key: a place in line is that experiment when the text
 * names its queue script, note or results folder. Failing that, the experiment its analysis job was given
 * (`--experiment 60`, a key or a started one's number) is believed if it is in the texts. A plain record of texts is the first project's alone.
 */
export function buildQueue(raw: string, projects: QueueProject[] | Record<string, string>, host: string, readAt: number): GpuQueueView {
  const known: QueueProject[] = Array.isArray(projects) ? projects : [{ id: FIRST_PROJECT, root: '', texts: projects }];
  const { gpu, machine, now, jobs, starts } = parseReading(raw);
  const clock = now ?? readAt;
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const order = new Map(jobs.map((job, index) => [job.id, index]));   // the list is in running order

  // How long a kind of job takes: the mean of the ones that finished well.
  const took = new Map<string, number[]>();
  for (const job of jobs) if (job.state === 'finished' && job.exit === 0 && job.seconds !== null) took.set(estimateKey(job), [...(took.get(estimateKey(job)) ?? []), job.seconds]);
  const byKind = new Map<string, number[]>();
  for (const [key, all] of took) byKind.set(key.split('/')[1], [...(byKind.get(key.split('/')[1]) ?? []), ...all]);
  const average = (all: number[] | undefined) => (all ? all.reduce((a, b) => a + b, 0) / all.length : null);
  // Its own experiment's jobs of that kind first; failing that, the same kind of job in any experiment.
  const mean = (job: QueueJob) => average(took.get(estimateKey(job))) ?? average(byKind.get(kindOf(job.label)));

  const groups: { key: string; names: string[]; given: string | null; analysis: number | null; members: QueueJob[] }[] = [];
  const taken = new Set<number>();
  for (const job of jobs) {
    if (!active(job) || kindOf(job.label) !== 'analysis') continue;
    const range = /(?:--jobs|analysis)\s+(\d+)-(\d+)/.exec(job.command);
    if (!range) continue;
    const members = [job];
    for (let id = Number(range[1]); id <= Number(range[2]); id += 1) { const member = byId.get(id); if (member && !taken.has(id)) members.push(member); }
    members.forEach((member) => taken.add(member.id));
    groups.push({ key: `jobs-${range[1]}-${range[2]}`, names: namesIn(job.command), given: /--experiment\s+(\w+)/.exec(job.command)?.[1] ?? null, analysis: job.id, members });
  }
  // Waiting jobs no analysis job speaks for: one place per label prefix.
  const loose = new Map<string, QueueJob[]>();
  for (const job of jobs) if (active(job) && !taken.has(job.id)) loose.set(prefixOf(job.label) || job.label || 'job', [...(loose.get(prefixOf(job.label) || job.label || 'job') ?? []), job]);
  for (const [prefix, members] of loose) groups.push({ key: `loose-${prefix}`, names: [prefix], given: null, analysis: null, members });

  const flatTexts = new Map(known.map((project) => [project.id, Object.entries(project.texts).map(([id, text]) => [id, flat(text)] as const)]));
  // In one project's record: the most exact name that only one experiment's text holds decides. A name several hold
  // (two experiments queued by one script) decides nothing, unless the number the job was given is one of them.
  // The experiment the number its analysis job was given names: its key, or a started one's number.
  const givenKey = (project: QueueProject, given: string | null): string | null => {
    if (given === null) return null;
    if (given in project.texts) return given;
    const key = project.numbers?.[given];
    return key !== undefined && key in project.texts ? key : null;
  };
  const byName = (project: QueueProject, names: string[], given: string | null): { match: string | null; held: boolean } => {
    const mine = givenKey(project, given);
    let shared: string[] = [];
    for (const name of names.map(flat).filter((each) => each.length >= 6)) {
      const holders = flatTexts.get(project.id)!.filter(([, text]) => text.includes(name)).map(([id]) => id);
      if (holders.length === 1) return { match: holders[0], held: true };
      if (holders.length > 1 && shared.length === 0) shared = holders;
    }
    return { match: mine !== null && shared.includes(mine) ? mine : null, held: shared.length > 0 };
  };
  /** Whose jobs a place is, and which experiment of that project's record. */
  const placeOf = (group: { names: string[]; given: string | null; members: QueueJob[] }): { project: string | null; experiment: string | null } => {
    const home = projectInCommands(known, group.members.map((job) => job.command));
    const tried = (home ? [home] : known).map((project) => ({ project, ...byName(project, group.names, group.given) }));
    // Names first, in every project; only then the number the job was given, where no name was held.
    const hit = tried.find((t) => t.match !== null)
      ?? tried.filter((t) => !t.held && givenKey(t.project, group.given) !== null).map((t) => ({ ...t, match: givenKey(t.project, group.given) }))[0];
    return { project: hit?.project.id ?? home?.id ?? null, experiment: hit?.match ?? null };
  };
  const nodes = groups.map((group): QueueNode => {
    const members = [...group.members].sort((a, b) => a.id - b.id);
    const stages: QueueStage[] = [];
    for (const job of members) {
      const name = kindOf(job.label);
      let stage = stages.find((s) => s.name === name);
      if (!stage) stages.push(stage = { name, total: 0, done: 0, failed: 0, running: false });
      stage.total += 1;
      if (job.state === 'running') stage.running = true;
      else if (job.state === 'finished' && job.exit === 0) stage.done += 1;
      else if (job.state !== 'queued') stage.failed += 1;
    }
    const current = members.find((job) => job.state === 'running') ?? null;
    const on = stages.findIndex((s) => s.running);
    const left = members.filter(active).map((job) => {
      const each = mean(job);
      if (each === null) return null;
      const started = job.state === 'running' ? starts.get(job.id) : undefined;
      return started === undefined ? each : Math.max(0, each - (clock - started) / 1000);
    });
    const ran = members.filter((job) => !active(job) && starts.has(job.id)).map((job) => starts.get(job.id)!);
    const place = placeOf(group);
    return {
      key: group.key,
      project: place.project,
      experiment: place.experiment,
      name: (group.names[group.names.length - 1] ?? 'jobs').replace(/[_-]+/g, ' '),
      analysis: group.analysis,
      running: current !== null,
      stages,
      stage: on >= 0 ? on : Math.max(0, stages.findIndex((s) => s.done + s.failed < s.total)),
      jobs: { total: members.length, done: stages.reduce((n, s) => n + s.done, 0), failed: stages.reduce((n, s) => n + s.failed, 0) },
      current: current ? { id: current.id, label: current.label, startedAt: starts.get(current.id) ?? null, leftSeconds: left[members.filter(active).indexOf(current)] ?? null } : null,
      startedAt: ran.length > 0 ? Math.min(...ran) : current ? starts.get(current.id) ?? null : null,
      // A few one-off jobs nothing like which has run (a report, a gate) are short: they do not stop the estimate.
      leftSeconds: left.filter((each) => each === null).length > 3 ? null : left.reduce<number>((a, b) => a + (b ?? 0), 0),
      startsAt: null,
    };
  });
  // The line's order is the list's: a place is where its first waiting job is, the running one first.
  const firstWaiting = (node: QueueNode) => Math.min(...groups.find((g) => g.key === node.key)!.members.filter(active).map((job) => order.get(job.id)!));
  nodes.sort((a, b) => Number(b.running) - Number(a.running) || firstWaiting(a) - firstWaiting(b));

  // When each waiting one starts, and when the GPU is free, as far along the line as the estimates go. The times are
  // on the Journal's clock: what the machine's clock says only measures how long the running job has run.
  let ahead: number | null = 0;
  for (const node of nodes) {
    if (!node.running && ahead !== null && ahead > 0) node.startsAt = readAt + ahead * 1000;
    ahead = ahead === null || node.leftSeconds === null ? null : ahead + node.leftSeconds;
  }
  for (const node of nodes) {
    if (node.startedAt !== null) node.startedAt += readAt - clock;
    if (node.current?.startedAt != null) node.current.startedAt += readAt - clock;
  }
  return {
    ok: true, error: '', host, readAt, gpu, machine, nodes,
    jobsLeft: jobs.filter(active).length,
    freeAt: nodes.length > 0 && ahead !== null ? readAt + ahead * 1000 : null,
  };
}

/** What the page shows when the machine did not answer. */
export const noReading = (host: string, error: string, readAt: number): GpuQueueView => ({ ok: false, error, host, readAt, gpu: null, machine: null, nodes: [], jobsLeft: 0, freeAt: null });
