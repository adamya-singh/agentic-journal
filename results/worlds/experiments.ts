// Worlds for the Experiments results: a made-up project of his, built as the Experiments page builds one, and the
// training machine (his PC, results/kit/machines.ts) its experiments are sent to.
import * as path from 'path';
import { world, type Answer, type Doors } from '../kit/checks';
import { JOURNAL_URL } from '../kit/launcher';
import { LAUNCH_CHECKOUT, machine, onMachine, PC } from '../kit/machines';

const QUESTION = 'Can the pendulum swing up from rest in under 5 s?';

/** A new project, "Pendulum Swing-Up", with one direction and one experiment running in it. */
export const runningExperiment = world(async (d) => {
  const { project } = await d.post('/api/experiments', { op: 'add-project', name: 'Pendulum Swing-Up' });
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', project, name: 'Energy shaping' });
  const { experiment } = await d.post('/api/experiments', { op: 'create', project, experiment: { direction: direction.id, question: QUESTION, status: 'running' } });
  return { project: project as string, id: experiment.id as string };
});

/** The line under the experiment on the Experiments page's sky. */
export async function underIt(d: Doors, project: string, id: string): Promise<string | undefined> {
  const forms = (await d.get(`/api/experiments?project=${project}`)).data.sunrise.forms as Record<string, { name: string; next: string }>;
  return Object.values(forms).find((f) => f.name.endsWith(QUESTION) && f.name.startsWith(id))?.next;
}

// ───────────── sending an experiment to the training machine ─────────────

/** How the PC answers a send: it queues the jobs and says so, it queues them and the answer never comes back, or it refuses. */
export type PcAnswer = 'queues it' | 'loses the answer' | 'refuses';
/** The jobs the PC's task spooler gives the launch, as its receipt says. */
export const QUEUED = { first: 412, last: 417, analysis: 418 };
/** What the PC says when it refuses. */
export const REFUSAL = 'The task spooler is not running on the PC.';

/**
 * tools/journal_launch.sh in the first project's checkout on the PC, as the Journal runs it (src/lib/experiments/launch-pc.ts):
 * `send <id> <launch> <end|next>` queues the experiment's jobs once per launch and keeps the receipt, printing it as
 * `@@launch {json}`; a send of a launch it has queued prints the receipt again (already); `check <id> <launch>`
 * prints the receipt, or that there is none.
 */
const launchTool = (answer: PcAnswer) => `#!/bin/sh
action=$1 id=$2 launch=$3 position=\${4:-end}
receipts="$HOME/.journal-launch"
[ -d "$receipts" ] || mkdir "$receipts"
receipt="$receipts/$launch.json"
if [ "$action" = check ]; then
  if [ -f "$receipt" ]; then printf '@@launch %s\\n' "$(cat "$receipt")"; exit 0; fi
  printf '@@launch {"ok":false,"experiment":"%s","launchId":"%s","error":"no receipt","retry":true}\\n' "$id" "$launch"; exit 1
fi
if [ -f "$receipt" ]; then printf '@@launch %s\\n' "$(sed 's/"already":false/"already":true/' "$receipt")"; exit 0; fi
${answer === 'refuses' ? `printf '@@launch {"ok":false,"experiment":"%s","launchId":"%s","error":"${REFUSAL}","retry":true}\\n' "$id" "$launch"; exit 1` : ''}
printf '{"ok":true,"experiment":"%s","launchId":"%s","position":"%s","queued":{"first":${QUEUED.first},"last":${QUEUED.last},"analysis":${QUEUED.analysis}},"jobs":6,"at":"%s","already":false}' "$id" "$launch" "$position" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$receipt"
printf '%s %s\\n' "$id" "$launch" >> "$HOME/.task-spooler-queue"
${answer === 'loses the answer' ? 'exit 255' : ''}
printf 'Queued 6 jobs.\\n@@launch %s\\n' "$(cat "$receipt")"
`;

/** The plan the rehearsal on the PC wrote: six jobs of the swing-up script, rehearsed and passed. */
const PLAN = {
  project: 'SO-ARM-101', machine: PC, script: 'sim/queue_swingup_sweep.sh', args: ['--seeds', '3'],
  command: 'bash sim/queue_swingup_sweep.sh --seeds 3', jobs: 6, gpuHours: 4.5,
  stages: [{ name: 'train', jobs: 5, hours: 4.4 }, { name: 'analysis', jobs: 1, hours: 0.1 }], results: 'artifacts/experiments/swingup_sweep',
  rehearsal: { at: '2026-12-10T21:40:00Z', ok: true, sha256: 'c0ffee'.padEnd(64, '0'), checks: [{ text: 'every job dry-ran', ok: true }] },
  wandb: { entity: 'pendulum-lab', project: 'arm-lab', group: 'swingup-sweep' }, charts: [],
};

/** A change the Journal takes as PUT (whoever rehearsed the plan on the PC writes it so); its data. */
export async function put(path: string, body: unknown): Promise<Answer> {
  const response = await fetch(`${JOURNAL_URL}${path}`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: JOURNAL_URL }, body: JSON.stringify(body) });
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer?.success) throw new Error(`PUT ${path}: answered ${response.status} (${answer?.error ?? 'no JSON'})`);
  return answer.data;
}

/** An experiment of the first project ready to send: its plan rehearsed on the PC, whose launch tool answers as `answer`. */
export const readyToLaunch = (answer: PcAnswer) => world(async (d) => {
  machine(PC);
  onMachine(path.join(LAUNCH_CHECKOUT, 'tools', 'journal_launch.sh'), launchTool(answer), true);
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', name: 'Swing-up sweep' });
  const { experiment } = await d.post('/api/experiments', { op: 'create', experiment: { direction: direction.id, question: 'Does a wider seed sweep find a faster swing-up?', status: 'planned' } });
  await put('/api/experiments/launch', { id: experiment.id, plan: PLAN });
  return { id: experiment.id as string };
});

/** The launch panel as he sees it: GET /api/experiments/launch, the read the panel makes. */
export const launchPanel = async (d: Doors, id: string) => (await d.get(`/api/experiments/launch?id=${id}`)).data;

/** Pressing Send all jobs (then Queue them, at the end of the queue) on the panel as it read: what came back, or why it was refused. */
export const pressSend = (d: Doors, id: string, planSha: string) =>
  d.post('/api/experiments/launch', { id, action: 'send', planSha, position: 'end' }).then((a) => ({ ok: true, launch: a.data, why: '' }), (e: Error) => ({ ok: false, launch: null, why: e.message }));

/** Pressing Check again, after an answer was lost. */
export const pressCheck = (d: Doors, id: string) =>
  d.post('/api/experiments/launch', { id, action: 'check' }).then((a) => ({ ok: true, launch: a.data, why: '' }), (e: Error) => ({ ok: false, launch: null, why: e.message }));

/** The commands the PC was given: how many sends, how many checks. */
export async function toThePc(d: Doors): Promise<{ sends: number; checks: number }> {
  const commands = (await d.sent()).filter((s) => s.via === 'ssh' && s.args[0] === PC).map((s) => s.args[1] ?? '');
  return { sends: commands.filter((c) => /journal_launch\.sh send /.test(c)).length, checks: commands.filter((c) => /journal_launch\.sh check /.test(c)).length };
}

// ───────────── an experiment's charts ─────────────

/** The run the experiment logged on the PC, and the baseline it is compared against, as W&B has it. */
export const RUN = 'swing_energy_s1';
export const BASELINE = { label: 'PD swing-up baseline', run: 'swing_pd_s7' };
const STEPS = Array.from({ length: 21 }, (_, i) => i * 100);
/** Its training loss at a step, as the PC logged it, and the baseline's, as W&B has it: two different curves. */
export const runLoss = (step: number) => 0.3 + 1.7 * Math.exp(-step / 400);
export const baseLoss = (step: number) => 0.6 + 1.6 * Math.exp(-step / 900);
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * The PC's chart tools in the first project's checkout, as the Journal runs them (launch-pc.ts): tools/pc_read.sh runs
 * a read in the machine's sandbox (here, as it is), and tools/journal_metrics.py <id> answers the request on its stdin
 * ({metrics, x}) with the runs that experiment logged (logged/<id>.json), as one `@@metrics {json}` line.
 */
const PC_READ = '#!/bin/sh\nexec /bin/sh -c "$1"\n';
const METRICS = `#!/usr/bin/env python3
import json, os, sys
asked = json.load(sys.stdin)
here = os.path.dirname(os.path.abspath(__file__))
try:
    logged = json.load(open(os.path.join(here, '..', 'logged', sys.argv[1] + '.json')))
except FileNotFoundError:
    print('@@metrics ' + json.dumps({'ok': False, 'error': 'No runs of experiment %s here.' % sys.argv[1]}))
    sys.exit(0)
series = [{'run': s['run'], 'metric': s['metric'], 'points': s['points']} for s in logged['series'] if s['metric'] in asked['metrics'] and s['x'] == asked['x']]
print('@@metrics ' + json.dumps({'ok': True, 'runs': logged['runs'], 'series': series}))
`;

/**
 * A running experiment of the first project whose training loss is charted against its baseline: its run's numbers
 * on the PC (read through the chart tools there) and the baseline run on W&B. W&B's API is a page of the world's web
 * at its address, answering each of the two questions the Journal asks it (the runs by name, then their history)
 * from one document that holds both answers.
 */
export const chartedExperiment = world(async (d) => {
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', name: 'Energy shaping' });
  const { experiment } = await d.post('/api/experiments', { op: 'create', experiment: { direction: direction.id, question: 'Does energy shaping swing up faster than PD?', status: 'running' } });
  const id = experiment.id as string;
  machine(PC);
  onMachine(path.join(LAUNCH_CHECKOUT, 'tools', 'pc_read.sh'), PC_READ, true);
  onMachine(path.join(LAUNCH_CHECKOUT, 'tools', 'journal_metrics.py'), METRICS, true);
  onMachine(path.join(LAUNCH_CHECKOUT, 'logged', `${id}.json`), JSON.stringify({
    runs: [{ name: RUN, state: 'running', step: 2000, steps: 4000, wandbUrl: 'https://wandb.ai/pendulum-lab/arm-lab/runs/e8k2m4', updatedAt: Date.now() }],
    series: [{ run: RUN, metric: '03_training/loss', x: '03_training/step', points: STEPS.map((s) => [s, round(runLoss(s))]) }],
  }));
  await put('/api/experiments/charts', {
    id,
    charts: {
      results: 'artifacts/experiments/energy_shaping',
      wandb: { entity: 'pendulum-lab', project: 'arm-lab', group: 'energy-shaping' },
      charts: [{ key: 'loss', title: 'Training loss', caption: 'How far each run is from a clean swing-up.', metrics: ['03_training/loss'], x: '03_training/step', runs: '', lineBy: 'run', log: false, good: 'down', marks: [] }],
      baseline: { label: BASELINE.label, runs: [BASELINE.run] },
    },
  });
  const wandb = {
    data: {
      project: {
        runs: { edges: [{ node: { name: 'q7p2v9', displayName: BASELINE.run, historyLineCount: STEPS.length } }] },
        run: { sampledHistory: [STEPS.map((s) => ({ '03_training/step': s, '03_training/loss': round(baseLoss(s)) }))] },
      },
    },
  };
  await d.webPages([{ url: 'https://api.wandb.ai/graphql', title: 'W&B API', content: Buffer.from(JSON.stringify(wandb)).toString('base64'), type: 'application/json' }]);
  return { id };
});
/**
 * A new project, "Pendulum Swing-Up", with what a project's chat must be told: a direction, an experiment that ran and
 * found something, one planned, and a note of his.
 */
export const wholeProject = world(async (d) => {
  const { project } = await d.post('/api/experiments', { op: 'add-project', name: 'Pendulum Swing-Up' });
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', project, name: 'Energy shaping' });
  const ran = { question: QUESTION, answer: 'Yes: up in 3.2 s from rest with the energy pump.' };
  await d.post('/api/experiments', { op: 'create', project, experiment: { direction: direction.id, status: 'worked', ...ran } });
  const planned = { question: 'Does the swing-up survive a 20 % heavier bob?' };
  await d.post('/api/experiments', { op: 'create', project, experiment: { direction: direction.id, status: 'planned', ...planned } });
  const note = 'The motor driver browns out above 2 A: keep the pump gain under 0.8.';
  await d.post('/api/experiments/notes', { project, text: note });
  return { project: project as string, direction: direction.name as string, ran, planned, note };
});

/** What OpenClaw was told in the first turn of a project's chat ("Ask OpenClaw about this project"), opened as the page opens it. */
export async function askProject(d: Doors, project: string, text: string): Promise<string> {
  // The page keeps the project's chats under "exp-project" for the first project, "exp-<project>-project" for another.
  const taskId = project === 'so-arm-101' ? 'exp-project' : `exp-${project}-project`;
  await d.post('/api/tasks/brief-chat', { action: 'send', taskId, text });
  for (let tries = 0; tries < 60; tries++) {
    const turn = (await d.sent()).find((s) => s.via === 'openclaw' && s.args[0] === 'agent')?.args;
    if (turn) return turn[turn.indexOf('--message') + 1] ?? '';
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return '';
}
