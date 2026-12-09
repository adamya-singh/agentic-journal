// A chat turn in a workspace may run for two hours (lib/task-chat.ts's CHAT_TURN_TIMEOUT_MS): he was cut off at ten
// minutes mid-work in the Planned workspace. Each test is what he or OpenClaw gets through the chat route
// (src/app/api/tasks/brief-chat/route.ts), with a stand-in for the `openclaw` CLI that records what it was asked.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { CHAT_MODEL_TIMED_OUT, CHAT_TIMED_OUT } from '../src/lib/task-chat';

let dir: string, route: typeof import('../src/app/api/tasks/brief-chat/route');
const saved = { ...process.env };
// The stand-in CLI: `agent` writes its arguments to calls.jsonl, then answers as the file `mode` says: "ok", "limit"
// (OpenClaw stopped the turn at its --timeout) or "provider" (one model call went over OpenClaw's own limit).
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-turn-limit-'));
  const stub = path.join(dir, 'openclaw-stub.js');
  fs.writeFileSync(stub, `
    const fs = require('fs'), path = require('path');
    const args = process.argv.slice(2), here = ${JSON.stringify(dir)};
    if (args[0] !== 'agent') { process.stdout.write('{}'); process.exit(0); }
    fs.appendFileSync(path.join(here, 'calls.jsonl'), JSON.stringify(args) + '\\n');
    const mode = fs.readFileSync(path.join(here, 'mode'), 'utf8').trim();
    if (mode === 'ok') { process.stdout.write(JSON.stringify({ status: 'ok', result: { payloads: [{ text: 'Done.' }] } })); process.exit(0); }
    process.stdout.write(JSON.stringify({ status: 'timeout', summary: 'aborted', ...(mode === 'provider' ? { timeoutPhase: 'provider' } : {}), result: { payloads: [] } }));
    process.exit(1);
  `);
  Object.assign(process.env, { BACKEND_DATA_DIR: path.join(dir, 'data'), OPENCLAW_CLI_PATH: stub, GPU_QUEUE_DISABLED: '1', GPU_HISTORY_DISABLED: '1' });
  route = await import('../src/app/api/tasks/brief-chat/route');
});
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });

const TASK = 'exp-planned';   // the Planned workspace, where he was cut off
const URL_ = 'http://127.0.0.1:3000/api/tasks/brief-chat';
const send = async (text: string, threadId?: string) => (await (await route.POST(new NextRequest(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'send', taskId: TASK, text, ...(threadId ? { threadId } : {}) }) }))).json()).data as { id: string };
type Thread = { pending: boolean; error: string | null; timedOut?: true; messages: { text: string }[] };
const read = async (id: string) => (await (await route.GET(new NextRequest(`${URL_}?id=${TASK}&list=1&thread=${id}`))).json()).data.thread as Thread;
async function settled(id: string): Promise<Thread> {
  for (let i = 0; i < 200; i++) { const t = await read(id); if (!t.pending) return t; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error('the turn never settled');
}
const calls = () => fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as string[]);
const mode = (m: 'ok' | 'limit' | 'provider') => fs.writeFileSync(path.join(dir, 'mode'), m);

test('a workspace chat turn is given two hours, and OpenClaw is told so', async () => {
  mode('ok');
  const thread = await send('Which planned experiment should run next?');
  assert.deepEqual((await settled(thread.id)).messages.map((m) => m.text), ['Which planned experiment should run next?', 'Done.']);
  const args = calls().at(-1)!;
  // OpenClaw's own limit is ten seconds inside the Journal's two hours.
  assert.equal(args[args.indexOf('--timeout') + 1], String(2 * 60 * 60 - 10));
  const message = args[args.indexOf('--message') + 1]!;
  assert.match(message, /\[This turn may run for up to 2 hours; it is stopped then, and a stopped turn says nothing to him\./);
  assert.doesNotMatch(message, /10 minutes|25 tool calls/);
  // Continue, in the same chat, is given the same two hours.
  await settled((await send('Continue', thread.id)).id);
  const again = calls().at(-1)!;
  assert.deepEqual([again[again.indexOf('--message') + 1], again[again.indexOf('--timeout') + 1]], ['Continue', '7190']);
});

test('a turn stopped at the two-hour limit says so in hours and offers Continue', async () => {
  mode('limit');
  const thread = await settled((await send('Rank every planned experiment.')).id);
  assert.equal(thread.error, CHAT_TIMED_OUT);
  assert.equal(thread.error, 'OpenClaw ran out of time on this turn (2 hours). What it found is kept in this chat: Continue picks it up from there.');
  assert.equal(thread.timedOut, true);
});

test('a turn OpenClaw gave up because one model call took too long is not said to have used the two hours', async () => {
  mode('provider');
  const thread = await settled((await send('Rank them again.')).id);
  assert.equal(thread.error, CHAT_MODEL_TIMED_OUT);
  assert.doesNotMatch(thread.error ?? '', /2 hours/);
  assert.equal(thread.timedOut, true);
});
