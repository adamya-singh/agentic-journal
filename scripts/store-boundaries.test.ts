import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Each sidecar file under tasks/ has one writer, its store: no other module names the file, so nothing else can
// open it and write past the store's lock. A static scan of src/, comments left out.
const srcDir = fileURLToPath(new URL('../src/', import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Modules that name `file` inside a string literal, comment lines and trailing comments left out. */
function modulesNaming(file: string): string[] {
  const literal = new RegExp(`(['"\`])[^'"\`\\n]*\\b${file.replace(/[.]/g, '\\.')}[^'"\`\\n]*\\1`);
  return sources(srcDir)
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
