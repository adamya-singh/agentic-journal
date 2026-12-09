// End-to-end tests for scripts/code-sessions.ts against the real /api/tasks/sessions route and fake Codex app-server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { DEFAULT_THREAD, startFakeCodex, type FakeCodex } from './code-agents-fake-codex';
import { createClient, normalizeAgent, normalizeHost, parseArgs, runCommand } from './code-sessions';

const TASK = 'c0de0000-0000-4000-8000-00000000cli1';
let fake: FakeCodex;
let dir: string;
let workspace: string;
let projectDir: string;
let route: typeof import('../src/app/api/tasks/sessions/route');
const saved = { ...process.env };

before(async () => {
  fake = await startFakeCodex();
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-cli-')));
  workspace = path.join(dir, 'workspace');
  projectDir = path.join(dir, 'proj-a');
  const registryDir = path.join(dir, 'registry');
  fs.mkdirSync(workspace);
  fs.mkdirSync(projectDir);
  fs.mkdirSync(path.join(dir, 'tasks'));
  fs.mkdirSync(path.join(registryDir, 'hosts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tasks', 'have-to-do.json'), JSON.stringify({ _comment: '', tasks: [{ id: TASK, text: 'Test CLI sessions' }] }));
  fs.writeFileSync(path.join(registryDir, 'registry.json'), JSON.stringify({ hosts: { laptop: {}, mac: { alias: 'macbook' } } }));
  fs.writeFileSync(path.join(registryDir, 'hosts', 'laptop.json'), JSON.stringify({ host: 'laptop', projects: { 'proj-a': { path: projectDir } } }));
  fs.writeFileSync(path.join(registryDir, 'hosts', 'mac.json'), JSON.stringify({ host: 'mac', projects: { 'mac-app': { path: '~/projects/mac-app' } } }));
  Object.assign(process.env, {
    BACKEND_DATA_DIR: dir,
    OPENCLAW_WORKSPACE_DIR: workspace,
    PROJ_REGISTRY_DIR: registryDir,
    PROJ_HOST: 'laptop',
    CODEX_APP_SERVER_SOCKET: fake.socketPath,
    CODEX_APP_SERVER_FALLBACK: 'none',
    CLAUDE_BRIDGE_SOCKET: path.join(dir, 'no-claude-bridge.sock'),
  });
  fake.on('account/read', () => ({ account: { type: 'chatgpt', email: null, planType: 'plus' }, requiresOpenaiAuth: true }));
  fake.on('account/rateLimits/read', () => ({ rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: null }, secondary: { usedPercent: 25, windowDurationMins: 10080, resetsAt: null } } }));
  fake.on('model/list', () => ({ data: [{ id: 'gpt-6.1-sol', model: 'gpt-6.1-sol', displayName: 'GPT 6.1 Sol', description: '', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'medium' }], defaultReasoningEffort: 'medium', isDefault: true }], nextCursor: null }));
  fake.on('thread/start', (p) => ({ thread: DEFAULT_THREAD('th-cli-1', { cwd: p.cwd }), model: 'gpt-6.1-sol' }));
  fake.on('thread/name/set', () => ({}));
  fake.on('thread/resume', (p) => ({ thread: DEFAULT_THREAD(p.threadId, { cwd: projectDir }), model: 'gpt-6.1-sol', approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } }));
  fake.on('thread/turns/list', () => ({
    data: [{
      id: 'turn-cli-1', status: 'completed', error: null, startedAt: 1, completedAt: 2,
      items: [{ type: 'agentMessage', id: 'm1', text: 'Done in proj-a.' }],
    }],
    nextCursor: null,
  }));
  fake.on('turn/start', (p) => {
    const turnId = p.threadId === 'th-cli-1' ? 'turn-cli-1' : 'turn-cli-2';
    setTimeout(() => {
      fake.notify('turn/started', { threadId: p.threadId, turn: { id: turnId, status: 'inProgress', items: [], error: null, startedAt: 1, completedAt: null } });
      fake.notify('item/completed', { threadId: p.threadId, turnId, item: { type: 'agentMessage', id: `msg-${turnId}`, text: 'Done in proj-a.' } });
      fake.notify('turn/completed', { threadId: p.threadId, turn: { id: turnId, status: 'completed', items: [], error: null, startedAt: 1, completedAt: 2 } });
    }, 30);
    return { turn: { id: turnId, items: [], status: 'inProgress', error: null, startedAt: 1, completedAt: null } };
  });
  fake.on('turn/interrupt', () => ({}));
  route = await import('../src/app/api/tasks/sessions/route');
});

after(async () => {
  (await import('../src/lib/code-agents/hub')).resetHub();
  await fake.close();
  process.env = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});

function routeFetch(): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    headers.set('host', new URL(url).host);
    const req = new NextRequest(url, { method: init?.method ?? 'GET', headers, body: init?.body });
    return (init?.method ?? 'GET').toUpperCase() === 'POST' ? route.POST(req) : route.GET(req);
  }) as typeof fetch;
}

test('parseArgs, normalizeAgent, and normalizeHost handle aliases and flags', () => {
  assert.equal(normalizeAgent('claude'), 'claude-code');
  assert.equal(normalizeAgent('codex'), 'codex');
  assert.equal(normalizeHost('pc'), 'wsl');
  assert.equal(normalizeHost('macbook'), 'mac');
  assert.equal(normalizeHost('laptop'), 'laptop');
  const parsed = parseArgs(['start', '--task', 't1', '--agent', 'claude', '--host=mac', '--cwd', '~/p', '--prompt', 'hi', '--wait', '--json']);
  assert.equal(parsed.command, 'start');
  assert.equal(parsed.flags.wait, true);
  assert.equal(parsed.flags.json, true);
  assert.equal(parsed.flags.host, 'mac');
});

test('places, status, start --wait, list, read, and send work through the real route', async () => {
  const client = createClient('http://127.0.0.1:3000', routeFetch());

  const places = await runCommand(parseArgs(['places', '--task', TASK]), client);
  assert.match(places.text, /proj-a/);
  assert.match(places.text, /mac-app/);

  const status = await runCommand(parseArgs(['status', '--task', TASK]), client);
  assert.match(status.text, /codex: ready \(plus\)/);
  assert.match(status.text, /5 hours 12%/);

  const started = await runCommand(
    parseArgs(['start', '--task', TASK, '--agent', 'codex', '--host', 'laptop', '--cwd', projectDir, '--prompt', 'Say hi', '--wait', '--timeout', '5']),
    client,
    { pollMs: 25 },
  );
  assert.match(started.text, /state: idle/);
  assert.match(started.text, /Done in proj-a\./);
  const linkId = (started.data as { started: { id: string; cwd: string } }).started.id;
  assert.equal((started.data as { started: { cwd: string } }).started.cwd, projectDir);

  const listed = await runCommand(parseArgs(['list', '--task', TASK]), client);
  assert.match(listed.text, new RegExp(linkId));

  const read = await runCommand(parseArgs(['read', '--task', TASK, '--session', linkId]), client);
  assert.match(read.text, /Done in proj-a\./);

  const sent = await runCommand(
    parseArgs(['send', '--task', TASK, '--session', linkId, '--prompt', 'Follow up', '--wait', '--timeout', '5']),
    client,
    { pollMs: 25 },
  );
  assert.match(sent.text, /state: idle/);
});
