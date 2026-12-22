import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSurfaceRef, sameSurface, surfaceActivity, type ChatThreadSummary } from '../src/lib/task-chat';
import { clockWords, dayWords, railStops, stageChip, stepLabel, stepWhen } from '../src/lib/sunrise/job-thread-view';
import type { JobThreadView, ThreadRound, ThreadStep } from '../src/lib/interviews/thread';

// Dec 1 2026, 3 PM in New York.
const NOW = Date.parse('2026-12-01T20:00:00Z');

test('a work surface keeps the step it was sent from, and only a plausible id', () => {
  assert.deepEqual(parseSurfaceRef({ kind: 'work', label: 'Recruiter screen', step: '48ea4f9a-1111-2222-3333-444455556666' }),
    { kind: 'work', label: 'Recruiter screen', step: '48ea4f9a-1111-2222-3333-444455556666' });
  assert.deepEqual(parseSurfaceRef({ kind: 'work', label: 'Work' }), { kind: 'work', label: 'Work' });
  assert.deepEqual(parseSurfaceRef({ kind: 'work', label: 'x', step: 'a b; rm -rf' }), { kind: 'work', label: 'x' });
  assert.deepEqual(parseSurfaceRef({ kind: 'work', label: 'x', step: 42 }), { kind: 'work', label: 'x' });
  // Only a work surface carries a step.
  assert.deepEqual(parseSurfaceRef({ kind: 'file', label: 'Deck', block: 'deck', step: 'abc' }), { kind: 'file', label: 'Deck', block: 'deck' });
});

test('the work of two steps, and of a step and its job, are different surfaces', () => {
  const job = { kind: 'work' as const, label: '' };
  const a = { kind: 'work' as const, label: 'Screen', step: 'a' };
  const b = { kind: 'work' as const, label: 'Round 1', step: 'b' };
  assert.equal(sameSurface(job, { kind: 'work', label: 'Other title' }), true);
  assert.equal(sameSurface(a, { ...a, label: 'renamed' }), true);
  assert.equal(sameSurface(a, b), false);
  assert.equal(sameSurface(a, job), false);
  assert.equal(sameSurface(job, a), false);
  // A chat asked from a step's tab lights that step's tab, not the job's Work tab.
  const thread = { id: 't1', state: 'working', askAbout: a, ask: 'prep me', updatedAt: '2026-12-01T19:00:00Z' } as unknown as ChatThreadSummary;
  assert.equal(surfaceActivity([thread], [job]), null);
  assert.equal(surfaceActivity([thread], [a])?.state, 'working');
});

const round = (id: string, name: string, state: ThreadRound['state'], at?: string, stepTaskId?: string): ThreadRound =>
  ({ id, name, kind: 'screen', state, ...(at ? { at } : {}), ...(stepTaskId ? { stepTaskId } : {}) });
const step = (taskId: string, open: boolean, extra: Partial<ThreadStep> = {}): ThreadStep => ({ taskId, text: 'Prep for Pragmatike intro chat (recruiter - Francesca)', kind: 'interview', open, ...extra });
const thread = (rounds: ThreadRound[], steps: ThreadStep[] = []): Pick<JobThreadView, 'rounds' | 'steps' | 'stageLabel' | 'appliedAt'> =>
  ({ rounds, steps, stageLabel: 'HUD review', appliedAt: '2026-11-23T15:00:00Z' });
const wait = { on: 'Francesca', since: '2026-12-01T14:00:00Z', checkAfter: '2026-12-02T15:17:00Z' };

test('the rail ticks done rounds and lights the first that is not done', () => {
  const stops = railStops(thread([
    round('r1', 'Recruiter screen', 'done', '2026-12-01T13:30:00Z', 's1'),
    round('r2', 'Round 1 meet & greet', 'unscheduled'),
    round('r3', 'Round 2 technical', 'unscheduled'),
  ], [step('s1', false, { completedAt: '2026-12-01T13:50:00Z' })]), wait, NOW);
  assert.deepEqual(stops.map((s) => [s.label, s.note, s.state]), [
    ['Applied', 'Nov 23', 'did'],
    ['Recruiter screen', 'today · task done', 'did'],
    ['Round 1 meet & greet', 'not booked', 'now'],
    ['Round 2 technical', 'not booked', ''],
  ]);
});

test('a captured or unrecorded round counts as done; a booked one is where the job is', () => {
  const stops = railStops(thread([
    round('r1', 'Screen', 'capture', '2026-11-30T15:00:00Z'),
    round('r2', 'OA', 'unrecorded'),
    round('r3', 'Onsite', 'upcoming', '2026-12-04T15:00:00Z'),
  ]), null, NOW);
  assert.deepEqual(stops.slice(1).map((s) => [s.label, s.note, s.state]), [['Screen', 'yesterday', 'did'], ['OA', 'not booked', 'did'], ['Onsite', 'Dec 4', 'now']]);
});

test('a round that passed without a sign it was held is not ticked and says so; the job is there only while nothing came after it', () => {
  const passed = round('r1', 'Screen', 'unconfirmed', '2026-11-30T15:00:00Z');
  const said = (...args: Parameters<typeof railStops>) => railStops(...args).slice(1).map((s) => [s.label, s.note, s.state]);
  assert.deepEqual(said(thread([passed]), null, NOW), [['Screen', 'yesterday · not confirmed', 'now']]);
  assert.deepEqual(said(thread([passed, round('r2', 'Onsite', 'upcoming', '2026-12-04T15:00:00Z')]), null, NOW), [['Screen', 'yesterday · not confirmed', ''], ['Onsite', 'Dec 4', 'now']]);
  assert.deepEqual(said(thread([passed]), wait, NOW).map((s) => s[2]), ['', 'now']);
});

test('when every round is done and the job waits, the wait is the last stop and the one it is at', () => {
  const stops = railStops(thread([round('r1', 'Recruiter screen', 'done', '2026-12-01T13:30:00Z')]), wait, NOW);
  assert.deepEqual(stops.at(-1), { key: 'waiting', label: 'HUD review', note: 'waiting on Francesca', state: 'now' });
  // Not waiting: nothing is lit past the last round.
  assert.equal(railStops(thread([round('r1', 'Recruiter screen', 'done')]), null, NOW).some((s) => s.state === 'now'), false);
});

test('the stage chip says since when it waits and when OpenClaw looks again', () => {
  assert.deepEqual(stageChip('HUD review', wait, NOW), { text: 'HUD review · waiting since today', waits: true, where: 'looks again tomorrow' });
  assert.deepEqual(stageChip('Interviewing', null, NOW), { text: 'Interviewing', waits: false, where: '' });
});

test('a step tab is named by its round, else by its words without brackets', () => {
  const rounds = [{ id: 'r1', name: 'Recruiter screen' }];
  assert.equal(stepLabel({ ...step('s1', true), roundId: 'r1' }, rounds), 'Recruiter screen');
  assert.equal(stepLabel(step('s1', true), rounds), 'Prep for Pragmatike intro chat');
  assert.equal(stepLabel({ text: '[Jobs] Take the HackerRank OA for Acme Corporation Machine Learning', kind: 'assessment' }, []), 'Take the HackerRank OA for Acme Cor…');
});

test('when a step is, in the head of its tab', () => {
  assert.equal(clockWords('08:30'), '8:30 AM');
  assert.equal(clockWords('13:05'), '1:05 PM');
  assert.equal(stepWhen(step('s', true, { dueDate: '2026-12-01', dueTime: '08:30–08:50' }), NOW), 'Today · 8:30 AM–8:50 AM');
  assert.equal(stepWhen(step('s', true, { dueDate: '2026-12-09' }), NOW), 'Dec 9');
  assert.equal(stepWhen(step('s', true), NOW), 'No date');
  assert.equal(stepWhen(step('s', false, { completedAt: '2026-12-01T13:50:00Z' }), NOW), 'Done · today 8:50 AM');
  assert.equal(dayWords(undefined, NOW), '');
});

test('the rail names who a wait is on, not everything said about it', async () => {
  const { partyName } = await import('../src/lib/sunrise/job-thread-view.ts');
  assert.equal(partyName('Francesca Tommolini (francesca@pragmatike.com) and HUD engineering team review of resume and recruiter screen notes'), 'Francesca Tommolini');
  assert.equal(partyName('Francesca'), 'Francesca');
  assert.equal(partyName('the registrar, for the transcript'), 'the registrar');
  assert.equal(partyName('SoCam and the landlord'), 'SoCam');
  assert.match(partyName('The Office of the University Registrar at Rutgers New Brunswick'), /^The Office of the University.{0,2}…$/);
});
