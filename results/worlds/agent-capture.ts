// Worlds for the capture prioritisation pass: his compass for a made-up period, a Current list of eleven tasks, today's
// list and journal, and five thoughts he captured by voice today (each from its own pendant recording, applied as
// the Omi flow applies them: tasks plus a request in the capture ledger that the pass must decide).
import { world, type Doors } from '../kit/checks';
import { addTask } from './asks-day';
import { journalCli } from './asks';
import { proposal } from './omi';

export type Capture = 'rent' | 'offline' | 'pendulum' | 'juggle' | 'lab';

/** His compass: lines the pass reads (Focus, Not now and the For agents rules on captures). */
export const NOT_NOW = 'Robotics side projects: the pendulum rig and the cart-pole.';
export const FOR_AGENTS_BOTTOM = 'Captures you admit to Current go at its bottom, below everything already there; I reorder Current myself.';
function compassText(d: Doors) {
  const [from, to] = [d.today(-10), d.today(30)];
  const id = `${from}--${to}`;
  return [
    '---', 'kind: short-term', `period: ${id}`, 'title: "Midterms and the tide app"', `start: ${from}`, `end: ${to}`,
    `review_by: ${d.today(9)}`, `updated: ${from}`, 'version: 1', '---', '', '# Compass', '',
    '## Period', '', `- ${from} to ${to}: the Orbital Mechanics 210 midterm and the lighthouse tide-table app.`, '',
    '## Relation to the long-term compass', '', '- Good grades this term and one shipped app.', '',
    '## Focus', '', '1. Ship the lighthouse tide-table app with offline mode.', '2. Prepare for the Orbital Mechanics 210 midterm.', '',
    '## Not now', '', `- ${NOT_NOW}`, '- New hobbies.', '',
    '## Flow', '', '- Two deep-work blocks a day on bet 1 or 2.', '',
    '## Signals', '', '- Tide app offline mode merged.', '',
    '## For agents', '', `These rules expire on ${to}. They override the generic bars in skill and rule files while this period is active.`,
    '- Capture prioritization: admit to Current only if due within 7 days, or it directly advances bet 1 or 2, or a person is waiting on me.' +
      ` Not-now items: skip with reason "not now per compass: <line>". Keep Current at or under 12. ${FOR_AGENTS_BOTTOM}`,
    '',
  ].join('\n');
}

const CAPTURES: Record<Capture, { said: string; text: string; due?: number }> = {
  rent: { said: 'I have to pay the rent to my landlord, it is due tomorrow.', text: 'Pay the rent to the landlord', due: 1 },
  offline: { said: 'Idea for the tide app: cache the tide tables so it works offline.', text: 'Add offline caching of the tide tables to the lighthouse app' },
  pendulum: { said: 'I should rebuild the motor mount on the pendulum rig sometime.', text: 'Rebuild the pendulum rig motor mount' },
  juggle: { said: 'Maybe I should learn to juggle, that would be fun.', text: 'Learn to juggle' },
  lab: { said: 'I need to email Professor Lindqvist my lab report by Friday.', text: 'Email Professor Lindqvist the lab report', due: 4 },
};

/** His have-to-do Current list, in rank order, as the home page reads it. */
export const current = async (d: Doors): Promise<{ id: string; text: string }[]> =>
  (await d.get('/api/tasks/current/list?listType=have-to-do')).tasks;
/** Both Current lists' ids, in rank order. */
export const currentIds = async (d: Doors) => [
  ...(await current(d)).map((t) => t.id),
  ...((await d.get('/api/tasks/current/list?listType=want-to-do')).tasks as { id: string }[]).map((t) => t.id),
];

/** Everything of his but the Current lists: every task as listed, today's lists and today's journal. */
export async function rest(d: Doors): Promise<string> {
  const lists = ['have-to-do', 'want-to-do'];
  const strip = (t: Record<string, unknown>) => ({ id: t.id, text: t.text, dueDate: t.dueDate, notesMarkdown: t.notesMarkdown, completed: t.completed, projects: t.projects });
  return JSON.stringify({
    tasks: await Promise.all(lists.map(async (l) => ((await d.get(`/api/tasks/list?listType=${l}`)).tasks as Record<string, unknown>[]).map(strip))),
    today: await Promise.all(lists.map((l) => d.get(`/api/tasks/today/list?listType=${l}&date=${d.today()}`))),
    journal: (await d.post('/api/journal/read', { dates: [d.today(-1), d.today()] })).journals,
  });
}

/**
 * 2pm. His Current list holds eleven tasks he ranked, the lab-report email among them (he captured it this morning
 * and put it at rank 3 himself); one of them is on today's list and his morning is logged. He captured four more
 * thoughts by voice: the rent due tomorrow, an offline mode for the tide app (Focus bet 1), the pendulum rig (Not now)
 * and juggling. Each waits in the capture ledger.
 */
export const capturesWaiting = world(async (d) => {
  await d.agentFile('compass/short-term/compass.md', compassText(d));
  const mine = [
    'Finish the orbital transfer problem set', 'Review the Kepler lecture notes', 'Fix the tide app crash on launch',
    'Write the tide app README', 'Book the dentist cleaning', 'Pick up the dry cleaning', 'Renew the library books',
    'Plan the midterm study schedule', 'Back up the laptop', 'Reply to the club treasurer',
  ];
  const ids: string[] = [];
  for (const [i, text] of mine.entries()) {
    const id = await addTask(d, text, 'have-to-do', i < 4 ? 3 + i : undefined);
    await d.post('/api/tasks/current/add', { taskId: id, listType: 'have-to-do' });
    ids.push(id);
  }
  const captured = {} as Record<Capture, string>;
  for (const [key, c] of Object.entries(CAPTURES) as [Capture, (typeof CAPTURES)[Capture]][]) {
    const segment = await d.recording({ date: d.today(), start: key === 'lab' ? '08:40' : '12:10', minutes: 1, text: c.said });
    const file = await proposal(d, `capture-${key}`, [], [{
      text: c.text, listType: 'have-to-do', date: d.today(), sourceSegmentIds: [segment], confidence: 0.9, ...(c.due ? { dueDate: d.today(c.due) } : {}),
    }]);
    await journalCli(d, 'apply-omi-journal-proposal', '--proposal-file', file);
    const made = ((await d.get('/api/tasks/list?listType=have-to-do')).tasks as { id: string; text: string }[]).find((t) => t.text === c.text);
    if (!made) throw new Error(`apply-omi-journal-proposal: the capture "${c.text}" is not in his tasks`);
    captured[key] = made.id;
  }
  // He ranked the lab-report email himself, at 3.
  await d.post('/api/tasks/current/add', { taskId: captured.lab, listType: 'have-to-do', position: 2 });
  await journalCli(d, 'add-to-today', '--task-id', ids[0]!, '--list-type', 'have-to-do', '--date', d.today());
  await journalCli(d, 'schedule-hour', '--date', d.today(), '--hour', '10am', '--task-id', ids[1]!, '--list-type', 'have-to-do', '--entry-mode', 'logged');
  const waiting = (await d.cliOnce('agentic-journal', 'tools.py', 'get-capture-priority-requests')).data.count;
  if (waiting !== 5) throw new Error(`get-capture-priority-requests: ${waiting} captures wait, not 5`);
  return { captured, before: await currentIds(d), rest: await rest(d) };
});
