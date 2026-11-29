// Reads the GPU's queue from the training machine, over ssh: one read-only command (the GPU's state, the task
// spooler's list, and when the running jobs started), kept for a few seconds so several open tabs cost one read.
// Nothing is changed there. queue.ts turns what comes back into the line the Experiments page shows.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { inLoginShell, sshArgs, sshBinary, sshEnv } from '@/lib/code-agents/ssh';
import { buildQueue, noReading, type GpuQueueView } from './queue';
import { appendReading } from './gpu-history';
import { readStore } from './store';
import { readWriteup } from './writeups';

const KEEP_MS = 15_000;
const TIMEOUT_MS = 25_000;

/** The ssh alias of the machine with the GPU. GPU_QUEUE_HOST names another. */
export const queueHost = () => process.env.GPU_QUEUE_HOST || 'win11';

// The start times asked for: every running job, and the first job of each experiment still in line.
const SCRIPT = `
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
echo @@end
`;

function readRaw(host: string): Promise<string> {
  // GPU_QUEUE_FIXTURE: a file holding what the machine would send, for a test instance.
  const fixture = process.env.GPU_QUEUE_FIXTURE;
  if (fixture) return fs.promises.readFile(fixture, 'utf8');
  return new Promise((resolve, reject) => {
    execFile(sshBinary(), sshArgs(host, inLoginShell(SCRIPT)), { env: sshEnv(), timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (stdout.includes('@@end')) resolve(stdout);
      else if (stdout.includes('@@now')) reject(new Error(`The task spooler on ${host} did not answer.`));
      else reject(new Error(`${host} did not answer${error && 'killed' in error && error.killed ? ' in time' : ''}.`));
    });
  });
}

/** What the record says about each experiment that can be in line: its fields and its write-up. */
function experimentTexts(): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const e of readStore().experiments) {
    if (e.status !== 'running' && e.status !== 'planned') continue;
    let writeup = '';
    try { writeup = JSON.stringify(readWriteup(e.id) ?? ''); } catch { /* an unreadable write-up names nothing */ }
    texts[e.id] = `${e.details} ${e.notes} ${writeup}`;
  }
  return texts;
}

let kept: GpuQueueView | null = null;
let reading: Promise<GpuQueueView> | null = null;

/** The line at the GPU now, at most a few seconds old. It never throws: a machine that does not answer is a view that says so. */
export function readGpuQueue(keepMs = KEEP_MS): Promise<GpuQueueView> {
  if (kept && Date.now() - kept.readAt < keepMs) return Promise.resolve(kept);
  if (reading) return reading;
  const host = queueHost();
  const made = process.env.GPU_QUEUE_DISABLED === '1'
    ? Promise.resolve(noReading(host, 'Reading the GPU queue is turned off here.', Date.now()))
    : readRaw(host)
      .then((raw) => buildQueue(raw, experimentTexts(), host, Date.now()))
      .catch((e: unknown) => noReading(host, e instanceof Error ? e.message : `${host} did not answer.`, Date.now()));
  reading = made.then((view) => { kept = view; reading = null; return view; });
  return reading;
}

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
