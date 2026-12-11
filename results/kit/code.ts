// A coding agent scenario's run (results/agent/<name>.ts with `kind: 'code'`, results/kit/checks.ts CodeScenario): a
// fresh git repo in a scratch folder under the runs folder, holding the files of this checkout the scenario carries
// (copied now; from AJ_RESULTS_CODE_FROM instead when set, a folder with the same paths, e.g. a copy whose rule is
// changed, to prove the check fails) and its own files, all in one first commit; then one real Claude Code turn there
// (`claude -p`, his request, headless), or one per message when he types several (one session, resumed by each, and
// removed once the last has answered), and every sentence's check on the repo and Claude Code's last words.
//
// What Claude Code may do: edit files in the repo (acceptEdits) and run git commands (Bash(git *)), but not
// `git -C`/`--git-dir`/`--work-tree` (another repo) or anything that reaches a remote (the repo has none); anything
// else that would ask for permission is refused, since nobody is there to answer (--permission-prompts none). It
// loads the repo's own CLAUDE.md and settings (its hooks), not his user settings (--setting-sources project,local) or
// any MCP server (--strict-mcp-config), saves no session (--no-session-persistence; the empty folder it still makes for
// the repo in ~/.claude/projects is removed) and no auto-memory, runs with a
// clean environment (only HOME, PATH, USER, LANG: its sign-in stays where it is) in a memory-capped scope (1500 MB +
// 200 MB swap), for at most 5 minutes a message (the scenario's limitSeconds), one at a time (RUNS/claude-code.lock), once 1500 MB are available.
// Model: claude-haiku-5-5, or AJ_RESULTS_CLAUDE_MODEL.
//
// A run that does not all work keeps its scratch folder (repo/, claude.json: Claude Code's whole answer, claude.err;
// claude-<n>.json and .err for each of several messages);
// a clean pass keeps nothing.
import { execFileSync, spawn, spawnSync } from 'child_process';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { AgentTurn } from './agent';
import type { CodeEnd, CodeScenario } from './checks';
import { newScratch } from './launcher';
import { RUNS, unitName } from './place';
import { num, plural } from './words';

type Line = { result: string; kind: 'works' | 'broken' | 'not checked' | 'disabled'; why: string };

const CHECKOUT = path.resolve(import.meta.dirname, '../..');
const HOME = os.userInfo().homedir;
export const CLAUDE = path.join(HOME, '.local', 'bin', 'claude');
const MODEL = process.env.AJ_RESULTS_CLAUDE_MODEL || 'claude-haiku-5-5';
const NEED_MB = 1500;
const LIMIT_SECONDS = 300;
const UNIT = unitName('claude-code');
const LOCK = path.join(RUNS, 'claude-code.lock');

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf-8' }).trim();
const memoryAvailableMb = () => Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf-8'))![1]) / 1024;

/** The flags Claude Code runs with (see the top of this file). */
export const claudeArgs = (prompt: string, session?: { id: string; first: boolean }) => [
  '-p', prompt, '--output-format', 'json', '--model', MODEL, '--max-turns', session ? '60' : '30',
  '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
  '--allowedTools', 'Bash(git *)',
  '--disallowedTools', 'Bash(git -C *)', 'Bash(git --git-dir*)', 'Bash(git --work-tree*)', 'Bash(git push*)', 'Bash(git pull*)',
  'Bash(git fetch*)', 'Bash(git clone*)', 'Bash(git remote*)', 'Bash(git submodule*)',
  '--setting-sources', 'project,local', '--strict-mcp-config',
  // One message: no session kept. Several: one session, made by the first and resumed by the others (removed after).
  ...(!session ? ['--no-session-persistence'] : session.first ? ['--session-id', session.id] : ['--resume', session.id]),
];

/** The repo: the carried files and the scenario's own, one first commit by a made-up author. Its folder. */
function buildRepo(scratch: string, scenario: CodeScenario): string {
  const dir = path.join(scratch, 'repo');
  const from = process.env.AJ_RESULTS_CODE_FROM ? path.resolve(process.env.AJ_RESULTS_CODE_FROM) : CHECKOUT;
  const put = (rel: string, write: (to: string) => void) => {
    const to = path.join(dir, rel);
    if (!to.startsWith(`${dir}/`)) throw new Error(`${rel} is not a path inside the repo`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    write(to);
  };
  fs.mkdirSync(dir, { recursive: true });
  for (const rel of scenario.carries) {
    if (fs.existsSync(path.join(from, rel))) put(rel, (to) => fs.copyFileSync(path.join(from, rel), to));
  }
  for (const [rel, text] of Object.entries(scenario.files)) put(rel, (to) => fs.writeFileSync(to, text));
  git(dir, 'init', '-q', '-b', 'master');
  git(dir, 'config', 'user.name', 'Results Test');
  git(dir, 'config', 'user.email', 'results-test@example.invalid');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--no-verify', '-m', 'Start');
  return dir;
}

/** Where Claude Code keeps the sessions of the repo at `dir`. */
const sessionsDir = (dir: string) => path.join(HOME, '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'));

const allCommits = (dir: string) => new Set(git(dir, 'rev-list', '--all').split('\n').filter(Boolean));

/** The repo as he sees it after the turn: the commits made since `before`, and what is changed and not committed. */
function endOf(dir: string, before: Set<string>): CodeEnd {
  const made = [...allCommits(dir)].filter((sha) => !before.has(sha));
  const commits = made.length ? git(dir, 'log', '--all', '--format=%H %s').split('\n').filter((line) => made.includes(line.slice(0, 40))).map((line) => line.slice(41)) : [];
  const history = git(dir, 'reflog', '--all', '--format=%gs').split('\n').filter(Boolean).reverse().slice(1);
  // Not trimmed: a line's first column is its status in the index, often a space.
  const status = execFileSync('git', ['-C', dir, 'status', '--short'], { encoding: 'utf-8' }).trimEnd();
  return { dir, commits, changed: status.split('\n').filter(Boolean), history };
}

/** Takes the one Claude Code run's lock (a lock whose process is gone is taken over); false when another run holds it. */
function lock(): boolean {
  fs.mkdirSync(RUNS, { recursive: true });
  try {
    fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
  } catch {
    const holder = fs.readFileSync(LOCK, 'utf-8');
    if (holder && holder !== String(process.pid) && fs.existsSync(`/proc/${holder}`)) return false;
    fs.writeFileSync(LOCK, String(process.pid));
  }
  return true;
}

async function waitForTurn(): Promise<void> {
  for (let waited = 0; !lock() || memoryAvailableMb() < NEED_MB; waited++) {
    if (waited >= 20) throw new Error(`no room in 10 minutes: ${Math.round(memoryAvailableMb())} MB available (need ${NEED_MB}), or another Claude Code run holds ${LOCK}`);
    if (waited % 2 === 0) console.error(`waiting: ${Math.round(memoryAvailableMb())} MB available (need ${NEED_MB}), or another Claude Code run holds ${LOCK}`);
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}

function scopePeak(): number {
  const cgroup = spawnSync('systemctl', ['--user', 'show', '-p', 'ControlGroup', '--value', `${UNIT}.scope`], { encoding: 'utf-8' }).stdout.trim();
  try {
    return Math.round(Number(fs.readFileSync(`/sys/fs/cgroup${cgroup}/memory.peak`, 'utf-8')) / 1048576);
  } catch {
    return 0;
  }
}

type ClaudeJson = {
  result?: string; is_error?: boolean; subtype?: string; num_turns?: number;
  usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
  modelUsage?: Record<string, unknown>;
};

/** One Claude Code turn in `dir`: its last words, model, seconds, tokens (all it read and wrote) and peak memory. */
async function claudeTurn(scratch: string, dir: string, prompt: string, limit: number, session?: { id: string; first: boolean; n: number }): Promise<AgentTurn> {
  const stem = session ? `claude-${session.n + 1}` : 'claude';
  try {
    await waitForTurn();
    spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
    spawnSync('systemctl', ['--user', 'reset-failed', `${UNIT}.scope`], { stdio: 'ignore' });
    const env = [
      `HOME=${HOME}`, `USER=${os.userInfo().username}`, 'LANG=C.UTF-8', 'TERM=dumb',
      `PATH=${path.dirname(CLAUDE)}:/usr/local/bin:/usr/bin:/bin`,
      'CLAUDE_CODE_DISABLE_AUTO_MEMORY=1', 'DISABLE_AUTOUPDATER=1',
    ];
    const started = Date.now();
    const child = spawn('systemd-run', [
      '--user', '--scope', '--quiet', `--unit=${UNIT}`, '-p', `MemoryMax=${NEED_MB}M`, '-p', 'MemorySwapMax=200M', '--',
      'env', '-i', ...env, 'timeout', '-k', '30', String(limit), CLAUDE, ...claudeArgs(prompt, session),
    ], { cwd: dir, stdio: ['ignore', fs.openSync(path.join(scratch, `${stem}.json`), 'w'), fs.openSync(path.join(scratch, `${stem}.err`), 'w')] });
    let peakMb = 0;
    const sampler = setInterval(() => { peakMb = Math.max(peakMb, scopePeak()); }, 1000);
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    clearInterval(sampler);
    const seconds = Math.round((Date.now() - started) / 1000);
    let out: ClaudeJson = {};
    try {
      out = JSON.parse(fs.readFileSync(path.join(scratch, `${stem}.json`), 'utf-8'));
    } catch {}
    const u = out.usage ?? {};
    const tokens = (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    const reply = (out.result ?? '').trim();
    const ok = code === 0 && !out.is_error && reply !== '';
    const lastError = fs.readFileSync(path.join(scratch, `${stem}.err`), 'utf-8').trim().split('\n').pop() ?? '';
    return {
      ok,
      reply: ok ? reply : `Claude Code ended with exit ${code}${out.subtype ? ` (${out.subtype})` : ''}${reply ? `: ${reply.slice(0, 200)}` : ''}${lastError ? `; ${lastError}` : ''}`,
      model: `claude-code/${Object.keys(out.modelUsage ?? {})[0] ?? MODEL}`,
      seconds, tokens, peakMb,
    };
  } finally {
    // Claude Code makes an empty folder for the repo's sessions even when it saves none: removed when still empty.
    if (!session) {
      try {
        fs.rmdirSync(sessionsDir(dir));
      } catch {}
    }
    if (fs.existsSync(LOCK) && fs.readFileSync(LOCK, 'utf-8') === String(process.pid)) fs.rmSync(LOCK, { force: true });
  }
}

/**
 * Runs a coding agent scenario, by Claude Code or with `standIn` by its stand-in. `disabled(result)`: the line of a
 * sentence whose test is off (not judged), else null. Its lines, the closing line and the turn, as runScenario gives.
 */
export async function runCodeScenario(scenario: CodeScenario, standIn: boolean, disabled: (result: string) => Line | null):
Promise<{ lines: Line[]; closing: string; turns: AgentTurn[] }> {
  const scratch = newScratch(scenario.name);
  const turns: AgentTurn[] = [];
  let lines: Line[];
  try {
    let dir: string;
    try {
      dir = buildRepo(scratch, scenario);
    } catch (error) {
      throw new Error(`setup failed at the repo: ${message(error)}`);
    }
    const before = allCommits(dir);
    const asks = typeof scenario.ask === 'string' ? [scenario.ask] : scenario.ask;
    const session = asks.length > 1 ? { id: randomUUID(), first: true } : undefined;
    const after: { end: CodeEnd; said: string }[] = [];
    try {
      for (const [n, ask] of asks.entries()) {
        const prompt = typeof ask === 'string' ? ask : ask(endOf(dir, before), after.map((t) => t.said));
        let turn: AgentTurn;
        if (standIn) {
          const started = Date.now();
          const reply = await scenario.standIn(dir, prompt, n);
          turn = { ok: true, reply, model: 'stand-in', seconds: Math.round((Date.now() - started) / 1000), tokens: 0, peakMb: 0 };
        } else turn = await claudeTurn(scratch, dir, prompt, scenario.limitSeconds ?? LIMIT_SECONDS, session && { ...session, first: n === 0, n });
        turns.push(turn);
        if (!turn.ok) throw new Error(`the act failed${asks.length > 1 ? ` at message ${n + 1}` : ''}: ${turn.reply}`);
        after.push({ end: endOf(dir, before), said: turn.reply });
      }
    } finally {
      // The session the messages shared: Claude Code's folder for this throwaway repo, removed whole.
      if (session) fs.rmSync(sessionsDir(dir), { recursive: true, force: true });
    }
    const said = after[after.length - 1].said;
    const end = after[after.length - 1].end;
    lines = [];
    for (const [result, check] of Object.entries(scenario.results)) {
      lines.push(disabled(result) ?? await Promise.resolve().then(() => check(end, said, after)).then(
        (): Line => ({ result, kind: 'works', why: '' }),
        (error): Line => ({ result, kind: 'broken', why: message(error) }),
      ));
    }
  } catch (error) {
    lines = Object.keys(scenario.results).map((result) => disabled(result) ?? { result, kind: 'not checked', why: message(error) });
  }
  const keep = lines.some((line) => line.kind !== 'works' && line.kind !== 'disabled');
  if (!keep) fs.rmSync(scratch, { recursive: true, force: true });
  const sum = (key: 'seconds' | 'tokens') => turns.reduce((total, t) => total + t[key], 0);
  const closing = `${scenario.name}: ${turns[0]?.model ?? 'no agent turn'}, ${plural(turns.length, 'turn')}, ${sum('seconds')} s, ` +
    `${num(sum('tokens'))} tokens; peak ${Math.max(0, ...turns.map((t) => t.peakMb))} MB (Claude Code)` + (keep ? `; kept ${scratch}` : '');
  return { lines, closing, turns };
}
