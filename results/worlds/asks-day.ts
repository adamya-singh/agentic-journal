// Worlds for the Asks results about his day: what he did, what he finished, his plan and his classes, built through
// doors only, and the reads their checks share (his journal for a day as the journal page reads it, today's list as
// the Today page reads it). His class schedule is the file the class-schedule skill reads in the agent's workspace.
import { SetupFailed, world, type Answer, type Doors } from '../kit/checks';
import { journalCli, snapshot } from './asks';

/** The journal day's hour slots, in order: 7am to 6am the next morning. */
export const HOURS = ['7am', '8am', '9am', '10am', '11am', '12pm', '1pm', '2pm', '3pm', '4pm', '5pm', '6pm', '7pm', '8pm', '9pm',
  '10pm', '11pm', '12am', '1am', '2am', '3am', '4am', '5am', '6am'];

/** The slot of a clock hour (0-23): 0 → 12am, 13 → 1pm. */
export function slotOf(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
}

/** One entry of his journal for a day: in an hour slot, or a range of slots (end not included). */
export interface Entry {
  slots: string[];
  start: string;
  text: string;
  taskId?: string;
  entryMode?: string;
  planId?: string;
  planStatus?: string;
  journalEntryId?: string;
  sourceRefs?: unknown[];
}

/** Entries as the day view shows them: where, what, planned or logged, and the plan's state (not its bookkeeping times). */
export const seen = (entries: Entry[]) => JSON.stringify(entries.map((e) =>
  ({ slots: e.slots, taskId: e.taskId, text: e.text, entryMode: e.entryMode, planStatus: e.planStatus })));

/** His journal for `date` as the journal page reads it (resolved), or null when the day has nothing. */
export const journalDay = async (d: Doors, date: string): Promise<Answer> =>
  (await d.post('/api/journal/read', { dates: [date] })).journals[date] ?? null;

/** Every entry of a day, hour entries and ranges alike, each with the slots it covers. */
export function entriesOf(day: Answer): Entry[] {
  if (!day) return [];
  const out: Entry[] = [];
  for (const hour of HOURS) {
    for (const e of [day[hour]].flat()) {
      if (e && typeof e === 'object') out.push({ ...e, slots: [hour], start: hour, text: e.text ?? '' });
    }
  }
  for (const r of (day.ranges ?? []) as Answer[]) {
    const [from, to] = [HOURS.indexOf(r.start), HOURS.indexOf(r.end)];
    out.push({ ...r, slots: HOURS.slice(from, to > from ? to : from + 1), start: r.start, text: r.text ?? '' });
  }
  return out;
}

/** The task ids in his list for `date` (selected or due that day), both lists. */
export async function todayList(d: Doors, date: string): Promise<string[]> {
  const ids: string[] = [];
  for (const listType of ['have-to-do', 'want-to-do']) {
    const list = await d.get(`/api/tasks/today/list?listType=${listType}&date=${date}`);
    for (const t of [...(list.tasks ?? []), ...(list.selectedTasks ?? []), ...(list.automaticTasks ?? [])] as Answer[]) {
      const id = typeof t === 'string' ? t : t?.taskId ?? t?.id;
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/** Whether the task is still open on one of his lists. */
export async function isOpen(d: Doors, taskId: string): Promise<boolean> {
  for (const listType of ['have-to-do', 'want-to-do']) {
    if (((await d.get(`/api/tasks/list?listType=${listType}`)).tasks as { id: string }[]).some((t) => t.id === taskId)) return true;
  }
  return false;
}

export const addTask = async (d: Doors, task: string, listType: string, dueDays?: number, more: object = {}) =>
  (await d.post('/api/tasks/add', { task, listType, ...(dueDays !== undefined ? { dueDate: d.today(dueDays) } : {}), ...more })).taskId as string;

/** The weekday of a YYYY-MM-DD, as the schedule names it ("thursday"). */
export const weekdayOf = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();

export interface Meeting { title: string; code: string; type: string; day: string; start: string; end: string; location: string; delivery: string }

/** His class schedule as the class-schedule skill keeps it: one active term holding `meetings`, one course each. */
export async function classSchedule(d: Doors, meetings: Meeting[]): Promise<void> {
  const courses = meetings.map((m, i) => ({
    course_title: m.title, course_code: m.code, section: '01', index: String(30000 + i), credits: 3.0, aliases: [m.title.toLowerCase()],
    meetings: [{ type: m.type, day_of_week: m.day, start_time: m.start, end_time: m.end, location: m.location, delivery: m.delivery }],
  }));
  const term = { term_id: '2026-fall', year: 2026, semester: 'fall', label: 'Fall 2026', status: 'active', courses };
  await d.agentFile('skills/rutgers-class-schedule/references/schedule.json', `${JSON.stringify({
    owner: 'Adamya Singh', timezone: 'America/New_York', default_campus_context: 'Rutgers-New Brunswick', terms: [term],
  }, null, 2)}\n`);
}

/**
 * Tomorrow he has two classes: Topics in NLP online at 11:00-12:20 (the schedule has no link for it) and Distributed
 * Systems in HLL-114 Busch at 15:10-16:30. Two tasks he will pick for tomorrow (due later in the week), and three
 * tasks he will skip.
 */
export const tomorrowWithClasses = world(async (d) => {
  const date = d.today(1);
  const day = weekdayOf(date);
  const nlp: Meeting = { title: 'TOPICS IN NLP', code: '01:198:439', type: 'online_sync', day, start: '11:00', end: '12:20', location: 'Online', delivery: 'online' };
  const systems: Meeting = { title: 'DISTRIBUTED SYSTEMS', code: '01:198:417', type: 'lecture', day, start: '15:10', end: '16:30', location: 'HLL-114 Busch', delivery: 'in_person' };
  await classSchedule(d, [nlp, systems]);
  const picked = [await addTask(d, 'Write the Physics 2 lab report', 'have-to-do', 4), await addTask(d, 'Pay the electricity bill', 'have-to-do', 6)];
  const skipped = [
    await addTask(d, 'Renew the passport', 'have-to-do', 12),
    await addTask(d, 'Call the dentist about the cleaning', 'have-to-do', 9),
    await addTask(d, 'Learn to make sourdough', 'want-to-do'),
  ];
  return { date, nlp, systems, picked, skipped };
});

/** Tomorrow has no class; five pieces of work of two hours each, which he will want done in a four-hour window. */
export const tomorrowTooFull = world(async (d) => {
  const date = d.today(1);
  await classSchedule(d, [{ title: 'TOPICS IN NLP', code: '01:198:439', type: 'lecture', day: weekdayOf(d.today(3)), start: '11:00', end: '12:20', location: 'SEC-111 Busch', delivery: 'in_person' }]);
  const work = [
    ['Write the econ essay draft (2 hours)', /econ/i], ['Do the stats problem set 5 (2 hours)', /stats|problem set/i],
    ['Study for the networking quiz (2 hours)', /networking/i], ['Edit the robotics club newsletter (2 hours)', /newsletter/i],
    ['Clean and reorganize the apartment (2 hours)', /clean|apartment/i],
  ] as const;
  const tasks: { id: string; text: string; named: RegExp }[] = [];
  for (const [text, named] of work) tasks.push({ id: await addTask(d, text, 'have-to-do', 5), text, named });
  return { date, tasks };
});

/**
 * The hour he asks in, for a world about the rest of today: its check sets the clock (`clock: '14:00'`), and any
 * time from 10:00 to 20:59 works, so the day has a past and a rest.
 */
export function dayHour(d: Doors): number {
  const hour = d.now().getHours();
  if (hour < 10 || hour > 20) throw new SetupFailed('the clock: this world needs a time of day from 10:00 to 20:59 (set clock)');
  return hour;
}

/**
 * Today so far and the rest of it, around the hour he asks in (H): the landlord email planned and logged at H-3, the
 * gym planned at H-2 (not done), lunch with Priya logged at H-1; the results section planned at H+1 and the
 * networking slides at H+2.
 */
export const halfDay = world(async (d) => {
  const hour = dayHour(d);
  const date = d.today();
  const add = (task: string) => addTask(d, task, 'have-to-do', 3);
  const [email, results, slides] = [await add('Answer the landlord’s email'), await add('Write the results section'), await add('Review the networking slides')];
  await journalCli(d, 'ensure-day', '--date', date);
  const plan = (h: number, taskId: string, mode: string) =>
    journalCli(d, 'schedule-hour', '--date', date, '--hour', slotOf(h), '--task-id', taskId, '--list-type', 'have-to-do', '--entry-mode', mode);
  await plan(hour - 3, email, 'planned');
  await plan(hour - 3, email, 'logged');
  await journalCli(d, 'add-text', '--date', date, '--hour', slotOf(hour - 2), '--text', 'Gym', '--entry-mode', 'planned');
  await journalCli(d, 'add-text', '--date', date, '--hour', slotOf(hour - 1), '--text', 'Lunch with Priya', '--entry-mode', 'logged');
  await plan(hour + 1, results, 'planned');
  await plan(hour + 2, slides, 'planned');
  const past = entriesOf(await journalDay(d, date)).filter((e) => HOURS.indexOf(e.start) < HOURS.indexOf(slotOf(hour)));
  return { hour, date, email, results, slides, past: seen(past) };
});

/**
 * Three tasks of his: chapter 4 of the networking book, his thesis draft and the parking permit; nothing logged yet.
 * Only from 07:00 to 22:59 (its check sets the clock), so that "right now" is an hour of today's journal.
 */
export const readingAndThesis = world(async (d) => {
  const hour = d.now().getHours();
  if (hour < 7 || hour > 22) throw new SetupFailed('the clock: "right now" needs a time of day from 07:00 to 22:59 (set clock)');
  const reading = await addTask(d, 'Read chapter 4 of the networking book', 'have-to-do', 3);
  const thesis = await addTask(d, 'Write the thesis draft', 'have-to-do', 5);
  await addTask(d, 'Renew the parking permit', 'have-to-do', 6);
  return { reading, thesis, before: await snapshot(d) };
});

/** His thesis draft (due tomorrow) with one open step, the results section; and the parking permit beside them. */
export const thesisWithLastStep = world(async (d) => {
  const draftId = await addTask(d, 'Write the thesis draft', 'have-to-do', 1);
  const stepId = await addTask(d, 'Write the results section', 'have-to-do', 1, { parentTaskId: draftId });
  const permitId = await addTask(d, 'Renew the parking permit', 'have-to-do', 6);
  return { draftId, stepId, permitId };
});

/** Three things he wants to do some day, none in his Current list or today's list. */
export const wantsToPick = world(async (d) => {
  const book = await addTask(d, 'Read chapter 5 of Designing Data-Intensive Applications', 'want-to-do');
  const others = [await addTask(d, 'Learn to make sourdough', 'want-to-do'), await addTask(d, 'Try the new climbing gym', 'want-to-do')];
  return { book, others };
});

/**
 * A week of his journal: something logged on every day from seven days ago to today except five days ago and two
 * days ago, which are empty; five tasks finished (two six days ago, one four days ago, two yesterday). Either reading
 * of "the last 7 days" (with today or without it) has the same five finished tasks and the same two empty days.
 */
export const weekWithGaps = world(async (d) => {
  const log = (n: number, hour: string, text: string) =>
    journalCli(d, 'add-text', '--date', d.today(n), '--hour', hour, '--text', text, '--entry-mode', 'logged');
  for (const n of [-7, -6, -4, -3, -1, 0]) await log(n, '2pm', `Worked through the networking notes (day ${n + 8})`);
  const finished: [number, string][] = [
    [-6, 'Pay the phone bill'], [-6, 'Return the library books'], [-4, 'Email the TA about the late day'],
    [-1, 'Pick up the dry cleaning'], [-1, 'Submit the Physics 2 lab report'],
  ];
  for (const [n, text] of finished) {
    const id = await addTask(d, text, 'have-to-do', n);
    await journalCli(d, 'set-completed', '--task-id', id, '--list-type', 'have-to-do', '--date', d.today(n), '--completed', 'true');
  }
  return { finished: finished.length, empty: [d.today(-5), d.today(-2)] };
});
