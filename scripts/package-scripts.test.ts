import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Rules about package.json scripts that used to live as prose. Each check is a function over the
// scripts map, run against the real package.json and against a fixture that breaks the rule.

type Scripts = Record<string, string>;

const repository = process.cwd();
const realScripts = (): Scripts =>
  (JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8')) as { scripts: Scripts }).scripts;

/** The Next server and the Mastra server listen on loopback only, on their fixed ports. */
function loopbackProblems(scripts: Scripts): string[] {
  const problems: string[] = [];
  for (const name of ['dev:next', 'start:production:next']) {
    if (!(scripts[name] ?? '').includes('-H 127.0.0.1 -p 3000')) problems.push(`${name} does not bind -H 127.0.0.1 -p 3000`);
  }
  for (const name of ['dev:mastra', 'start:production:mastra']) {
    if (!(scripts[name] ?? '').includes('HOST=127.0.0.1 PORT=4111')) problems.push(`${name} does not set HOST=127.0.0.1 PORT=4111`);
  }
  return problems;
}

/** Dev builds into its own folder, never production's .next. */
function devDistProblems(scripts: Scripts): string[] {
  const match = /(?:^|\s)NEXT_DIST_DIR=(\S+)/.exec(scripts['dev:next'] ?? '');
  if (!match) return ['dev:next does not set NEXT_DIST_DIR'];
  const dir = match[1].replace(/^["']|["']$/g, '').replace(/^\.\//, '').replace(/\/+$/, '');
  return dir === '.next' ? ['dev:next builds into .next, the production folder'] : [];
}

/** Every file under scripts/ that an npm script names exists. Globs are skipped. */
function missingScriptFiles(scripts: Scripts, exists: (relative: string) => boolean): string[] {
  const problems: string[] = [];
  for (const [name, command] of Object.entries(scripts)) {
    for (const match of command.matchAll(/(?:^|[\s"'=])(?:\.\/)?(scripts\/[^\s"';&|]+)/g)) {
      const file = match[1];
      if (file.includes('*')) continue;
      if (!exists(file)) problems.push(`${name} names ${file}, which does not exist`);
    }
  }
  return problems;
}

const existsInRepo = (relative: string) => fs.existsSync(path.join(repository, relative));

test('the app binds loopback only: Next on 127.0.0.1:3000 and Mastra on 127.0.0.1:4111, in dev and production', () => {
  assert.deepEqual(loopbackProblems(realScripts()), []);
  const exposed = {
    ...realScripts(),
    'dev:next': 'next dev -H 0.0.0.0 -p 3000',
    'start:production:mastra': 'cd src/backend/.mastra/output && PORT=4111 node ./index.mjs',
  };
  assert.deepEqual(loopbackProblems(exposed), [
    'dev:next does not bind -H 127.0.0.1 -p 3000',
    'start:production:mastra does not set HOST=127.0.0.1 PORT=4111',
  ]);
});

test('dev never builds into production\'s .next folder', () => {
  assert.deepEqual(devDistProblems(realScripts()), []);
  assert.deepEqual(devDistProblems({ 'dev:next': 'NEXT_DIST_DIR=.next next dev -H 127.0.0.1 -p 3000' }), [
    'dev:next builds into .next, the production folder',
  ]);
  assert.deepEqual(devDistProblems({ 'dev:next': 'next dev -H 127.0.0.1 -p 3000' }), ['dev:next does not set NEXT_DIST_DIR']);
});

test('every npm script that names a file under scripts/ names one that exists', () => {
  assert.deepEqual(missingScriptFiles(realScripts(), existsInRepo), []);
  const stale = {
    'status:local-access': 'bash scripts/check-local-access.sh',
    test: 'node --test --import ./scripts/test-register.mjs scripts/*.test.ts',
  };
  assert.deepEqual(missingScriptFiles(stale, existsInRepo), [
    'status:local-access names scripts/check-local-access.sh, which does not exist',
  ]);
});
