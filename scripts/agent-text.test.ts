import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// A lint for the prose agents read: the commands and paths it names exist, code does not point at
// docs that are gone, and the prose stays inside a budget. Each check is a pure function, run on
// the real repo and on a fixture that breaks it.

// Only ever lowered. New prose needs a deliberate raise of this number in the same change.
const PROSE_BUDGET_BYTES = 18_000;
const AGENTS_MD_MAX_BYTES = 3000;

type Problem = string;
type TextFile = { path: string; text: string };

const repository = process.cwd();
const SELF = 'scripts/agent-text.test.ts';
const PATH_PREFIXES = ['src/', 'scripts/', 'docs/', 'bridge/', 'ops/', 'systemd/', 'public/'];
// Runtime-only folders that exist on a running machine but are never in git.
const RUNTIME_ONLY_PATHS = ['src/backend/data', 'bridge/node_modules'];
const CODE_ROOTS = ['src/', 'scripts/', 'bridge/', 'systemd/', 'ops/'];
const SKIPPED_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|ico|bmp|svg|lock)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

function listTracked(): string[] | null {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: repository, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\0')
      .filter((file) => file && fs.existsSync(path.join(repository, file)));
  } catch {
    return null;
  }
}

const tracked = listTracked();
const noGit = tracked === null ? 'git is unavailable' : false;
const existsInRepo = (relative: string) => fs.existsSync(path.join(repository, relative));
type Kind = 'file' | 'directory' | null;
const kindInRepo = (relative: string): Kind => {
  const stat = fs.statSync(path.join(repository, relative), { throwIfNoEntry: false });
  return !stat ? null : stat.isDirectory() ? 'directory' : 'file';
};

function readText(relative: string): string | null {
  const full = path.join(repository, relative);
  const stat = fs.statSync(full);
  if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) return null;
  const buffer = fs.readFileSync(full);
  if (buffer.subarray(0, 8192).includes(0)) return null;
  return buffer.toString('utf8');
}

function proseFiles(files: string[]): string[] {
  return files.filter((file) => file.endsWith('.md') && !file.startsWith('src/lib/handwired/') && !file.split('/').includes('node_modules'));
}

const realProse = (): TextFile[] =>
  proseFiles(tracked ?? []).map((file) => ({ path: file, text: fs.readFileSync(path.join(repository, file), 'utf8') }));

/** a. Every `npm run <name>` in the prose names a script in package.json. */
function unknownNpmScripts(files: TextFile[], scripts: Record<string, string>): Problem[] {
  const problems: Problem[] = [];
  for (const file of files) {
    for (const match of file.text.matchAll(/\bnpm run(?:\s+-[\w-]+)*\s+([A-Za-z0-9][\w:.-]*)/g)) {
      const name = match[1].replace(/[.:]+$/, '');
      if (!Object.hasOwn(scripts, name)) problems.push(`${file.path}: npm run ${name} is not a script in package.json`);
    }
  }
  return problems;
}

/** b. Every repo path in backticks or a link target exists. */
function missingProsePaths(files: TextFile[], kind: (relative: string) => Kind): Problem[] {
  const problems: Problem[] = [];
  for (const file of files) {
    const withoutFences = file.text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
    const tokens = [
      ...[...withoutFences.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]),
      ...[...file.text.matchAll(/\]\(([^)\s]+)(?:\s[^)]*)?\)/g)].map((m) => m[1]),
    ];
    for (const raw of tokens) {
      const token = raw.trim().split(/\s+/)[0];
      if (!PATH_PREFIXES.some((prefix) => token.startsWith(prefix))) continue;
      if (/[*<{…]/.test(token)) continue;
      const target = token.replace(/#.*$/, '').replace(/:.*$/, '');
      if (RUNTIME_ONLY_PATHS.some((exempt) => target === exempt || target.startsWith(`${exempt}/`))) continue;
      const found = kind(target);
      if (found === null || (target.endsWith('/') && found !== 'directory')) problems.push(`${file.path}: ${token} does not exist`);
    }
  }
  return problems;
}

/** c. Code never points at a docs/*.md file that is gone. */
function danglingDocPointers(files: TextFile[], exists: (relative: string) => boolean): Problem[] {
  const problems: Problem[] = [];
  for (const file of files) {
    for (const match of file.text.matchAll(/(?<![\w/~.-])(docs\/[\w/.-]+?\.md)(?![\w-])/g)) {
      if (!exists(match[1])) problems.push(`${file.path}: points at ${match[1]}, which does not exist`);
    }
  }
  return problems;
}

/** d. The prose stays inside its budget; AGENTS.md is short and CLAUDE.md only imports it. */
function proseBudgetProblems(files: TextFile[], budget: number): Problem[] {
  const problems: Problem[] = [];
  const total = files.reduce((sum, file) => sum + Buffer.byteLength(file.text, 'utf8'), 0);
  if (total > budget) problems.push(`in-scope markdown is ${total} bytes, over the budget of ${budget}`);
  const agents = files.find((file) => file.path === 'AGENTS.md');
  if (agents && Buffer.byteLength(agents.text, 'utf8') > AGENTS_MD_MAX_BYTES) {
    problems.push(`AGENTS.md is ${Buffer.byteLength(agents.text, 'utf8')} bytes, over ${AGENTS_MD_MAX_BYTES}`);
  }
  const claude = files.find((file) => file.path === 'CLAUDE.md');
  if (claude && claude.text !== '@AGENTS.md\n') problems.push('CLAUDE.md must contain exactly "@AGENTS.md" and a newline');
  return problems;
}

/** e. No secret value from .env appears in a tracked file. Messages never carry the value. */
function leakedSecrets(envText: string, files: TextFile[]): Problem[] {
  const secrets: { name: string; value: string }[] = [];
  for (const line of envText.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const name = match[1];
    let value = match[2].trim();
    const quoted = /^(["'])(.*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '');
    if (/KEY|SECRET|TOKEN|PASSWORD/.test(name.toUpperCase()) && value.length >= 12) secrets.push({ name, value });
  }
  const problems: Problem[] = [];
  for (const file of files) {
    for (const secret of secrets) {
      if (file.text.includes(secret.value)) problems.push(`the value of ${secret.name} appears in ${file.path}`);
    }
  }
  return problems;
}

const report = (problems: Problem[]) => `\n${problems.join('\n')}\n`;

test('every npm run command written in the prose is a script in package.json', { skip: noGit }, () => {
  const scripts = (JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
  const problems = unknownNpmScripts(realProse(), scripts);
  assert.deepEqual(problems, [], report(problems));
});

test('a prose npm run command that names no script is reported', () => {
  const fixture = [{ path: 'README.md', text: 'Run `npm run build`, then npm run -s media list, then `npm run status:local-access`.' }];
  assert.deepEqual(unknownNpmScripts(fixture, { build: 'next build', media: 'node scripts/media.ts' }), [
    'README.md: npm run status:local-access is not a script in package.json',
  ]);
});

test('every repo path the prose names in backticks or a link exists', { skip: noGit }, () => {
  const problems = missingProsePaths(realProse(), kindInRepo);
  assert.deepEqual(problems, [], report(problems));
});

test('a prose path that does not exist is reported, and patterns, placeholders, lines and anchors are handled', () => {
  const fixture = [{
    path: 'docs/fixture.md',
    text: [
      'See `scripts/check-local-access.sh` and [the guide](docs/gone.md#setup).',
      'Fine: `scripts/`, `src/lib/types.ts:12`, [types](src/lib/types.ts "title"), `package.json`.',
      'Skipped: `src/**/*.ts`, `docs/<name>.md`, `src/{a,b}.ts`, `src/lib/…`.',
      '```',
      'node scripts/fenced-missing.ts and `scripts/fenced-missing.ts`',
      '```',
      'Not a directory: `package.json/`, `src/lib/types.ts/`.',
      'Runtime only: `src/backend/data/jobs`, `bridge/node_modules/`, but not `src/backend/database-made-up.ts`.',
    ].join('\n'),
  }];
  assert.deepEqual(missingProsePaths(fixture, kindInRepo), [
    'docs/fixture.md: scripts/check-local-access.sh does not exist',
    'docs/fixture.md: src/lib/types.ts/ does not exist',
    'docs/fixture.md: src/backend/database-made-up.ts does not exist',
    'docs/fixture.md: docs/gone.md#setup does not exist',
  ]);
});

test('code never points at a docs markdown file that does not exist', { skip: noGit }, () => {
  const files = (tracked ?? [])
    .filter((file) => CODE_ROOTS.some((root) => file.startsWith(root)))
    .filter((file) => !file.startsWith('src/lib/handwired/') && file !== SELF && !SKIPPED_EXTENSIONS.test(file))
    .flatMap((file) => {
      const text = readText(file);
      return text === null ? [] : [{ path: file, text }];
    });
  const problems = danglingDocPointers(files, existsInRepo);
  assert.deepEqual(problems, [], report(problems));
});

test('a code comment pointing at a missing doc is reported, and longer absolute or home paths are left alone', () => {
  const fixture = [{
    path: 'src/lib/fixture.ts',
    text: [
      '// See docs/gone.md for the design, and docs/compass.md.',
      '// Not ours: /srv/app/docs/gone.md, ~/docs/gone.md, ./docs/gone.md, my-docs/gone.md, olddocs/gone.md.',
    ].join('\n'),
  }];
  const exists = (relative: string) => relative === 'docs/compass.md';
  assert.deepEqual(danglingDocPointers(fixture, exists), ['src/lib/fixture.ts: points at docs/gone.md, which does not exist']);
});

test('the prose stays inside its byte budget, AGENTS.md stays short and CLAUDE.md only imports it', { skip: noGit }, () => {
  const problems = proseBudgetProblems(realProse(), PROSE_BUDGET_BYTES);
  assert.deepEqual(problems, [], report(problems));
});

test('prose over budget, a long AGENTS.md and a CLAUDE.md with more than the import are reported', () => {
  const fixture = [
    { path: 'AGENTS.md', text: 'x'.repeat(AGENTS_MD_MAX_BYTES + 1) },
    { path: 'CLAUDE.md', text: '@AGENTS.md\nAlso read the README.\n' },
  ];
  assert.deepEqual(proseBudgetProblems(fixture, 100), [
    `in-scope markdown is ${AGENTS_MD_MAX_BYTES + 1 + 33} bytes, over the budget of 100`,
    `AGENTS.md is ${AGENTS_MD_MAX_BYTES + 1} bytes, over ${AGENTS_MD_MAX_BYTES}`,
    'CLAUDE.md must contain exactly "@AGENTS.md" and a newline',
  ]);
  assert.deepEqual(proseBudgetProblems([{ path: 'AGENTS.md', text: 'short' }, { path: 'CLAUDE.md', text: '@AGENTS.md\n' }], 100), []);
});

const envPath = path.join(repository, '.env');
const noEnv = !fs.existsSync(envPath) ? 'no .env at the repo root, so there are no secret values to look for' : false;

test('no secret value from .env appears in a tracked file', { skip: noGit || noEnv }, () => {
  const files = (tracked ?? []).flatMap((file) => {
    const text = readText(file);
    return text === null ? [] : [{ path: file, text }];
  });
  const problems = leakedSecrets(fs.readFileSync(envPath, 'utf8'), files);
  assert.deepEqual(problems, [], report(problems));
});

test('a secret value found in a tracked file is reported by name and file, never by value', () => {
  const env = [
    '# fixture',
    'OPENAI_API_KEY=sk-fixture-0123456789',
    'export SESSION_SECRET="quoted-secret-value-42"',
    'DB_PASSWORD=short',
    'PUBLIC_URL=https://example.invalid/long-enough-value',
    'GITHUB_TOKEN=ghp_fixtureTokenValue # a comment',
  ].join('\n');
  const files = [
    { path: 'src/config.ts', text: 'const key = "sk-fixture-0123456789";' },
    { path: 'docs/setup.md', text: 'secret is quoted-secret-value-42, url https://example.invalid/long-enough-value, pw short' },
    { path: 'scripts/ok.ts', text: 'process.env.GITHUB_TOKEN' },
    { path: 'scripts/leak.ts', text: 'ghp_fixtureTokenValue' },
  ];
  const problems = leakedSecrets(env, files);
  assert.deepEqual(problems, [
    'the value of OPENAI_API_KEY appears in src/config.ts',
    'the value of SESSION_SECRET appears in docs/setup.md',
    'the value of GITHUB_TOKEN appears in scripts/leak.ts',
  ]);
  for (const value of ['sk-fixture', '0123456789', 'quoted-secret', 'ghp_fixture']) {
    assert.ok(!problems.join('\n').includes(value), 'a problem must never carry the secret value');
  }
});
