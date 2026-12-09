// Images in his chats with OpenClaw, as he uses them: a message with an image is posted to a chat, the thread keeps
// it, the page gets it back byte for byte, OpenClaw is handed it where it reads images, and the chat still pairs
// that message with OpenClaw's history afterwards. Refused images are refused in the composer's words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { sentMatch, typedTextOf } from '../src/lib/task-chat';
import { imagesNote, withImagesNote, withoutImagesNote } from '../src/lib/chat-images';
import { newFinderChat, readFinderFile, startFinderTurn } from '../src/lib/session-finder';
import { IMAGE_WORDS } from '../src/lib/images/rules';

const TASK = '5b0c7c1e-8f7a-4d0e-9a51-2a3c6f1d9e42';
// A real 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// How OpenClaw finds image paths in a turn's message (src/agents/embedded-agent-runner/run/images.ts, PATH_REGEX_SOURCE
// and LEGACY_ATTACHMENT_MARKER_PATTERN in OpenClaw 2026.10.8): the paths it hands the model as images.
const OPENCLAW_PATH = /(?:^|\s|["'`(])((\.\.?\/|[~/])[^\s"'`()[\]]*\.(?:png|jpg|jpeg|gif|webp|bmp|tiff|tif|heic|heif))/gi;
const OPENCLAW_MARKER = /\[(?:media attached(?:\s+\d+\/\d+)?:|Image:\s*source:)\s*[^\]]+\]/gi;
const pathsOpenClawSees = (message: string) => [...message.replace(OPENCLAW_MARKER, (m) => ' '.repeat(m.length)).matchAll(OPENCLAW_PATH)].map((m) => m[1]);

test('a message with images is stored, served back, handed to OpenClaw, and still paired with its history', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-images-'));
  const state = path.join(dir, 'openclaw-state');
  const before = { data: process.env.BACKEND_DATA_DIR, cli: process.env.OPENCLAW_CLI_PATH, state: process.env.OPENCLAW_STATE_DIR };
  process.env.BACKEND_DATA_DIR = dir;
  process.env.OPENCLAW_STATE_DIR = state;
  const log = path.join(dir, 'turns.jsonl');
  // A stand-in CLI: `agent` keeps the message it was handed and answers after looking at the image with a tool;
  // `chat.history` prints the session as the gateway does, cutting a long message at 8,000 characters.
  const stub = path.join(dir, 'openclaw-stub.js');
  fs.writeFileSync(stub, `
    const fs = require('fs'), path = require('path');
    const args = process.argv.slice(2);
    const file = (key) => path.join(${JSON.stringify(dir)}, 'session-' + key.replace(/[^a-z0-9-]/gi, '_') + '.json');
    const read = (key) => { try { return JSON.parse(fs.readFileSync(file(key), 'utf8')); } catch { return []; } };
    if (args[0] === 'agent') {
      const key = args[args.indexOf('--session-key') + 1], message = args[args.indexOf('--message') + 1];
      fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ key, message }) + '\\n');
      const t = Date.now(), all = read(key);
      all.push({ role: 'user', content: message, timestamp: t },
        { role: 'assistant', content: [{ type: 'text', text: '' }, { type: 'toolCall', id: 'c1', name: 'view_image', arguments: {} }], timestamp: t + 1 },
        { role: 'toolResult', toolCallId: 'c1', content: [{ type: 'text', text: 'a red dot' }], timestamp: t + 2 },
        { role: 'assistant', content: [{ type: 'text', text: 'A red dot.' }], timestamp: t + 3 });
      fs.writeFileSync(file(key), JSON.stringify(all));
      process.stdout.write(JSON.stringify({ status: 'ok', result: { payloads: [{ text: 'A red dot.' }] } }));
    } else if (args[0] === 'gateway' && args[2] === 'chat.history') {
      const { sessionKey } = JSON.parse(args[args.indexOf('--params') + 1]);
      const cut = (m) => typeof m.content === 'string' && m.content.length > 8000 ? { ...m, content: m.content.slice(0, 8000) + '\\n...(truncated)...' } : m;
      const messages = read(sessionKey).map(cut);
      process.stdout.write(JSON.stringify({ sessionKey, messages, hasMore: false, pendingInputs: { items: [], total: 0, queuedCount: 0 } }));
    } else process.exit(1);
  `);
  process.env.OPENCLAW_CLI_PATH = stub;
  try {
    fs.mkdirSync(path.join(dir, 'tasks'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tasks', 'have-to-do.json'), JSON.stringify({ _comment: '', tasks: [{ id: TASK, text: 'Fix the chart colours' }] }));
    const route = await import('../src/app/api/tasks/brief-chat/route');
    const images = await import('../src/app/api/chat-images/[name]/route');
    const { readChatThreads } = await import('../src/app/api/tasks/brief-chat/store');
    const { syncChatThread } = await import('../src/app/api/tasks/brief-chat/sync');
    const { chatViewWithWork } = await import('../src/app/api/tasks/brief-chat/runs');
    const url = 'http://127.0.0.1:3000/api/tasks/brief-chat';
    // As the composer posts it (components/chat-images/ChatImages.tsx postChat).
    const send = (body: object, files: { data: Buffer; type: string }[]) => {
      const form = new FormData();
      form.set('body', JSON.stringify(body));
      for (const f of files) form.append('images', new Blob([new Uint8Array(f.data)], { type: f.type }), 'pasted');
      return route.POST(new NextRequest(url, { method: 'POST', body: form }));
    };
    const serve = (name: string) => images.GET(new NextRequest(`http://127.0.0.1:3000/api/chat-images/${name}`), { params: Promise.resolve({ name }) });
    const turns = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { key: string; message: string }) : []);
    const settle = async (id: string) => { for (let i = 0; i < 200; i++) { const t = readChatThreads(TASK).find((x) => x.id === id)!; if (!t.pendingSince) return t; await new Promise((r) => setTimeout(r, 30)); } throw new Error('never settled'); };

    // ---- Refused: the composer's words, nothing kept, nothing sent.
    const refused = async (files: { data: Buffer; type: string }[], words: string) => {
      const res = await send({ action: 'send', taskId: TASK, text: 'look' }, files);
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, words);
    };
    await refused([{ data: Buffer.alloc(15 * 1024 * 1024 + 1), type: 'image/png' }], IMAGE_WORDS.size);
    await refused([{ data: PNG, type: 'image/bmp' }], IMAGE_WORDS.type);
    await refused([{ data: PNG, type: 'application/pdf' }], IMAGE_WORDS.type);
    await refused(Array.from({ length: 9 }, () => ({ data: PNG, type: 'image/png' })), IMAGE_WORDS.tooMany);
    assert.equal(readChatThreads(TASK).length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'tasks', 'chat-images')) && fs.readdirSync(path.join(dir, 'tasks', 'chat-images')).length > 0, false);
    assert.equal(turns().length, 0);
    // A message is words, images, or both: neither is refused.
    assert.equal((await send({ action: 'send', taskId: TASK, text: '  ' }, [])).status, 400);

    // ---- Words and an image.
    const first = await send({ action: 'send', taskId: TASK, text: 'Which colour is this?' }, [{ data: PNG, type: 'image/png' }]);
    assert.equal(first.status, 200);
    const sentView = (await first.json()).data;
    const thread = await settle(sentView.id);
    const mine = thread.messages[0]!;
    assert.equal(mine.role, 'you');
    assert.equal(mine.text, 'Which colour is this?');
    assert.equal(mine.images?.length, 1);
    const name = mine.images![0]!;
    assert.match(name, /^[0-9a-f]{12}\.png$/);
    assert.deepEqual(sentView.messages[0].images, [name]);          // the page has it at once
    // Served back byte for byte; nothing but a name the store made is served.
    const served = await serve(name);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);
    for (const bad of ['../brief-chats.json', 'abcdef.png', `${name.slice(0, 12)}.svg`, '0123456789ab.png']) assert.equal((await serve(bad)).status, 404);

    // OpenClaw was handed the image under its own media dir, by an absolute path its runner reads as an image, with
    // one sentence pointing at view_image; his words still read back out of what was sent.
    const [turn] = turns();
    const handed = path.join(state, 'media', 'journal-chat', name);
    assert.deepEqual(fs.readFileSync(handed), PNG);
    assert.deepEqual(pathsOpenClawSees(turn!.message), [handed]);
    assert.match(turn!.message, /view_image tool/);
    assert.equal(typedTextOf(turn!.message), 'Which colour is this?');

    // The history (the first turn is long enough to be cut there) is paired with it: nothing comes back twice, and the
    // steps of the turn sit on the answer.
    await syncChatThread(thread, 0);
    let now = readChatThreads(TASK)[0]!;
    assert.deepEqual(now.messages.map((m) => [m.role, m.text, m.images?.length ?? 0, m.from ?? null]), [['you', 'Which colour is this?', 1, null], ['openclaw', 'A red dot.', 0, null]]);
    assert.equal(chatViewWithWork(now).messages[1]!.work?.steps.length, 1);

    // ---- Images and no words, in the same chat.
    const second = await send({ action: 'send', taskId: TASK, text: '', threadId: thread.id }, [{ data: PNG, type: 'image/png' }, { data: PNG, type: 'image/webp' }]);
    assert.equal(second.status, 200);
    await settle(thread.id);
    now = readChatThreads(TASK)[0]!;
    const only = now.messages[2]!;
    assert.equal(only.text, '');
    assert.equal(only.images?.length, 2);
    assert.match(only.images![1]!, /\.webp$/);
    const later = turns()[1]!.message;
    assert.deepEqual(pathsOpenClawSees(later), only.images!.map((n) => path.join(state, 'media', 'journal-chat', n)));
    assert.equal(typedTextOf(later), '');
    await syncChatThread(now, 0);
    now = readChatThreads(TASK)[0]!;
    assert.deepEqual(now.messages.map((m) => [m.role, m.text, m.images?.length ?? 0, m.from ?? null]), [
      ['you', 'Which colour is this?', 1, null], ['openclaw', 'A red dot.', 0, null], ['you', '', 2, null], ['openclaw', 'A red dot.', 0, null],
    ]);
    assert.equal(chatViewWithWork(now).messages[3]!.work?.steps.length, 1);
    // The list says what an images-only message was; after a reload the thread is as stored.
    const listed = (await (await route.GET(new NextRequest(`${url}?id=${TASK}&list=1&thread=${thread.id}`))).json()).data;
    assert.equal(listed.threads[0].ask, '2 images');
    assert.deepEqual(listed.thread.messages[2].images, only.images);
  } finally {
    for (const [key, value] of [['BACKEND_DATA_DIR', before.data], ['OPENCLAW_CLI_PATH', before.cli], ['OPENCLAW_STATE_DIR', before.state]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the note naming the images comes off his words, and a cut-off or images-only turn still pairs with its message', () => {
  const paths = ['/home/x/.openclaw/media/journal-chat/0123456789ab.png'];
  assert.equal(withImagesNote('hi', []), 'hi');
  assert.equal(withoutImagesNote(withImagesNote('hi\n\nthere', paths)), 'hi\n\nthere');
  assert.equal(withoutImagesNote(imagesNote(paths)), '');
  assert.equal(withoutImagesNote('[Adamya has this page open] hi'), '[Adamya has this page open] hi');
  const m = { text: '', images: ['0123456789ab.png'] };
  assert.equal(sentMatch(imagesNote(paths), m), 'exact');
  assert.equal(sentMatch('something else entirely', m), null);
  const long = `Adamya is asking about one of the tasks in the Agentic Journal${'x'.repeat(9000)}`;
  assert.equal(sentMatch(`${long.slice(0, 8000)}\n...(truncated)...`, { text: 'Which colour?', images: ['0123456789ab.png'] }), 'loose');
});

test('Ask OpenClaw in Link a session: a message may be images alone, and Retry sends its images again', () => {
  const now = new Date(Date.UTC(2026, 11, 8, 15));
  const chat = newFinderChat(TASK, now);
  assert.equal(startFinderTurn(chat, '   ', now), null);
  const started = startFinderTurn(chat, '', now, ['0123456789ab.png']);
  assert.deepEqual(started, { first: true, text: '', images: ['0123456789ab.png'] });
  chat.pendingSince = null;
  chat.error = { kind: 'failed', text: 'OpenClaw couldn’t answer.' };
  assert.deepEqual(startFinderTurn(chat, null, now), { first: true, text: '', images: ['0123456789ab.png'] });
  assert.equal(chat.messages.length, 1);
  const back = readFinderFile({ chats: { [TASK]: { ...chat, messages: [...chat.messages, { role: 'you', text: 'x', at: now.toISOString(), images: ['../../etc/passwd', 'fedcba987654.gif'] }] } } })[TASK]!;
  assert.deepEqual(back.messages.map((m) => m.images ?? []), [['0123456789ab.png'], ['fedcba987654.gif']]);
});
