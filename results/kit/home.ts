// The fake home a test Journal runs in: wiped and rebuilt for every Journal. It holds the live skills, the workspace
// files the agent reads, and a copy of this checkout's Journal (code only, an empty data folder, node_modules linked);
// then every production path in it is moved into the fake home and port 3000 becomes the test port.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { assertOwnSandbox, LIVE_HOME, LIVE_SKILLS, LIVE_WORKSPACE, NODE, PORT, SANDBOX } from './place';
import { patchSkills } from './skill-patches';

export { PORT, SANDBOX };
export const JOURNAL = `${SANDBOX}/projects/agentic-journal`;
export const DATA = `${JOURNAL}/src/backend/data`;
export const WORKSPACE = `${SANDBOX}/.openclaw/workspace`;
/**
 * The bot token of the agent's Telegram channel (results/kit/agent.ts): made up, so no message can reach Telegram, and
 * its Bot API is the test Journal's recorder (results/kit/server.ts), which tells the agent's messages by it.
 */
export const AGENT_BOT_TOKEN = '1000000001:results-agent';

export const WORKSPACE_FILES = [
  'AGENTS.md', 'SOUL.md', 'USER.md', 'IDENTITY.md', 'MEMORY.md', 'AGENTIC-JOURNAL-CAPTURE-PRIORITIZE.md',
  'AGENTIC-JOURNAL-CHECK-IN.md', 'AGENTIC-JOURNAL-JOB-POSTINGS-DAILY.md', 'AGENTIC-JOURNAL-MORNING-PICK.md',
  'canvas_to_journal_skill_context.md', 'compass/short-term/compass.md', 'memory/touch-heartbeat.py',
];
const CHECKOUT = path.resolve(import.meta.dirname, '../..');
// Of the suite, only its kit (the test server, OpenClaw's stand-in, the fence): the agent must never read a check,
// a world or a stand-in.
const JOURNAL_PARTS = ['src', 'scripts', 'results/kit', 'package.json', 'tsconfig.json'];
/**
 * What the Journal's own results code reads (the Status page's Results and its tick): the list, the live checks and
 * the To review sources. Copied only for an App check's Journal, which has no agent to read them.
 */
const RESULTS_PARTS = ['results/list.md', 'results/live', 'results/review'];
const NOT_COPIED = /^src\/backend\/(data|node_modules|\.mastra)\/|(^|\/)\.env|\.db(-shm|-wal)?$/;
const LIVE_HOME_RE = LIVE_HOME.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const RELOCATION: [RegExp, string][] = [
  [new RegExp(`${LIVE_HOME_RE}/(?!aj-results-)`, 'g'), `${SANDBOX}/`],
  [/(127\.0\.0\.1|localhost):3000\b/g, `127.0.0.1:${PORT}`],
  // OpenClaw's Chrome (its DevTools port, which the skills' browser helpers attach to) is the slot's test browser.
  [/(127\.0\.0\.1|localhost):18800\b/g, `127.0.0.1:${PORT + 100}`],
  // Where node is not /usr/bin/node (the PC), the programs that name it (#!/usr/bin/node) run the one there is.
  ...(NODE === '/usr/bin/node' ? [] : [[/\/usr\/bin\/node\b/g, NODE] as [RegExp, string]]),
];
const PRODUCTION = new RegExp(`${LIVE_HOME_RE}/(projects|agent-skills|\\.openclaw)/|(127\\.0\\.0\\.1|localhost):3000\\b`);

/** Compiled Python: made by a run, never a source, and it carries the paths of the folder it was compiled in. */
const COMPILED = /(^|\/)__pycache__\/|\.py[co]$/;

/** The files git knows in `repo` under `parts` (tracked, or new and not ignored), compiled Python left out. */
const gitFiles = (repo: string, parts: string[]) =>
  execFileSync('git', ['-C', repo, 'ls-files', '-co', '--exclude-standard', ...parts], { encoding: 'utf-8' })
    .split('\n').filter((rel) => rel && !COMPILED.test(rel) && fs.statSync(path.join(repo, rel), { throwIfNoEntry: false })?.isFile());

function copy(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

/** Every file under `dir`, never through a link (readdir's `recursive` follows them, into node_modules). */
function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(at) : entry.isFile() ? [at] : [];
  });
}

/**
 * A text with every production path moved into the fake home and port 3000 made the test port: what the fake home's
 * files get, and what a message from production (a live cron job's) gets before the agent reads it, so the paths it
 * names are the fake home's copies.
 */
export const relocated = (text: string) => RELOCATION.reduce((t, [from, to]) => t.replace(from, to), text);

function relocate(dir: string): void {
  for (const file of filesUnder(dir)) {
    const bytes = fs.readFileSync(file);
    if (bytes.subarray(0, 8192).includes(0)) continue;
    const text = bytes.toString('utf-8');
    const moved = relocated(text);
    if (moved !== text) fs.writeFileSync(file, moved);
  }
}

/** The first text files under `dirs` that still name a production path or port 3000. */
function leftovers(dirs: string[]): string[] {
  return dirs.flatMap(filesUnder).filter((file) => PRODUCTION.test(fs.readFileSync(file, 'utf-8'))).slice(0, 3);
}

/**
 * The fake home's compass copy made a git repo, as compass.py writes only into one: the skill's own `init`, then its
 * first commit, run on the copy (an explicit --root inside the fake home; the real compass is only ever read).
 */
function initCompass(): void {
  const root = path.join(WORKSPACE, 'compass');
  if (!root.startsWith(`${SANDBOX}/`)) throw new Error(`refusing to make ${root} a git repo`);
  const cli = (...args: string[]) => execFileSync('env', ['-i', 'PATH=/usr/bin:/bin', `HOME=${SANDBOX}`, 'LANG=C.UTF-8',
    'PYTHONDONTWRITEBYTECODE=1', 'python3', `${WORKSPACE}/skills/compass/scripts/compass.py`, '--root', root, '--workspace', WORKSPACE, ...args],
  { cwd: SANDBOX, stdio: 'ignore' });
  cli('init');
  cli('commit', '-m', 'compass(repo): init', '--as', 'openclaw');
}

/** `results`: also copy what the Journal's results code reads (RESULTS_PARTS), for a Journal with no agent. */
export function buildHome({ results = false }: { results?: boolean } = {}): void {
  assertOwnSandbox(SANDBOX);
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  for (const rel of gitFiles(LIVE_SKILLS, ['skills'])) copy(path.join(LIVE_SKILLS, rel), path.join(SANDBOX, 'agent-skills', rel));
  patchSkills(path.join(SANDBOX, 'agent-skills'));
  fs.mkdirSync(path.join(WORKSPACE, 'skills'), { recursive: true });
  // The workspace's skills are links into the skills checkout, as in production.
  for (const name of fs.readdirSync(path.join(LIVE_WORKSPACE, 'skills'))) {
    fs.symlinkSync(path.join(SANDBOX, 'agent-skills', 'skills', name), path.join(WORKSPACE, 'skills', name));
  }
  for (const rel of WORKSPACE_FILES) copy(path.join(LIVE_WORKSPACE, rel), path.join(WORKSPACE, rel));
  // The SWE and MLE resumes the application worker needs before it may start: made-up one-line PDFs, never his.
  const resumes = path.join(WORKSPACE, 'job-applications', 'resumes');
  fs.mkdirSync(resumes, { recursive: true });
  for (const variant of ['SWE', 'MLE']) {
    fs.writeFileSync(path.join(resumes, `Adamya_Singh_Resume_${variant}.pdf`), `%PDF-1.4\n% A made-up ${variant} resume for test Journals.\n%%EOF\n`);
  }
  for (const rel of gitFiles(CHECKOUT, results ? [...JOURNAL_PARTS, ...RESULTS_PARTS] : JOURNAL_PARTS)) {
    if (!NOT_COPIED.test(rel)) copy(path.join(CHECKOUT, rel), path.join(JOURNAL, rel));
  }
  fs.mkdirSync(DATA, { recursive: true });
  fs.symlinkSync(fs.realpathSync(path.join(CHECKOUT, 'node_modules')), path.join(JOURNAL, 'node_modules'));
  // OpenClaw's program where the skills name it (node ~/projects/openclaw/openclaw.mjs ...): the agent's recorder.
  const shim = path.join(SANDBOX, 'projects', 'openclaw', 'openclaw.mjs');
  fs.mkdirSync(path.dirname(shim), { recursive: true });
  fs.writeFileSync(shim, [
    '// OpenClaw where the skills name it, in a fake home: the agent\'s recorder (results/kit/fence/agent-bin/openclaw).',
    "import { spawnSync } from 'node:child_process';",
    `const run = spawnSync(${JSON.stringify(`${JOURNAL}/results/kit/fence/agent-bin/openclaw`)}, process.argv.slice(2), { stdio: 'inherit' });`,
    'process.exit(run.status ?? 1);', '',
  ].join('\n'));
  relocate(SANDBOX);
  initCompass();
  const left = leftovers([path.join(SANDBOX, 'agent-skills'), WORKSPACE, path.join(JOURNAL, 'src'), path.join(JOURNAL, 'scripts')]);
  if (left.length) throw new Error(`a production path is left in the fake home: ${left.join(', ')}`);
}
