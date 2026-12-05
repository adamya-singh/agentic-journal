// Where the Claude bridge (bridge/) and the app (src/) meet, read from the source: the app never imports the bridge;
// the bridge imports from the app only what scripts/install-claude-bridge.sh copies to a device with it; the Agent
// SDK is the bridge's own package, not the app's; and Next loads `ws` from node_modules as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
const BRIDGE = path.join(ROOT, 'bridge');

const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

function filesUnder(dir: string, ok: (name: string) => boolean): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesUnder(full, ok);
    return ok(entry.name) ? [full] : [];
  });
}

/** Every module specifier a file names: static imports and re-exports, side-effect imports, import() and require(). */
function specifiers(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  const found: string[] = [];
  for (const re of [/\bfrom\s*['"]([^'"]+)['"]/g, /^\s*import\s*['"]([^'"]+)['"]/gm, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const m of text.matchAll(re)) found.push(m[1]!);
  }
  return found;
}

/** Where a relative or `@/` specifier points, as the app's loaders find it (extension or index optional). */
function resolveSpecifier(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? path.join(SRC, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return base;
}

const inside = (dir: string, file: string) => file === dir || file.startsWith(`${dir}${path.sep}`);

test('no file of the app imports from bridge/', () => {
  const offending: string[] = [];
  for (const file of filesUnder(SRC, (name) => /\.tsx?$/.test(name))) {
    for (const spec of specifiers(file)) {
      const target = resolveSpecifier(file, spec);
      if ((target && inside(BRIDGE, target)) || /^bridge\//.test(spec)) offending.push(`${rel(file)} → ${spec}`);
    }
  }
  assert.deepEqual(offending, []);
});

test('the bridge imports from the app only files scripts/install-claude-bridge.sh copies with it', () => {
  const script = fs.readFileSync(path.join(ROOT, 'scripts', 'install-claude-bridge.sh'), 'utf8');
  const list = /^FILES=\(([^)]*)\)/m.exec(script);
  assert.ok(list, 'the install script lists its files as FILES=(…)');
  const shipped = new Set(list[1]!.split(/\s+/).filter(Boolean));
  assert.ok(shipped.has('bridge/sessions.ts'));

  // The bridge's own files and, in turn, every app file they reach.
  const queue = filesUnder(BRIDGE, (name) => name.endsWith('.ts'));
  const seen = new Set(queue);
  const reached = new Set<string>();
  const outside: string[] = [];
  while (queue.length) {
    const file = queue.shift()!;
    for (const spec of specifiers(file)) {
      const target = resolveSpecifier(file, spec);
      if (!target || inside(BRIDGE, target)) continue;
      if (!inside(SRC, target)) { outside.push(`${rel(file)} → ${spec}`); continue; }
      reached.add(rel(target));
      if (!seen.has(target)) { seen.add(target); queue.push(target); }
    }
  }
  assert.deepEqual(outside, [], 'the bridge reaches past bridge/ and src/');
  assert.ok(reached.size > 0, 'the bridge imports the app’s shapes');
  assert.deepEqual([...reached].filter((file) => !shipped.has(file)).sort(), []);
  for (const file of shipped) if (file.startsWith('src/')) assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} is listed but not there`);
});

test('the Agent SDK is the bridge’s package, never the app’s (its zod 4 peer breaks npm ci on the app)', () => {
  const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const SDK = '@anthropic-ai/claude-agent-sdk';
  assert.equal(app.dependencies?.[SDK], undefined);
  assert.equal(app.devDependencies?.[SDK], undefined);
  const bridge = JSON.parse(fs.readFileSync(path.join(BRIDGE, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
  assert.ok(bridge.dependencies?.[SDK]);
});

test('Next loads ws from node_modules as it is (serverExternalPackages)', async () => {
  const config = (await import('../next.config.ts')).default;
  assert.ok(config.serverExternalPackages?.includes('ws'));
});
