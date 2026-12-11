// node --import ./results/kit/register.mjs results/kit/pc/remote.ts --jobs N [--stand-in] <name>...
// The PC's side of results/kit/pc/laptop.ts, run in ~/aj-results/checkout: the named Agent scenarios in N slots, each
// scenario its own `results/kit/scenario.ts <name>` in slot k (AJ_RESULTS_SLOT: its own fake home, port, lock and
// scopes, results/kit/place.ts), every slot's scopes in one slice whose memory is capped as a whole. Prints one line
// per scenario as it ends ("@@ " and its outcome as JSON), and a last one. A scenario whose agent failed on a rate
// limit of the model is run again after a pause (the other slots start nothing meanwhile), at most twice. Keeps the
// newest kept runs in ~/aj-results/runs and deletes older ones. Its input closing (the laptop gone) stops every slot.
import { spawn, spawnSync, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { ROOT, SLOT_RUNS } from '../place';

const CHECKOUT = path.resolve(import.meta.dirname, '../../..');
const LOCK = path.join(ROOT, 'batch.lock');
const SLICE = 'aj-results.slice';
/** All slots together: never more than this, whatever --jobs says. */
const SLICE_MAX = '18G';
const KEEP_RUNS = 40;
const RUN_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-z0-9.-]+$/;
const RATE_LIMIT = /\b429\b|RESOURCE_EXHAUSTED|rate[ -]?limit|Resource has been exhausted|Too Many Requests/i;
const RETRIES = 2;

const emit = (event: object) => console.log(`@@ ${JSON.stringify(event)}`);
const note = (text: string) => console.log(text);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const args = process.argv.slice(2);
const jobs = Number(args[args.indexOf('--jobs') + 1]);
const standIn = args.includes('--stand-in');
const names = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--jobs');
if (!Number.isInteger(jobs) || jobs < 1 || jobs > 32 || !names.length) {
  console.error('usage: remote.ts --jobs N [--stand-in] <name>...');
  process.exit(2);
}

function lockBatch(): void {
  try {
    fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
  } catch {
    const holder = fs.readFileSync(LOCK, 'utf-8');
    if (holder && fs.existsSync(`/proc/${holder}`)) {
      console.error(`another batch runs on the PC (pid ${holder})`);
      process.exit(1);
    }
    fs.writeFileSync(LOCK, String(process.pid));
  }
}

const systemctl = (...a: string[]) => spawnSync('systemctl', ['--user', ...a], { encoding: 'utf-8' });
const stopSlot = (slot: number) => {
  for (const unit of [`aj-results-agent-${slot}.scope`, `aj-results-gateway-${slot}.scope`, `aj-results-journal-${slot}.scope`]) {
    systemctl('stop', unit);
    systemctl('reset-failed', unit);
  }
};

/** The slice's memory now, in MB (0 before it has a scope). */
function sliceMb(): number {
  const cgroup = systemctl('show', '-p', 'ControlGroup', '--value', SLICE).stdout.trim();
  try {
    return Math.round(Number(fs.readFileSync(`/sys/fs/cgroup${cgroup}/memory.current`, 'utf-8')) / 1048576);
  } catch {
    return 0;
  }
}
const availableMb = () => Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf-8'))![1]) / 1024;

/** Rate-limit errors in the OpenClaw logs the slot's last agent wrote (its fake home's tmp/, until the slot's next build). */
function rateLimitsLogged(slot: number): number {
  const dir = path.join(ROOT, 'slots', String(slot), 'home', 'tmp');
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter((f) => /^openclaw.*\.log$/.test(f))
    .reduce((n, f) => n + fs.readFileSync(path.join(dir, f), 'utf-8').split('\n').filter((l) => RATE_LIMIT.test(l)).length, 0);
}

/**
 * OpenClaw's Ollama plugin checks, on WSL only, whether ollama.service is enabled by running systemctl, which the fence
 * refuses (and the check then passes quietly): a refusal the laptop never sees. When those are the only refusals of a
 * run that otherwise all worked, and no call of the agent named systemctl, the run is not kept for them: its closing
 * line loses them and its folder is deleted, as on the laptop.
 */
function withoutWslProbe(result: Result): Result {
  const kept = / kept (\S+)$/.exec(result.closing)?.[1];
  const counted = /; the fence refused (\d+) things/.exec(result.closing);
  if (!kept || !counted || path.dirname(kept) !== SLOT_RUNS || !RUN_NAME.test(path.basename(kept))) return result;
  if (result.lines.some((line) => line.kind !== 'works' && line.kind !== 'disabled') || / the agent failed: /.test(result.closing)) return result;
  const read = (rel: string) => { try { return fs.readFileSync(path.join(kept, rel), 'utf-8'); } catch { return ''; } };
  const refusals = ['fence.log', 'npm-refused.log', 'agent/fence.log', 'agent/npm-refused.log'].flatMap((rel) => read(rel).split('\n').filter(Boolean));
  if (refusals.length !== Number(counted[1]) || !refusals.every((line) => /^refused exec \/usr\/bin\/systemctl pid=\d+$/.test(line))) return result;
  // its calls ("<session> <n> call {…}"), not what it read
  if (/^\S+ \d+ call .*systemctl/m.test(read('agent/transcript.txt'))) return result;
  fs.rmSync(kept, { recursive: true, force: true });
  return { ...result, closing: result.closing.replace(counted[0], '').replace(/; kept \S+$/, '') };
}

/** Deletes kept runs but the newest KEEP_RUNS, each by its own name in the runs folder. */
function pruneRuns(): void {
  const kept = fs.readdirSync(SLOT_RUNS).filter((name) => RUN_NAME.test(name) && fs.lstatSync(path.join(SLOT_RUNS, name)).isDirectory()).sort();
  for (const name of kept.slice(0, Math.max(0, kept.length - KEEP_RUNS))) fs.rmSync(path.join(SLOT_RUNS, name), { recursive: true, force: true });
}

type Turn = { model: string; seconds: number; tokens: number };
type Result = { name: string; lines: { result: string; kind: string; why: string }[]; closing: string; turns: Turn[] };

const children = new Set<ChildProcess>();
let stopping = false;
let pausedUntil = 0;

/** One scenario in `slot`: its outcome, or null when the runner itself failed (its output's tail then says why). */
function runOne(name: string, slot: number): Promise<{ result: Result | null; tail: string }> {
  const json = path.join(ROOT, 'slots', String(slot), 'outcome.jsonl');
  fs.rmSync(json, { force: true });
  const child = spawn(process.execPath, [
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', './results/kit/register.mjs', 'results/kit/scenario.ts', name,
    ...(standIn ? ['--stand-in'] : []),
  ], { cwd: CHECKOUT, env: { ...process.env, AJ_RESULTS_SLOT: String(slot), AJ_RESULTS_JSON: json }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  let output = '';
  child.stdout!.on('data', (chunk) => { output += chunk; });
  child.stderr!.on('data', (chunk) => {
    output += chunk;
    // what it waits for (memory, a lock), as it waits
    for (const line of String(chunk).split('\n').filter((l) => /^(waiting|results: )/.test(l))) note(`slot ${slot} (${name}): ${line}`);
  });
  return new Promise((resolve) => child.on('exit', () => {
    children.delete(child);
    const result = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, 'utf-8').split('\n')[0]) as Result : null;
    resolve({ result, tail: output.trim().split('\n').slice(-5).join(' / ') });
  }));
}

async function slotLoop(slot: number, queue: { name: string; tries: number }[]): Promise<void> {
  while (!stopping) {
    while (Date.now() < pausedUntil && !stopping) await sleep(1000);
    const next = queue.shift();
    if (!next || stopping) return;
    const started = Date.now();
    const { result, tail } = await runOne(next.name, slot);
    if (stopping) return;
    const failedOn = / the agent failed: (.*?)(; the fence|; kept|$)/.exec(result?.closing ?? '')?.[1] ?? '';
    if (result && RATE_LIMIT.test(failedOn) && next.tries < RETRIES) {
      const pause = 60_000 * (next.tries + 1);
      note(`slot ${slot}: ${next.name} hit the model's rate limit; pausing new starts for ${pause / 1000} s and running it again`);
      pausedUntil = Math.max(pausedUntil, Date.now() + pause);
      queue.push({ name: next.name, tries: next.tries + 1 });
      continue;
    }
    const outcome = result ? withoutWslProbe(result) : {
      name: next.name, closing: `${next.name}: the PC's runner failed: ${tail}`, turns: [],
      lines: [{ result: next.name, kind: 'not checked', why: `the PC's runner failed: ${tail}` }],
    };
    emit({ type: 'outcome', outcome: { ...outcome, slot, wallSeconds: Math.round((Date.now() - started) / 1000), rateLimits: rateLimitsLogged(slot), retried: next.tries } });
  }
}

lockBatch();
fs.mkdirSync(SLOT_RUNS, { recursive: true });
const stopAll = () => {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  for (let slot = 1; slot <= jobs; slot++) stopSlot(slot);
  if (fs.readFileSync(LOCK, 'utf-8') === String(process.pid)) fs.rmSync(LOCK, { force: true });
  process.exit(130);
};
process.stdin.on('end', stopAll);
process.stdin.on('error', stopAll);
process.stdin.resume();
process.on('SIGTERM', stopAll);
process.on('SIGHUP', stopAll);

try {
  const set = systemctl('set-property', '--runtime', SLICE, `MemoryMax=${SLICE_MAX}`, 'MemorySwapMax=2G');
  if (set.status !== 0) throw new Error(`could not cap ${SLICE}: ${set.stderr.trim()}`);
  pruneRuns();
  const started = Date.now();
  let peakMb = 0;
  let leastAvailable = availableMb();
  const sampler = setInterval(() => {
    peakMb = Math.max(peakMb, sliceMb());
    leastAvailable = Math.min(leastAvailable, availableMb());
  }, 2000);
  const queue = names.map((name) => ({ name, tries: 0 }));
  // Slots start a few seconds apart, so their first builds and model calls do not all land at once.
  await Promise.all(Array.from({ length: jobs }, (_, i) => sleep(i * (standIn ? 200 : 5000)).then(() => slotLoop(i + 1, queue))));
  clearInterval(sampler);
  pruneRuns();
  emit({ type: 'done', text: `${names.length} scenarios in ${Math.round((Date.now() - started) / 1000)} s with ${jobs} slots; ` +
    `all slots together peaked at ${peakMb} MB; the PC had ${Math.round(leastAvailable)} MB available at least` });
} catch (error) {
  console.error(`remote: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (fs.readFileSync(LOCK, 'utf-8') === String(process.pid)) fs.rmSync(LOCK, { force: true });
}
process.exit();
