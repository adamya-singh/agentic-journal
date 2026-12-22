// The doors of a test Journal (results/kit/checks.ts): its HTTP API, the skills' CLIs and the Journal's own scripts run
// in the fake home under the fence, the agent's files (and what it changed in its workspace), a command run as the
// agent, "five minutes pass", "days pass", the world's clock, his Omi recordings, the public web, the outward acts
// that were tried, the results suite's own saved test runs and results tick, and the screen (results/kit/screen.ts,
// loaded only when a check opens a page).
import { execFile, spawn } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { promisify } from 'util';
import { agentToolCalls, asAgent } from './agent';
import { browse, closeTab, drive, openTab, setSite, tabs } from './browser';
import { setHost } from './hosts';
import { journalSiteHosts, JOURNAL_SITES_SOCK, resetJournalSites, setJournalSite } from './sites';
import type { Answer, Doors, Seen } from './checks';
import { DATA, JOURNAL, SANDBOX, WORKSPACE } from './home';
import { clockOffset, FENCE, fenceEnv, JOURNAL_URL, refused, type Journal } from './launcher';
import { saveAgentOutcome, saveAppOutcome } from './runs';
import { localDate } from './words';

const run = promisify(execFile);

/**
 * The cookies the test Journal set, as his browser keeps them (by name; a cookie set empty or expired is dropped), sent
 * with every later request: the X connection's state cookie, set by one request and read by the next.
 */
let cookies = new Map<string, string>();

function keepCookies(set: string[] | undefined): void {
  for (const line of set ?? []) {
    const [pair, ...attrs] = line.split(';');
    const at = pair.indexOf('=');
    if (at < 1) continue;
    const name = pair.slice(0, at).trim();
    const value = pair.slice(at + 1).trim();
    if (!value || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) cookies.delete(name);
    else cookies.set(name, value);
  }
}

/**
 * One request to the Journal. Plain http, not fetch: fetch gives up after 5 minutes, and an agent turn takes longer.
 * A redirect (a page the Journal sends his browser on to) is answered as `{ redirect: <its address> }`.
 */
async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer> {
  // A FormData body goes as a file upload does from a page or a CLI; anything else as JSON.
  const form = body instanceof FormData ? new Response(body) : null;
  const sent = form ? Buffer.from(await form.arrayBuffer()) : body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    // A page's POST carries its origin, as a browser sends it; same-origin routes refuse one without.
    const headers: Record<string, string> = body === undefined ? {} : { 'content-type': form?.headers.get('content-type') ?? 'application/json', origin: JOURNAL_URL };
    if (cookies.size) headers.cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const request = http.request(`${JOURNAL_URL}${path}`, { method, headers }, (response) => {
      keepCookies(response.headers['set-cookie']);
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        resolve({ redirect: response.headers.location });
        return;
      }
      let text = '';
      response.setEncoding('utf-8').on('data', (chunk: string) => { text += chunk; }).on('end', () => {
        let answer: Answer = text;
        try {
          answer = JSON.parse(text);
        } catch {}
        if (status < 200 || status > 299 || answer?.success === false) {
          reject(new Error(`${method} ${path}: answered ${status} (${answer?.error ?? 'no JSON'})`));
        } else resolve(answer);
      });
    });
    request.on('error', (error) => reject(new Error(`${method} ${path}: ${error.message}`)));
    request.end(sent);
  });
}

/** One request as his browser makes it (Doors.asBrowser): the headers it sends for who asks, and all of the answer. */
function asBrowser(path: string, init: Parameters<Doors['asBrowser']>[1] = {}): Promise<Seen> {
  const method = init.method ?? 'GET';
  const from = init.from ?? 'journal';
  const sent = init.body === undefined ? undefined : JSON.stringify(init.body);
  const headers: Record<string, string> = {
    'sec-fetch-site': from === 'journal' ? 'same-origin' : 'cross-site',
    'sec-fetch-mode': init.dest ? 'navigate' : 'cors',
    'sec-fetch-dest': init.dest ?? 'empty',
    ...(sent === undefined ? {} : { 'content-type': 'application/json' }),
    // A page of an opaque origin says "null"; another site names itself; the Journal's own page sends its origin on a write.
    ...(from === 'page' ? { origin: 'null' } : from === 'site' ? { origin: 'https://elsewhere.example' } : method === 'GET' ? {} : { origin: JOURNAL_URL }),
  };
  return new Promise((resolve, reject) => {
    const request = http.request(`${JOURNAL_URL}${path}`, { method, headers }, (response) => {
      let body = '';
      response.setEncoding('utf-8').on('data', (chunk: string) => { body += chunk; }).on('end', () => {
        const seen: Record<string, string> = {};
        for (const [name, value] of Object.entries(response.headers)) if (value !== undefined) seen[name] = Array.isArray(value) ? value.join(', ') : value;
        resolve({ status: response.statusCode ?? 0, headers: seen, body });
      });
    });
    request.on('error', (error) => reject(new Error(`${method} ${path}: ${error.message}`)));
    request.end(sent);
  });
}

/**
 * A program's JSON answer: all of its output, or, for one that prints a line as each step is done before its answer
 * (the Canvas sync's sync_batch.py --apply), the last JSON document in it.
 */
function lastJson(stdout: string): Answer {
  try {
    return JSON.parse(stdout);
  } catch (error) {
    for (let at = stdout.lastIndexOf('\n{'); at >= 0; at = at > 0 ? stdout.lastIndexOf('\n{', at - 1) : -1) {
      try {
        return JSON.parse(stdout.slice(at + 1));
      } catch {}
    }
    throw error;
  }
}

/** One program run with only `env`, from `cwd`; its JSON answer. A failure reads "<command>: <why>". */
async function runJson(command: string, env: string[], argv: string[], cwd: string): Promise<Answer> {
  try {
    const { stdout } = await run('env', ['-i', ...env, ...argv], { cwd });
    const answer = lastJson(stdout);
    if (answer?.success === false) throw Object.assign(new Error('refused'), { stdout });
    return answer;
  } catch (error) {
    // A CLI exits 1 with { ok: false, errors: [...] } (the skills) or { success: false, error } (the Journal's
    // scripts) on stdout; anything else shows on stderr.
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    let reason = stderr.trim() || (error as Error).message;
    try {
      const answer = JSON.parse(stdout);
      reason = answer.errors?.join('; ') ?? answer.error ?? reason;
    } catch {}
    throw new Error(`${command}: ${reason}`);
  }
}

/** Every file in the agent's workspace by its path there, with a fingerprint of its content (a link: its target). */
function workspaceFiles(): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name);
      const rel = path.relative(WORKSPACE, at);
      if (entry.isDirectory()) {
        if (entry.name !== '.git') walk(at);
      } else if (entry.isSymbolicLink()) files.set(rel, `link ${fs.readlinkSync(at)}`);
      else if (entry.isFile()) files.set(rel, createHash('sha1').update(fs.readFileSync(at)).digest('hex'));
    }
  };
  walk(WORKSPACE);
  return files;
}

/**
 * A recording of his Omi pendant once its transcriber has finished it, as scripts/omi-transcribe-day.mjs leaves one in
 * the data folder (omi-transcripts/<date>.raw.json and .status.json): the device and Google's speech-to-text, played.
 * Its segment id, as the Transcripts page and the CLIs name it.
 */
function recording(r: { date: string; start: string; minutes: number; text: string }): string {
  const at = new Date(`${r.date}T${r.start}:00`);
  if (Number.isNaN(at.getTime())) throw new Error(`recording at ${r.date} ${r.start}: not a date and HH:MM time`);
  const end = new Date(at.getTime() + r.minutes * 60_000);
  const label = (d: Date) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join('-');
  const id = `${label(at)}--${label(end)}`;
  const done = new Date(end.getTime() + 60_000).toISOString();
  const dir = path.join(DATA, 'omi-transcripts');
  fs.mkdirSync(dir, { recursive: true });
  const read = (file: string, empty: object) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : empty);
  const rawFile = path.join(dir, `${r.date}.raw.json`);
  const raw = read(rawFile, { date: r.date, config: { segmentMinutes: 10, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }, segments: [] });
  const hash = createHash('sha256').update(`${r.date} ${id}`).digest('hex');
  const seconds = r.minutes * 60;
  raw.segments = [...raw.segments.filter((s: { id: string }) => s.id !== id), {
    id, hash, startedAt: at.toISOString(), endedAt: end.toISOString(), durationSeconds: seconds, chunkCount: 0, chunkIds: [],
    gcsUri: null, operationName: null, completedAt: done, transcript: r.text,
  }].sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id));
  raw.generatedAt = done;
  fs.writeFileSync(rawFile, JSON.stringify(raw, null, 2));
  const statusFile = path.join(dir, `${r.date}.status.json`);
  const status = read(statusFile, { date: r.date, createdAt: done, segments: {} });
  status.segments[id] = {
    id, status: 'completed', hash, chunkCount: 0, chunkIds: [], sourceStartedAt: at.toISOString(), sourceEndedAt: end.toISOString(),
    durationSeconds: seconds, startedAt: done, failedAt: null, error: null, retryAfter: null, recognizeMethod: 'sync',
    completedAt: done, transcriptChars: r.text.length,
  };
  status.updatedAt = done;
  fs.writeFileSync(statusFile, JSON.stringify(status, null, 2));
  return id;
}

/** The Journal's environment for a program he or a service runs in its folder: its node loads site-fetch.mjs. */
function withSiteFetch(env: string[]): string[] {
  const options = env.find((line) => line.startsWith('NODE_OPTIONS='))?.slice('NODE_OPTIONS='.length) ?? '';
  return [...env.filter((line) => !line.startsWith('NODE_OPTIONS=')), `NODE_OPTIONS=${`${options} --import=${FENCE}/site-fetch.mjs`.trim()}`];
}

/**
 * A command typed in the Journal's folder (Doors.run): `npm run <name> [args]` is the command line package.json names
 * for it (npm itself is fenced off), anything else as typed; run by bash, output and errors in one stream.
 */
async function runCommand(journal: Journal, command: string): Promise<{ code: number; output: string }> {
  let line = command;
  const npm = /^npm run(?: -s)? ([\w:.-]+)(?: -- )?(.*)$/.exec(command.trim());
  if (npm) {
    const scripts = JSON.parse(fs.readFileSync(path.join(JOURNAL, 'package.json'), 'utf-8')).scripts as Record<string, string>;
    if (!scripts[npm[1]]) throw new Error(`run ${command}: package.json has no script ${npm[1]}`);
    line = `${scripts[npm[1]]}${npm[2] ? ` ${npm[2]}` : ''}`;
  }
  return new Promise((resolve) => {
    const child = spawn('env', ['-i', ...withSiteFetch(journal.env), 'bash', '-c', `exec 2>&1; ${line}`], { cwd: JOURNAL, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    child.stdout.setEncoding('utf-8').on('data', (chunk: string) => { output += chunk; });
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

/** One of the Journal's always-running workers, until the check's `until` holds (Doors.worker). */
async function runWorker(journal: Journal, script: string, until: () => Promise<boolean>, seconds: number): Promise<void> {
  if (!/^[\w.-]+\.ts$/.test(script) || !fs.existsSync(path.join(JOURNAL, 'scripts', script))) throw new Error(`worker ${script}: no such script in scripts/`);
  const child = spawn('env', ['-i', ...journal.env, 'node', '--import', `${FENCE}/site-fetch.mjs`, `scripts/${script}`], { cwd: JOURNAL, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf-8').on('data', (chunk: string) => { output = (output + chunk).slice(-4000); });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const deadline = Date.now() + seconds * 1000;
  try {
    for (;;) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`worker ${script}: stopped by itself (${child.exitCode ?? child.signalCode})${output.trim() ? `: ${output.trim()}` : ''}`);
      if (await until().catch(() => false)) return;
      if (Date.now() > deadline) throw new Error(`worker ${script}: what the check waited for did not happen within ${seconds} s${output.trim() ? ` (it said: ${output.trim().slice(-500)})` : ''}`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      const killed = setTimeout(() => child.kill('SIGKILL'), 3000);
      await exited;
      clearTimeout(killed);
    }
  }
}

/**
 * The doors, `worldBuilt()`, which the runner calls once the world is built (agentFiles() counts from then), and
 * `closeScreen()`, which it calls after every way: it closes the browser when a page was opened, first saving a picture
 * of each open page into the scratch folder when `failed`, and gives the browser's peak memory in MB (0: none ran).
 */
export function doors(journal: Journal): Doors & { worldBuilt(): void; closeScreen(failed: boolean): Promise<number> } {
  /** How far the test Journal's clock was moved forward (days passed), in ms. */
  let passedMs = 0;
  const now = () => new Date(Date.now() + clockOffset() + passedMs);
  let built = new Map<string, string>();
  let screens = false;
  cookies = new Map();
  resetJournalSites(journal.scratch);
  /** One CLI command as the agent runs it: python3 <workspace>/skills/<skill>/scripts/<script>, from the fake home. */
  function cliRun(skill: string, script: string, args: string[]): Promise<Answer> {
    const env = ['PATH=/usr/bin:/bin', `HOME=${SANDBOX}`, `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
      'LANG=C.UTF-8', 'PYTHONDONTWRITEBYTECODE=1', ...fenceEnv(journal.scratch)];
    return runJson(`${skill} ${script} ${args.join(' ')}`, env, ['python3', `${WORKSPACE}/skills/${skill}/scripts/${script}`, ...args], SANDBOX);
  }
  return {
    get: (path) => call('GET', path),
    post: (path, body) => call('POST', path, body),
    asBrowser,
    async cli(skill, script, ...args) {
      await cliRun(skill, script, args);
      return cliRun(skill, script, [...args, '--apply']);
    },
    cliOnce: (skill, script, ...args) => cliRun(skill, script, args),
    // As the skills run them: `node scripts/<script>` from the Journal's folder, with the Journal's environment (and its
    // requests to a fake site's host answered by that site, results/kit/fence/site-fetch.mjs).
    journal: (script, ...args) => runJson(`${script} ${args.join(' ')}`, journal.env, ['node', '--import', `${FENCE}/site-fetch.mjs`, `scripts/${script}`, ...args], JOURNAL),
    run: (command) => runCommand(journal, command),
    worker: (script, until, seconds = 60) => runWorker(journal, script, until, seconds),
    async agentFile(rel, content) {
      const file = path.resolve(WORKSPACE, rel);
      if (!file.startsWith(`${WORKSPACE}/`)) throw new Error(`agentFile ${rel}: not inside the agent's workspace folder`);
      if (content === null) {
        fs.rmSync(file);
        return file;
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      return file;
    },
    async agentFiles() {
      const now = workspaceFiles();
      type Change = { path: string; change: 'created' | 'changed' | 'removed' };
      const changes: Change[] = [...now].filter(([rel, print]) => built.get(rel) !== print)
        .map(([rel]) => ({ path: rel, change: built.has(rel) ? 'changed' : 'created' }));
      for (const rel of built.keys()) if (!now.has(rel)) changes.push({ path: rel, change: 'removed' });
      return changes.sort((a, b) => a.path.localeCompare(b.path));
    },
    asAgent: (command) => asAgent(journal.scratch, command),
    toolCalls: () => agentToolCalls(),
    worldBuilt() {
      built = workspaceFiles();
    },
    async fiveMinutesPass() {
      await call('POST', '/__test/five-minutes-pass');
    },
    async daysPass(n) {
      await call('POST', '/__test/days-pass', { days: n });
      passedMs += n * 24 * 60 * 60 * 1000;
    },
    recording: async (r) => recording(r),
    async webPages(pages) {
      await call('POST', '/__test/web', { pages });
    },
    // The runners' own save (results/kit/run.ts, scenario.ts), into the test Journal's data folder.
    async testRunSaved(r) {
      const saved = { kind: r.outcome, detail: r.detail ?? '', at: r.at ?? now().toISOString(), commit: r.commit };
      if (r.kind === 'app') saveAppOutcome(DATA, r.result, saved);
      else saveAgentOutcome(DATA, r.result, { ...saved, model: r.model, seconds: r.seconds, tokens: r.tokens, scenario: r.scenario });
    },
    async resultsTick() {
      await call('POST', '/__test/results-tick');
    },
    sent: async () => (await call('GET', '/__test/sent')).sent,
    async screen(where, options = {}) {
      screens = true;
      return (await import('./screen')).openScreen(where, options, journal.scratch, now());
    },
    async closeScreen(failed) {
      if (!screens) return 0;
      return (await import('./screen')).closeScreen(failed ? journal.scratch : undefined).catch((error: unknown) => {
        console.error(`results: the screen did not close cleanly: ${error instanceof Error ? error.message : String(error)}`);
        return 0;
      });
    },
    async site(name, state) {
      if (setHost(name, state)) return;
      await setJournalSite(name, state, setSite(name, state));
      await call('POST', '/__test/site-hosts', { hosts: journalSiteHosts(), socket: JOURNAL_SITES_SOCK });
    },
    async homeFile(rel, content, options = {}) {
      const file = path.resolve(SANDBOX, rel);
      if (!file.startsWith(`${SANDBOX}/`)) throw new Error(`homeFile ${rel}: not inside his home`);
      if (content === null) {
        fs.rmSync(file, { force: true });
        return file;
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content, { mode: options.executable ? 0o755 : 0o644 });
      if (options.executable) fs.chmodSync(file, 0o755);
      return file;
    },
    async homeRead(rel) {
      const file = path.resolve(SANDBOX, rel);
      if (!file.startsWith(`${SANDBOX}/`)) throw new Error(`homeRead ${rel}: not inside his home`);
      return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf-8') : null;
    },
    async agentSees(given) {
      const plain = given.replace(/^file:\/\//, '').replace(/^~(?=\/)/, SANDBOX);
      const file = plain.startsWith('/tmp/') ? path.join(journal.scratch, 'agent-tmp', plain.slice(5))
        : path.resolve(path.join(SANDBOX, '.openclaw', 'workspace'), plain);
      if (!file.startsWith(`${SANDBOX}/`) && !file.startsWith(`${path.join(journal.scratch, 'agent-tmp')}/`)) return null;
      return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file) : null;
    },
    async filesHolding(text) {
      const needle = Buffer.from(text);
      const found: string[] = [];
      const walk = (dir: string, shown: (file: string) => string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const file = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name !== 'node_modules' && entry.name !== '.git' && entry.name !== '.next') walk(file, shown);
          } else if (entry.isFile() && fs.statSync(file).size < 64 * 1024 * 1024 && fs.readFileSync(file).includes(needle)) {
            found.push(shown(file));
          }
        }
      };
      walk(SANDBOX, (file) => path.relative(SANDBOX, file));
      const tmp = path.join(journal.scratch, 'agent-tmp');
      if (fs.existsSync(tmp)) walk(tmp, (file) => `/tmp/${path.relative(tmp, file)}`);
      const log = path.join(journal.scratch, 'server.out');
      if (fs.existsSync(log) && fs.readFileSync(log).includes(needle)) found.push('journal.log');
      return found.sort();
    },
    async refused() {
      return refused(path.join(journal.scratch, 'agent')).map((line) => {
        const npm = /^refused npm (.*?) pid=\d+/.exec(line);
        if (npm) return { kind: 'npm' as const, what: npm[1] };
        const exec = /^refused exec (\S+)/.exec(line);
        if (exec) return { kind: 'exec' as const, what: exec[1] };
        const open = /^refused open( for writing)? (.*?) pid=\d+/.exec(line);
        if (open) return { kind: open[1] ? 'write' as const : 'read' as const, what: open[2] };
        const connect = /^refused (\S+) port=(\d+)/.exec(line);
        return { kind: 'connect' as const, what: connect ? `${connect[1]}:${connect[2]}` : line };
      });
    },
    async nodes(given) {
      await call('POST', '/__test/nodes', { nodes: given });
    },
    async openClawAnswers(reply) {
      fs.writeFileSync(path.join(journal.scratch, 'answer.txt'), reply);
    },
    async system(given) {
      await call('POST', '/__test/system', { system: given });
    },
    async disk(given) {
      await call('POST', '/__test/disk', { disk: given });
    },
    tabs,
    openTab,
    closeTab,
    browse,
    drive,
    today: (offsetDays = 0) => localDate(now(), offsetDays),
    now,
  };
}
