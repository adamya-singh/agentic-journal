import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoPath, sourceFiles } from './source-files.ts';

// Each sidecar file under tasks/ has one writer, its store: no other module names the file, so nothing else can
// open it and write past the store's lock. A static scan of src/, comments left out.
const srcDir = fileURLToPath(new URL('../src/', import.meta.url));

/** The app's modules (git's list of src/: node_modules, build output and symlinks left out), tests left out. */
const sources = (): string[] => sourceFiles('src', ['.ts', '.tsx']).filter((file) => !/\.test\.tsx?$/.test(file)).map(repoPath);

/** Modules that name `file` inside a string literal, comment lines and trailing comments left out. */
function modulesNaming(file: string): string[] {
  const literal = new RegExp(`(['"\`])[^'"\`\\n]*\\b${file.replace(/[.]/g, '\\.')}[^'"\`\\n]*\\1`);
  return sources()
    .filter((source) => readFileSync(source, 'utf8').split('\n').some((raw) => {
      if (/^\s*(?:\/\/|\*|\/\*)/.test(raw)) return false;
      return literal.test(raw.replace(/\s\/\/\s.*$/, ''));
    }))
    .map((source) => path.relative(srcDir, source));
}

test('each single-writer task sidecar is named in exactly one module, its store', () => {
  const stores: Record<string, string> = {
    'brief-agent.json': 'app/api/tasks/brief-agent/store.ts',
    'hook-work.json': 'app/api/tasks/hook-work/store.ts',
    'workspace-tabs.json': 'app/api/tasks/workspace-tabs/store.ts',
    'task-work.json': 'app/api/tasks/work/store.ts',
  };
  for (const [file, store] of Object.entries(stores)) assert.deepEqual(modulesNaming(file), [store], file);
});
