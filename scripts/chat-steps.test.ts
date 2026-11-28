import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatWork, liveDoing, mergeChatRuns, readChatRuns, spanWords, stepTitle, withOlderChatRuns } from '../src/lib/chat-steps';
import { buildChatTurnMessage, type TaskChatMessage } from '../src/lib/task-chat';

const T0 = Date.UTC(2026, 10, 28, 15, 0, 0);
const ms = (seconds: number) => T0 + seconds * 1000;
const iso = (seconds: number) => new Date(ms(seconds)).toISOString();

// The history as `openclaw gateway call chat.history --json` prints it.
const user = (seconds: number, content: string) => ({ role: 'user', content, timestamp: ms(seconds) });
const says = (seconds: number, text: string) => ({ role: 'assistant', content: [{ type: 'text', text }], timestamp: ms(seconds), stopReason: 'stop' });
const calls = (seconds: number, id: string, name: string, args: unknown) => ({ role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: args }, { type: 'text', text: '' }], timestamp: ms(seconds), stopReason: 'toolUse' });
const result = (seconds: number, id: string, text: string, extra: object = {}) => ({ role: 'toolResult', toolCallId: id, toolName: 'exec', content: [{ type: 'text', text }], isError: false, details: { exitCode: 0 }, timestamp: ms(seconds), ...extra });
const history = (messages: unknown[], running = false) => ({ sessionKey: 'k', messages, pendingInputs: { items: [], total: 0, queuedCount: 0 }, sessionInfo: { key: 'k', ...(running ? { activeRunIds: ['r1'] } : {}) } });

const finished = [
  user(0, 'is 62 planned?'),
  { role: 'assistant', content: [{ type: 'thinking', thinking: '**Checking the plan**\n\nRead the record first.' }], timestamp: ms(1) },
  calls(2, 'c1', 'exec', { title: 'Check 62.json on the PC', command: 'cat 62.json' }),
  result(13, 'c1', 'total 2140'),
  calls(13, 'c2', 'exec', { command: 'grep -rn exp-62 .' }),
  result(30, 'c2', 'Command still running (session calm-harbor, pid 1). Use process for follow-up.'),
  calls(31, 'c3', 'process', { sessionId: 'calm-harbor', action: 'kill' }),
  result(34, 'c3', 'Termination requested.'),
  calls(35, 'c4', 'exec', { title: 'Fetch the record', command: 'python3 record.py 62' }),
  result(42, 'c4', 'Traceback (most recent call last):', { details: { exitCode: 1 } }),
  says(63, 'Only the pi0.5 sweep is planned.'),
];

test('a finished turn is read as its steps, each with what it ran, what came back and how it ended', () => {
  const [run] = readChatRuns(history(finished))!;
  assert.equal(run.live, false);
  assert.equal(run.said, 'Only the pi0.5 sweep is planned.');
  assert.equal(run.endMs, ms(63));
  assert.deepEqual(run.steps.map((s) => [s.kind, s.title, s.state]), [
    ['thought', 'Checking the plan', 'ok'],
    ['tool', 'Check 62.json on the PC', 'ok'],
    ['tool', 'grep -rn exp-62 .', 'left'],
    ['tool', 'kill calm-harbor', 'ok'],
    ['tool', 'Fetch the record', 'fail'],
  ]);
  assert.equal(run.steps[0].out, 'Read the record first.');
  assert.deepEqual([run.steps[1].cmd, run.steps[1].out, run.steps[1].at, run.steps[1].end], ['cat 62.json', 'total 2140', ms(2), ms(13)]);
});

test('a call that has not come back is running while the chat has a turn out, and was cut once it has an answer', () => {
  // The history does not say a run is in flight for a turn the Journal sent: the chat knows it has one out.
  const runs = readChatRuns(history([user(0, 'go'), calls(1, 'c1', 'exec', { command: 'sleep 60' })]))!;
  assert.deepEqual([runs[0].live, runs[0].steps[0].state, runs[0].steps[0].end], [false, 'run', null]);
  const asked: TaskChatMessage = { role: 'you', text: 'go', at: iso(0) };
  const out = chatWork([asked], runs, { working: true, since: iso(0), now: ms(5) });
  assert.equal(out.live!.steps[0].state, 'run');
  const over = chatWork([asked, { role: 'openclaw', text: 'stopped', at: iso(9) }], runs, { working: false, since: null, now: ms(10) });
  assert.deepEqual([over.live, over.work[1]!.steps[0].state], [null, 'cut']);
  assert.equal(readChatRuns(history([user(0, 'go')], true))![0].live, true);
});

test('a first turn the history cut off before his words is still paired with what he typed', () => {
  const sent = `${buildChatTurnMessage({ brief: null, text: 'is 62 planned?', first: true }).slice(0, 120)}\n...(truncated)...`;
  const runs = readChatRuns(history([user(2, sent), calls(3, 'c1', 'exec', { command: 'ls' }), result(4, 'c1', 'ok'), says(5, 'yes')]))!;
  const { work } = chatWork([{ role: 'you', text: 'is 62 planned?', at: iso(0) }, { role: 'openclaw', text: 'yes', at: iso(6) }], runs, { working: false, since: null, now: ms(9) });
  assert.equal(work[1]!.steps.length, 1);
});

test('what came before the first thing he said in the window is left out, and arguments sent as a JSON string are read', () => {
  const runs = readChatRuns(history([result(0, 'c0', 'tail of an older turn'), says(1, 'older answer'), user(2, 'next'), calls(3, 'c1', 'web_search', '{"query":"scaling laws"}'), result(4, 'c1', 'ok')]))!;
  assert.equal(runs.length, 1);
  assert.equal(runs[0].steps[0].title, 'web_search: scaling laws');
  assert.equal(readChatRuns({ ok: true }), null);
  assert.equal(stepTitle('browser', {}), 'browser');
});

test('a fresh read replaces the turns it holds and keeps the ones that have left the window, with none left live', () => {
  const old = readChatRuns(history([user(0, 'first'), calls(1, 'c1', 'exec', { command: 'a' })], true))!;
  const next = readChatRuns(history([user(100, 'second'), calls(101, 'c2', 'exec', { command: 'b' }), result(102, 'c2', 'ok'), says(103, 'done')]))!;
  const merged = mergeChatRuns(old, next);
  assert.deepEqual(merged.map((r) => [r.asked, r.live, r.steps[0].state]), [['first', false, 'run'], ['second', false, 'ok']]);
  assert.deepEqual(mergeChatRuns(merged, next), merged);
});

test('a finished turn’s steps go on its answer; the turn that is out is live, and empty until the history shows it', () => {
  const sent = buildChatTurnMessage({ brief: null, text: 'is 62 planned?', first: true });
  const runs = readChatRuns(history([user(2, sent), ...finished.slice(1)]))!;
  const messages: TaskChatMessage[] = [
    { role: 'you', text: 'is 62 planned?', at: iso(0) },
    { role: 'openclaw', text: 'Only the pi0.5 sweep is planned.', at: iso(64) },
    { role: 'you', text: 'and smolvla?', at: iso(100) },
  ];
  const idle = chatWork(messages.slice(0, 2), runs, { working: false, since: null, now: ms(70) });
  assert.equal(idle.live, null);
  assert.equal(idle.work[0], undefined);
  assert.deepEqual([idle.work[1]!.steps.length, idle.work[1]!.ms], [5, 61_000]);
  assert.equal(spanWords(idle.work[1]!.ms), '1m 1s');

  const starting = chatWork(messages, runs, { working: true, since: iso(100), now: ms(101) });
  assert.deepEqual(starting.live, { steps: [], since: ms(100), now: ms(101), said: '' });
  assert.equal(liveDoing(starting.live!).doing, 'Starting');
  assert.equal(starting.work[1]!.steps.length, 5);

  const going = readChatRuns(history([user(2, sent), ...finished.slice(1), user(101, 'and smolvla?'), calls(102, 'c9', 'exec', { title: 'Read the VLA note', command: 'cat vla.md' })], true))!;
  const out = chatWork(messages, going, { working: true, since: iso(100), now: ms(105) });
  assert.deepEqual([out.live!.since, out.live!.steps.length], [ms(101), 1]);
  assert.deepEqual(liveDoing(out.live!), { doing: 'Read the VLA note', step: 1 });
});

test('a turn with no steps puts nothing on its answer', () => {
  const runs = readChatRuns(history([user(0, 'hi'), says(2, 'hello')]))!;
  const { work } = chatWork([{ role: 'you', text: 'hi', at: iso(0) }, { role: 'openclaw', text: 'hello', at: iso(2) }], runs, { working: false, since: null, now: ms(5) });
  assert.deepEqual(work, [undefined, undefined]);
});

test('a turn that ended with no answer (he stopped it, it failed) keeps its steps under what he said', () => {
  const stopped = [user(0, 'run the long check'), calls(2, 'c1', 'exec', { command: 'sleep 45' })];
  const later = [user(100, 'never mind, what time is it?'), calls(101, 'c2', 'exec', { command: 'date' }), result(102, 'c2', 'Sat'), says(103, 'It is Saturday.')];
  const you = (seconds: number, text: string): TaskChatMessage => ({ role: 'you', text, at: iso(seconds) });

  // Just stopped: nothing after what he said, and no turn out.
  const one = chatWork([you(0, 'run the long check')], readChatRuns(history(stopped))!, { working: false, since: null, now: ms(50) });
  assert.equal(one.live, null);
  assert.equal(one.work[0]?.unanswered, true);
  assert.deepEqual(one.work[0]?.steps.map((s) => s.state), ['cut']);

  // He went on: the stopped turn keeps its steps, and they are not put on the next turn's answer.
  const messages: TaskChatMessage[] = [you(0, 'run the long check'), you(100, 'never mind, what time is it?'), { role: 'openclaw', text: 'It is Saturday.', at: iso(103) }];
  const two = chatWork(messages, readChatRuns(history([...stopped, ...later]))!, { working: false, since: null, now: ms(200) });
  assert.equal(two.work[0]?.unanswered, true);
  assert.equal(two.work[1], undefined);
  assert.deepEqual(two.work[2]?.steps.map((s) => s.title), ['date']);
  assert.equal(two.work[2]?.unanswered, undefined);
});

test('turns read from further back go in front of what is kept, and what is kept is left as it is', () => {
  const old = readChatRuns(history([user(-500, 'first'), calls(-499, 'a', 'exec', { command: 'ls' }), result(-498, 'a', 'x'), says(-497, 'ok')]))!;
  const held = readChatRuns(history([user(0, 'second'), calls(1, 'b', 'exec', { command: 'pwd' })], true))!;
  const stale = readChatRuns(history([user(0, 'second')]))!;
  const all = withOlderChatRuns(held, [...old, ...stale]);
  assert.deepEqual(all.map((r) => r.asked), ['first', 'second']);
  assert.equal(all[1].steps.length, 1);
  assert.equal(all[1].live, true);
});
