// Reads the GPU's queue from the training machine, over ssh: one read-only command (the GPU's state, the task
// spooler's list, and when the running jobs started), kept for a few seconds so several open tabs cost one read.
// Nothing is changed there. queue.ts turns what comes back into the line the Experiments page shows.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { inLoginShell, sshArgs, sshBinary, sshEnv } from '@/lib/code-agents/ssh';
import { buildQueue, noReading, parseReading, type GpuQueueView, type QueueJob, type QueueProject } from './queue';
import { appendReading } from './gpu-history';
import { readStore } from './store';
import { projectRoot, readProjects } from './projects';
import { readWriteup } from './writeups';
import { readLaunch } from './launches';
import { shownNumber } from './types';

const KEEP_MS = 15_000;
const TIMEOUT_MS = 25_000;

/** The ssh alias of the machine with the GPU. GPU_QUEUE_HOST names another. */
export const queueHost = () => process.env.GPU_QUEUE_HOST || 'win11';

// The start times asked for: every running job, and the first job of each experiment still in line.
// The processors are read twice, half a second apart, beside the rest: their busy share is the difference, for all
// of them together and for the busiest one (one pegged core of sixteen is 6 % of the machine and can still be what
// the GPU waits on).
/** The one command the machine runs, exported for the test that holds it to reading only. */
export const READ_SCRIPT = `
C=$(mktemp)
( one=$(grep '^cpu' /proc/stat); sleep 0.5; two=$(grep '^cpu' /proc/stat)
  printf '%s\\n@\\n%s\\n' "$one" "$two" | awk '
    $1=="@"{second=1; next}
    {t=0; for(k=2;k<=9;k++) t+=$k; idle=$5+$6
     if(!second){T[$1]=t; I[$1]=idle; next}
     dt=t-T[$1]; if(dt<=0) next; busy=(dt-(idle-I[$1]))*100/dt
     if($1=="cpu") all=busy; else {cores++; if(busy>top) top=busy}}
    END{if(cores>0) printf "@@cpu %d %d %d\\n", all, cores, top}' ) > "$C" 2>/dev/null &
echo @@gpu
nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,fan.speed,power.limit --format=csv,noheader,nounits 2>/dev/null | head -1
echo "@@now $(date +%s)"
L=$(tsp -l) || exit 3
echo @@list
printf '%s\\n' "$L"
ids=$(printf '%s\\n' "$L" | awk '$2=="running"{print $1}')
firsts=$(printf '%s\\n' "$L" | awk '$2=="queued"' | grep -F '[analysis]' | grep -oE '(--jobs|analysis) +[0-9]+-' | grep -oE '[0-9]+')
for id in $ids $firsts; do
  s=$(tsp -i "$id" 2>/dev/null | sed -n 's/^Start time: //p')
  if [ -n "$s" ]; then echo "@@start $id $(date -d "$s" +%s)"; fi
done
wait
cat "$C"; rm -f "$C"
awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{if(t>0) printf "@@ram %d %d\\n", (t-a)/1024, t/1024}' /proc/meminfo
echo @@end
`;

function readRaw(host: string): Promise<string> {
  // GPU_QUEUE_FIXTURE: a file holding what the machine would send, for a test instance.
  const fixture = process.env.GPU_QUEUE_FIXTURE;
  if (fixture) return fs.promises.readFile(fixture, 'utf8');
  return new Promise((resolve, reject) => {
    execFile(sshBinary(), sshArgs(host, inLoginShell(READ_SCRIPT)), { env: sshEnv(), timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (stdout.includes('@@end')) resolve(stdout);
      else if (stdout.includes('@@now')) reject(new Error(`The task spooler on ${host} did not answer.`));
      else reject(new Error(`${host} did not answer${error && 'killed' in error && error.killed ? ' in time' : ''}.`));
    });
  });
}

/** What one project's record says about each experiment that can be in line: its fields, its write-up and the script its launch runs. */
function experimentTexts(project: string): Record<string, string> {
  const texts: Record<string, string> = {};
  let experiments;
  try { experiments = readStore(project).experiments; } catch { return texts; }   // an unreadable record names nothing
  for (const e of experiments) {
    if (e.status !== 'running' && e.status !== 'ready' && e.status !== 'planned') continue;
    let writeup = '', launch = '';
    try { writeup = JSON.stringify(readWriteup(e.id, project) ?? ''); } catch { /* an unreadable write-up names nothing */ }
    try { const plan = readLaunch(e.id, Date.now(), project)?.plan; if (plan) launch = `${plan.script} ${plan.args.join(' ')} ${plan.command} ${plan.results}`; } catch { /* nor does an unreadable launch */ }
    texts[e.id] = `${e.details} ${e.notes} ${writeup} ${launch}`;
  }
  return texts;
}
/** A project's started experiments whose number is not their key: number to key. */
function experimentNumbers(project: string): Record<string, string> {
  try {
    return Object.fromEntries(readStore(project).experiments.filter((e) => shownNumber(e) !== '' && shownNumber(e) !== e.id).map((e) => [shownNumber(e), e.id]));
  } catch { return {}; }
}
/** Every project, the first first, as the line is told of it: where its checkout is and what its record says. */
const queueProjects = (): QueueProject[] => readProjects().map((p) => ({ id: p.id, root: projectRoot(p), texts: experimentTexts(p.id), numbers: experimentNumbers(p.id) }));

let kept: GpuQueueView | null = null;
let keptJobs: QueueJob[] = [];
let reading: Promise<GpuQueueView> | null = null;

/** The line at the GPU now, at most a few seconds old. It never throws: a machine that does not answer is a view that says so. */
export function readGpuQueue(keepMs = KEEP_MS): Promise<GpuQueueView> {
  if (kept && Date.now() - kept.readAt < keepMs) return Promise.resolve(kept);
  if (reading) return reading;
  const host = queueHost();
  const made = process.env.GPU_QUEUE_DISABLED === '1'
    ? Promise.resolve(noReading(host, 'Reading the GPU queue is turned off here.', Date.now()))
    : readRaw(host)
      .then((raw) => { keptJobs = parseReading(raw).jobs; return buildQueue(raw, queueProjects(), host, Date.now()); })
      .catch((e: unknown) => noReading(host, e instanceof Error ? e.message : `${host} did not answer.`, Date.now()));
  reading = made.then((view) => { kept = view; reading = null; return view; });
  return reading;
}

/**
 * The last line read, without asking the machine (null when none was read yet): for what must be answered at once, a
 * chat's brief. The sampler keeps it at most half a minute old while the server runs; `readAt` says how old it is.
 */
export const keptQueue = (): GpuQueueView | null => kept;

/** For the tests: forget the last reading. */
export function forgetQueue(): void { kept = null; reading = null; keptJobs = []; }

/** Every job of the last list read, finished ones too (the view keeps only what is in line): for a launch's own jobs. */
export const lastQueueJobs = (): QueueJob[] => keptJobs;

const SAMPLE_MS = 30_000;
const SAMPLER = Symbol.for('agentic-journal.gpu-sampler');

/**
 * Keeps a reading of the GPU every half minute (gpu-history.ts), for as long as the server runs. Started once, at
 * server start (instrumentation.ts). A machine that does not answer leaves a gap. GPU_HISTORY_DISABLED=1 or
 * GPU_QUEUE_DISABLED=1 turns it off.
 */
export function startGpuSampler(): void {
  const state = globalThis as { [SAMPLER]?: boolean };
  if (state[SAMPLER] || process.env.GPU_HISTORY_DISABLED === '1' || process.env.GPU_QUEUE_DISABLED === '1') return;
  state[SAMPLER] = true;
  let last = 0;
  const sample = () => {
    void readGpuQueue(SAMPLE_MS / 3).then((view) => {
      if (view.readAt === last) return;
      last = view.readAt;
      appendReading(view);
    }).catch((error) => console.error('GPU history:', error));
  };
  sample();
  setInterval(sample, SAMPLE_MS).unref();
}
