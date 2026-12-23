// npm run results:agent -- --on pc [<name>... | all] [--jobs N] [--save] [--stand-in]
// npm run results:agent -- --fetch <run>
// The Agent scenarios run on the PC (ssh win11), several at once, started from the laptop. The laptop sends what a run
// needs to ~/aj-results on the PC (node, OpenClaw's program as the laptop runs it, this checkout and its node_modules,
// the live skills and workspace files, the messages of OpenClaw's own scheduled jobs, and the part of OpenClaw's config
// the test agent's is made from, with the model's credential file, into ~/aj-results/secrets), then
// results/kit/pc/remote.ts runs them there in N slots and hands each outcome back as it ends: printed here as the
// laptop's runner prints it, and with --save recorded here, through the same save as a laptop run. A run that does not
// all work is kept on the PC (~/aj-results/runs, the newest kept); --fetch <run> brings one to this laptop's runs folder.
// A sentence whose test is off (disabled in results/list.md) is not judged or saved; a scenario whose every sentence is
// off is not sent when all run.
import { execFileSync, spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { backendDataDir } from '@/lib/backend-data';
import { agentConfig, liveJob } from '../agent';
import { isCodeScenario, type AgentScenario, type CodeScenario } from '../checks';
import { WORKSPACE_FILES } from '../home';
import { buildFence, newScratch, RUNS } from '../launcher';
import { LIVE_CONFIG, LIVE_SKILLS, LIVE_WORKSPACE, NODE, OPENCLAW_PATH } from '../place';
import { disabledLine, disabledResults } from '../list';
import { patchSkills, skillsPatched } from '../skill-patches';
import { packsRoot } from '../../sites/pack/index';
import { readRuns, saveAgentOutcome, type RunKind } from '../runs';

const HOST = process.env.AJ_RESULTS_PC ?? 'win11';
const CHECKOUT = path.resolve(import.meta.dirname, '../../..');
/** This laptop's side: the batch lock and what is put together before it is sent. */
const STAGE = path.join(os.homedir(), 'aj-results-pc');
const LOCK = path.join(STAGE, 'batch.lock');
const OPENCLAW_DIR = path.dirname(fs.realpathSync(OPENCLAW_PATH));
const DEFAULT_JOBS = 4;
const MAX_JOBS = 6;
/**
 * What one slot is counted as taking: its agent peaked at 1.2-2.1 GB and its Journal at 0.15 GB in the runs measured
 * (Dec 10 2026). With its gateway and browser a slot held about 3 GB, a third of it page cache; the slice caps all slots at 16 GB (results/kit/pc/remote.ts).
 */
const SLOT_MB = 2600;
const NAME = /^[a-z0-9][a-z0-9.-]*$/;
const RUN_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-z0-9.-]+$/;

type Scenario = AgentScenario<unknown>;
type Line = { result: string; kind: 'works' | 'broken' | 'not checked' | 'disabled'; why: string };
type Turn = { model: string; seconds: number; tokens: number };
type Outcome = { name: string; lines: Line[]; closing: string; turns: Turn[]; slot: number; wallSeconds: number; rateLimits: number; retried: number };

const say = (text: string) => console.log(text);
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

/** A command on the PC, its output; throws with its error output when it fails. Never given a secret on its command line. */
function onPc(command: string, input?: string | Buffer): string {
  const run = spawnSync('ssh', ['-o', 'BatchMode=yes', HOST, command], { input, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`on the PC, ${command.slice(0, 120)}: ${(run.stderr || run.stdout || '').trim().split('\n').slice(-3).join(' / ')}`);
  return run.stdout;
}

function rsync(args: string[]): void {
  const run = spawnSync('rsync', ['-az', '-e', 'ssh -o BatchMode=yes', ...args], { encoding: 'utf-8' });
  if (run.status !== 0) throw new Error(`rsync ${args.slice(-2).join(' ')}: ${run.stderr.trim().split('\n').slice(-3).join(' / ')}`);
}

/**
 * The scenarios the PC runs, and the names of the coding agent scenarios, which are not sent (one line says so when one
 * is named or all run).
 */
async function loadScenarios(asked: string[]): Promise<{ all: Scenario[]; laptopOnly: Set<string> }> {
  const dir = path.join(CHECKOUT, 'results', 'agent');
  const all: Scenario[] = [];
  const laptopOnly = new Set<string>();
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.ts')).sort()) {
    const scenario = (await import(path.join(dir, file))).default as Scenario | CodeScenario;
    if (!isCodeScenario(scenario)) {
      all.push(scenario);
      continue;
    }
    laptopOnly.add(scenario.name);
    if (!asked.length || asked.includes('all') || asked.includes(scenario.name)) {
      say(`${scenario.name}: not sent to the PC, it runs Claude Code, which is signed in on this laptop only (npm run results:agent -- ${scenario.name})`);
    }
  }
  return { all, laptopOnly };
}

/** The scheduled jobs a scenario runs by name (`act: { cron }`, or `{ cron }` among the messages he types). */
function cronsOf(scenario: Scenario): string[] {
  const { act } = scenario;
  if ('cron' in act) return [act.cron];
  if (!('ask' in act) || !Array.isArray(act.ask)) return [];
  return act.ask.flatMap((item) => (typeof item === 'object' && item !== null && 'cron' in item ? [item.cron] : []));
}

/** Takes this laptop's one PC batch lock (a lock whose process is gone is taken over). */
function lockBatch(): void {
  fs.mkdirSync(STAGE, { recursive: true });
  try {
    fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
  } catch {
    const holder = fs.readFileSync(LOCK, 'utf-8');
    if (holder && fs.existsSync(`/proc/${holder}`)) throw new Error(`another PC batch runs (pid ${holder}, ${LOCK})`);
    fs.writeFileSync(LOCK, String(process.pid));
  }
  process.on('exit', () => {
    if (fs.readFileSync(LOCK, 'utf-8') === String(process.pid)) fs.rmSync(LOCK, { force: true });
  });
}

/** How many slots: asked for (default 4), fewer when one of his experiments is on the GPU or memory is short. */
function chooseJobs(asked: number | null): number {
  const [gpuLine = '', running = '0', available = '0'] = onPc(
    'nvidia-smi --query-gpu=utilization.gpu,memory.used --format=csv,noheader,nounits 2>/dev/null | head -1; ' +
    "tsp 2>/dev/null | awk 'NR>1 && $2==\"running\"' | wc -l; awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo",
  ).trim().split('\n');
  const [gpuUse, gpuMb] = gpuLine.split(',').map((v) => Number(v.trim()) || 0);
  let jobs = Math.min(asked ?? DEFAULT_JOBS, MAX_JOBS);
  const busy = Number(running) > 0; // only a job in the GPU queue is an experiment: agent runs do not use the GPU (his call, Dec 10 2026)
  if (busy && jobs > 2) {
    say(`pc: an experiment is running (GPU ${gpuUse}% / ${gpuMb} MB, ${running} running in tsp): ${jobs} → 2 slots`);
    jobs = 2;
  }
  // Leave 6 GB for him beyond what the slots may take.
  const fit = Math.max(1, Math.floor((Number(available) - 4000) / SLOT_MB));
  if (jobs > fit) {
    say(`pc: ${available} MB available: ${jobs} → ${fit} slots`);
    jobs = fit;
  }
  return jobs;
}

/**
 * The part of OpenClaw's config the test agent's is made from, with the credential file where the PC keeps it. Checked:
 * the test agent's config made from it is the one made from the whole config, but for that file's place.
 */
function strippedConfig(pcCredentials: string): string {
  const live = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8'));
  const d = live.agents.defaults;
  const telegram = live.channels?.telegram ?? {};
  const stripped = {
    agents: {
      defaults: { model: d.model, modelPolicy: d.modelPolicy, thinkingDefault: d.thinkingDefault, compaction: d.compaction },
      entries: { main: { skills: live.agents.entries.main.skills } },
    },
    channels: {
      telegram: {
        dmPolicy: telegram.dmPolicy, allowFrom: telegram.allowFrom, capabilities: telegram.capabilities,
        actions: telegram.actions, replyToMode: telegram.replyToMode,
      },
    },
    env: { vars: { ...live.env.vars, GOOGLE_APPLICATION_CREDENTIALS: pcCredentials } },
    models: live.models,
    tools: { codeMode: live.tools.codeMode, exec: live.tools.exec },
  };
  const whole = { ...live, env: { ...live.env, vars: { ...live.env.vars, GOOGLE_APPLICATION_CREDENTIALS: pcCredentials } } };
  if (JSON.stringify(agentConfig(stripped)) !== JSON.stringify(agentConfig(whole))) {
    throw new Error('the test agent\'s config made from the part sent to the PC differs from the laptop\'s: update strippedConfig in results/kit/pc/laptop.ts');
  }
  return JSON.stringify(stripped, null, 2);
}

/** A file into ~/aj-results/secrets on the PC (folder 700, file 600), sent over ssh's input, only when it changed. */
function sendSecret(name: string, content: Buffer | string): void {
  const file = `aj-results/secrets/${name}`;
  const there = onPc(`cd ~ && { sha256sum ${file} 2>/dev/null || true; }`).split(' ')[0];
  if (there === sha(content)) return;
  onPc(`cd ~ && umask 077 && mkdir -p aj-results/secrets && chmod 700 aj-results/secrets && cat > ${file}.part && chmod 600 ${file}.part && mv ${file}.part ${file}`, content);
}

/** The files git knows in `repo` under `parts` (tracked, or new and not ignored), as the fake home's build lists them. */
const gitFiles = (repo: string, parts: string[]) =>
  execFileSync('git', ['-C', repo, 'ls-files', '-co', '--exclude-standard', ...parts], { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter((rel) => rel && fs.statSync(path.join(repo, rel), { throwIfNoEntry: false })?.isFile());

/** A fresh folder in the stage, made a git repo holding `files` of `from` (none tracked: the build lists them as new). */
function stageRepo(name: string, from: string, files: string[]): string {
  const dir = path.join(STAGE, name);
  if (path.dirname(dir) !== STAGE) throw new Error(`refusing to wipe ${dir}`);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const rel of files) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.copyFileSync(path.join(from, rel), path.join(dir, rel));
  }
  execFileSync('git', ['init', '-q', dir]);
  return dir;
}

/** What a slow part was when last sent, so an unchanged one is not walked again (246,000 files for OpenClaw). */
function sendIfChanged(label: string, stamp: string, send: () => void): void {
  const file = `aj-results/${label}.stamp`;
  if (onPc(`cat ~/${file} 2>/dev/null || true`).trim() === stamp) return;
  say(`pc: sending ${label}…`);
  const started = Date.now();
  send();
  onPc(`cat > ~/${file}`, stamp);
  say(`pc: sent ${label} in ${Math.round((Date.now() - started) / 1000)} s`);
}

const mtime = (file: string) => String(fs.statSync(file).mtimeMs);

async function sync(pcHome: string, scenarios: Scenario[]): Promise<void> {
  const root = `${pcHome}/aj-results`;
  onPc('mkdir -p ~/aj-results/node/bin ~/aj-results/openclaw ~/aj-results/journal-modules ~/aj-results/runs');
  sendIfChanged('node', `${sha(fs.readFileSync(NODE))}`, () => rsync([NODE, `${HOST}:${root}/node/bin/node`]));
  const head = execFileSync('git', ['-C', OPENCLAW_DIR, 'rev-parse', 'HEAD'], { encoding: 'utf-8' }).trim();
  const openclawStamp = [head, mtime(path.join(OPENCLAW_DIR, 'dist', 'entry.js')), mtime(path.join(OPENCLAW_DIR, 'package.json')),
    mtime(path.join(OPENCLAW_DIR, 'node_modules', '.modules.yaml')), sha(fs.readFileSync(path.join(import.meta.dirname, 'openclaw.filter')))].join(' ');
  sendIfChanged('openclaw', openclawStamp, () => {
    rsync(['--delete', `--filter=merge ${path.join(import.meta.dirname, 'openclaw.filter')}`, `${OPENCLAW_DIR}/`, `${HOST}:${root}/openclaw/`]);
    // Its launcher and plugin loader tell a source checkout by its .git (the laptop runs one): a .git naming the commit.
    onPc(`cd ~/aj-results/openclaw && mkdir -p .git/refs/heads .git/objects && printf 'ref: refs/heads/main\\n' > .git/HEAD && echo ${head} > .git/refs/heads/main`);
  });
  const modules = fs.realpathSync(path.join(CHECKOUT, 'node_modules'));
  sendIfChanged('journal-modules', [modules, mtime(path.join(modules, '.package-lock.json'))].join(' '),
    () => rsync(['--delete', '--exclude=/.cache/', `${modules}/`, `${HOST}:${root}/journal-modules/node_modules/`]));

  // This checkout: every file git knows but the data folder and secrets, its node_modules the one sent above.
  const checkout = stageRepo('checkout', CHECKOUT, gitFiles(CHECKOUT, []).filter((rel) =>
    rel !== 'node_modules' && !/^src\/backend\/(data|node_modules|\.mastra)\/|(^|\/)\.env|\.db(-shm|-wal)?$/.test(rel)));
  fs.symlinkSync('../journal-modules/node_modules', path.join(checkout, 'node_modules'));
  rsync(['--delete', `${checkout}/`, `${HOST}:${root}/checkout/`]);
  // The fake sites' packs (their real looks, kept out of git): ~/aj-results/sites, where the checkout looks for them.
  const packs = packsRoot();
  if (fs.existsSync(packs)) rsync(['--delete', '--exclude=*.next/', `${packs}/`, `${HOST}:${root}/sites/`]);

  // The live state a fake home is built from: the skills checkout's files, the workspace files and skill names.
  const live = path.join(STAGE, 'live');
  if (path.dirname(live) !== STAGE) throw new Error(`refusing to wipe ${live}`);
  fs.rmSync(live, { recursive: true, force: true });
  fs.mkdirSync(live);
  fs.renameSync(stageRepo('agent-skills', LIVE_SKILLS, gitFiles(LIVE_SKILLS, ['skills']).filter((rel) => !/(^|\/)__pycache__\/|\.py[co]$/.test(rel))), path.join(live, 'agent-skills'));
  // With AJ_RESULTS_SKILL_PATCHES: patched here, so the PC gets them patched and applies nothing itself.
  patchSkills(path.join(live, 'agent-skills'));
  for (const rel of WORKSPACE_FILES) {
    fs.mkdirSync(path.dirname(path.join(live, 'workspace', rel)), { recursive: true });
    fs.copyFileSync(path.join(LIVE_WORKSPACE, rel), path.join(live, 'workspace', rel));
  }
  for (const name of fs.readdirSync(path.join(LIVE_WORKSPACE, 'skills'))) fs.mkdirSync(path.join(live, 'workspace', 'skills', name), { recursive: true });
  // The messages of the scheduled jobs the scenarios run, read now from OpenClaw's live job table (as a laptop run reads them).
  const crons: Record<string, unknown> = {};
  const names = [...new Set(scenarios.flatMap(cronsOf))];
  if (names.length) {
    buildFence();
    const scratch = newScratch('pc-live-crons');
    try {
      for (const name of names) crons[name] = await liveJob(scratch, name);
    } finally {
      if (path.dirname(scratch) === RUNS) fs.rmSync(scratch, { recursive: true, force: true });
    }
  }
  fs.writeFileSync(path.join(live, 'crons.json'), JSON.stringify(crons, null, 2));
  rsync(['--delete', `${live}/`, `${HOST}:${root}/live/`]);

  const config = JSON.parse(fs.readFileSync(LIVE_CONFIG, 'utf-8'));
  sendSecret('google-credentials.json', fs.readFileSync(config.env.vars.GOOGLE_APPLICATION_CREDENTIALS));
  sendSecret('live-config.json', strippedConfig(`${root}/secrets/google-credentials.json`));
}

const sum = (turns: Turn[], key: 'seconds' | 'tokens') => turns.reduce((total, turn) => total + turn[key], 0);

/** A sentence that was judged: not one whose test is off (as the PC's list says, or this laptop's). */
const judged = (line: Line) => line.kind !== 'disabled' && !disabledResults().has(line.result);

function report(outcome: Outcome, save: boolean): void {
  for (const line of outcome.lines) {
    say(line.kind === 'disabled' ? disabledLine(line.result, line.why) : `${line.result}: ${line.kind}${line.why ? `: ${line.why}` : ''}`);
  }
  if (!outcome.lines.some(judged)) say(`${outcome.name}: nothing judged, the test of every sentence it checks is disabled`);
  const fetch = / kept (\S+)$/.exec(outcome.closing)?.[1];
  say(`${outcome.closing} [pc slot ${outcome.slot}, ${outcome.wallSeconds} s` +
    (outcome.rateLimits ? `, ${outcome.rateLimits} rate-limit errors in OpenClaw's log` : '') +
    (outcome.retried ? `, run again ${outcome.retried}x after a rate limit` : '') +
    (fetch ? `; fetch: npm run results:agent -- --fetch ${path.basename(fetch)}` : '') + ']');
  if (!save) return;
  // Through the same door as a laptop run, so the outcome also lands in the history (a run that could not be checked
  // goes to the history only).
  const commit = execFileSync('git', ['-C', CHECKOUT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf-8' }).trim();
  const at = new Date().toISOString();
  for (const line of outcome.lines.filter(judged)) {
    saveAgentOutcome(backendDataDir(), line.result, {
      kind: line.kind as RunKind, detail: line.why, at, commit, scenario: outcome.name,
      model: outcome.turns[0]?.model ?? '', seconds: sum(outcome.turns, 'seconds'), tokens: sum(outcome.turns, 'tokens'),
    });
  }
}

/** Runs the batch on the PC, printing each scenario's outcome as it ends. */
function runRemote(names: string[], jobs: number, standIn: boolean, save: boolean): Promise<number> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // AJ_RESULTS_PLAIN_SITES=1 here: the fake sites serve their plain pages there too (their packs left unused).
  const plain = process.env.AJ_RESULTS_PLAIN_SITES === '1' ? ' AJ_RESULTS_PLAIN_SITES=1' : '';
  const command = `cd ~/aj-results/checkout && TZ=${zone} AJ_RESULTS_LIVE_HOME=${os.homedir()}${plain} exec ~/aj-results/node/bin/node ` +
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./results/kit/register.mjs results/kit/pc/remote.ts ' +
    `--jobs ${jobs}${standIn ? ' --stand-in' : ''} ${names.join(' ')}`;
  // Its input stays open while this runs: when this ends, the PC's runner stops its slots.
  const child = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=30', HOST, command], { stdio: ['pipe', 'pipe', 'inherit'] });
  let broken = 0;
  let rest = '';
  child.stdout.setEncoding('utf-8');
  child.stdout.on('data', (chunk: string) => {
    rest += chunk;
    const lines = rest.split('\n');
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('@@ ')) {
        if (line.trim()) say(`pc: ${line}`);
        continue;
      }
      const event = JSON.parse(line.slice(3)) as { type: 'outcome'; outcome: Outcome } | { type: 'done'; text: string };
      if (event.type === 'done') say(`pc: ${event.text}`);
      else {
        report(event.outcome, save);
        if (event.outcome.lines.some((l) => judged(l) && l.kind !== 'works')) broken++;
      }
    }
  });
  const stop = () => child.kill('SIGTERM');
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return new Promise((resolve) => child.on('exit', (code) => resolve(code === 0 ? broken : Math.max(1, broken))));
}

/** Brings a run kept on the PC to <runs>/from-pc/<run> on this laptop. */
function fetchRun(run: string, pcHome: string): void {
  if (!RUN_NAME.test(run)) throw new Error(`${run} is not the name of a kept run (e.g. 2026-12-10T08-10-22-309Z-far-order)`);
  const to = path.join(RUNS, 'from-pc', run);
  fs.mkdirSync(to, { recursive: true });
  rsync([`${HOST}:${pcHome}/aj-results/runs/${run}/`, `${to}/`]);
  say(`fetched ${to}`);
}

export async function runOn(args: string[]): Promise<void> {
  try {
    const valued = new Set(['--on', '--jobs', '--fetch']);
    const where = args.includes('--on') ? args[args.indexOf('--on') + 1] : 'pc';
    if (where !== 'pc') throw new Error(`--on ${where}: the only other machine is the PC (--on pc)`);
    const pcHome = onPc('printf %s "$HOME"').trim();
    if (!/^\/home\/[a-z0-9_-]+$/.test(pcHome)) throw new Error(`the PC's home ${pcHome} is not a home folder`);
    if (args.includes('--fetch')) {
      fetchRun(args[args.indexOf('--fetch') + 1] ?? '', pcHome);
      return;
    }
    const jobsArg = args.includes('--jobs') ? Number(args[args.indexOf('--jobs') + 1]) : null;
    if (jobsArg !== null && !(Number.isInteger(jobsArg) && jobsArg >= 1)) throw new Error('--jobs takes a whole number from 1');
    const asked = args.filter((arg, i) => !arg.startsWith('--') && !valued.has(args[i - 1]));
    const off = disabledResults();
    const { all: loaded, laptopOnly } = await loadScenarios(asked);
    const all = loaded.filter((scenario) => {
      const sentences = Object.keys(scenario.results);
      if (!sentences.every((result) => off.has(result)) || asked.includes(scenario.name)) return true;
      if (!asked.length || asked.includes('all')) say(`${scenario.name}: skipped, the test of every sentence it checks is disabled (${sentences.join(', ')})`);
      return false;
    });
    if (!all.length) throw new Error('no Agent scenario has a sentence whose test is on');
    const sent = asked.filter((name) => !laptopOnly.has(name));
    if (asked.length && !sent.length) return;
    const chosen = !sent.length || sent.includes('all') ? all : sent.map((name) => {
      const scenario = all.find((one) => one.name === name);
      if (!scenario) throw new Error(`no Agent scenario named ${name}`);
      return scenario;
    });
    // The longest first (by their last saved runs here), so no long one starts last while the other slots sit idle.
    const saved = readRuns(backendDataDir()).agent;
    const took = (scenario: Scenario) => Math.max(0, ...Object.keys(scenario.results).map((result) => saved[result]?.[0]?.seconds ?? 0));
    chosen.sort((a, b) => took(b) - took(a));
    const bad = chosen.find((scenario) => !NAME.test(scenario.name));
    if (bad) throw new Error(`the scenario name ${bad.name} cannot be sent as it is`);
    if (skillsPatched() && args.includes('--save')) throw new Error('--save: a run on patched skills is not a run of the live ones, so it is not saved');
    lockBatch();
    const jobs = Math.min(chooseJobs(jobsArg), chosen.length);
    await sync(pcHome, chosen);
    say(`pc: ${chosen.length} scenarios in ${jobs} slots${args.includes('--stand-in') ? ', played by their stand-ins' : ''}`);
    const broken = await runRemote(chosen.map((s) => s.name), jobs, args.includes('--stand-in'), args.includes('--save') && !args.includes('--stand-in'));
    process.exitCode = broken ? 1 : 0;
  } catch (error) {
    console.error(`results:agent --on pc: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
