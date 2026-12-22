import type { Task } from '@/lib/types';
import { validateDueTimeRange } from '@/lib/due-time';

// The days and times of steps. They are New York times; stepEndedAt reads them in the server's own zone, which is New York.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** When a step is: a New York day, and its time when it has one. */
export interface StepWhen {
  /** YYYY-MM-DD */
  dueDate: string;
  /** HH:MM */
  dueTimeStart?: string;
  dueTimeEnd?: string;
}

/** What is wrong with a day and time as sent; null when nothing is. */
export function whenProblem(when: StepWhen): string | null {
  // Date.parse takes Feb 31 for Mar 3, so the day has to read back as it was sent.
  const noon = DAY.test(when.dueDate) ? Date.parse(`${when.dueDate}T12:00:00Z`) : NaN;
  if (!Number.isFinite(noon) || new Date(noon).toISOString().slice(0, 10) !== when.dueDate) return `"${when.dueDate}" is not a day.`;
  const range = validateDueTimeRange(when.dueTimeStart, when.dueTimeEnd);
  return range.valid ? null : `${range.error}.`;
}

/** The same day and start time: two steps there are one step. */
export const sameWhen = (a: StepWhen | undefined, b: StepWhen) =>
  !!a && a.dueDate === b.dueDate && (a.dueTimeStart ?? '') === (b.dueTimeStart ?? '');

/** How long a meeting booked without an end is taken to last: most first calls are 30 minutes, technical ones an hour. */
const MEETING_MINUTES = 60;

/**
 * When a step's booked time starts and ends, as instants: a start with no end lasts MEETING_MINUTES, and a day with no
 * time is the whole day. Null without a day.
 */
export function bookedTime(task: Pick<Task, 'dueDate' | 'dueTimeStart' | 'dueTimeEnd'>): { start: Date; end: Date } | null {
  const { dueDate, dueTimeStart, dueTimeEnd } = task;
  if (!dueDate || !DAY.test(dueDate)) return null;
  const start = newYorkInstant(dueDate, dueTimeStart ?? '00:00');
  const end = dueTimeStart && dueTimeEnd ? newYorkInstant(dueDate, dueTimeEnd)
    : new Date(dueTimeStart ? start.getTime() + MEETING_MINUTES * 60_000 : newYorkInstant(dueDate, '23:59').getTime());
  return { start, end };
}

/** When a step ended: the time said, else the end of its time range, else its start; never later than now. */
export function stepEndedAt(task: Pick<Task, 'dueDate' | 'dueTimeStart' | 'dueTimeEnd'>, at: string | undefined, now: Date): Date {
  const told = Date.parse(at ?? '');
  const time = task.dueTimeEnd ?? task.dueTimeStart;
  const due = task.dueDate && time ? new Date(`${task.dueDate}T${time}:00`).getTime() : NaN;
  const ended = Number.isFinite(told) ? told : Number.isFinite(due) ? due : now.getTime();
  return new Date(Math.min(ended, now.getTime()));
}

const NY_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
/** The New York wall clock at an instant, read as if it were UTC. */
function newYorkWall(ms: number): number {
  const part = Object.fromEntries(NY_PARTS.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return Date.UTC(Number(part.year), Number(part.month) - 1, Number(part.day), Number(part.hour) % 24, Number(part.minute), Number(part.second));
}

/** The instant a New York day and time ("2026-12-14", "11:00") names, whatever zone the server runs in. */
export function newYorkInstant(day: string, time: string): Date {
  const wall = Date.parse(`${day}T${time}:00Z`);
  let at = wall - (newYorkWall(wall) - wall);
  at = wall - (newYorkWall(at) - at);   // once more, for a day the clocks change
  return new Date(at);
}

/** An instant as a New York day and time: { day: "2026-12-14", time: "11:00" }; null for no time. */
export function newYorkDayTime(iso: string | undefined): { day: string; time: string } | null {
  const ms = Date.parse(iso ?? '');
  if (!Number.isFinite(ms)) return null;
  const wall = new Date(newYorkWall(ms)).toISOString();
  return { day: wall.slice(0, 10), time: wall.slice(11, 16) };
}

/** "Mon, Dec 14, 11:00 AM–11:30 AM" for a step's day and time; the day alone without a time. */
export function dayAndTime(step: StepWhen): string {
  const clock = (time: string) => newYorkInstant(step.dueDate, time).toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  const day = newYorkInstant(step.dueDate, step.dueTimeStart ?? '12:00').toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  return step.dueTimeStart ? `${day}, ${clock(step.dueTimeStart)}${step.dueTimeEnd ? `–${clock(step.dueTimeEnd)}` : ''}` : day;
}
