// Small helpers for the short lines he reads, and for the times the checks compare.

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** "Dec 4", in local time. */
export function day(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "11:35 AM", in local time. */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** A YYYY-MM-DD as local noon (ISO), so day() never shows the day before. */
export function noon(date: string): string {
  return new Date(`${date}T12:00:00`).toISOString();
}

/** The local YYYY-MM-DD `days` after `now` (before it when negative). */
export function localDate(now: Date, days = 0): string {
  return new Date(now.getTime() + days * DAY_MS).toLocaleDateString('en-CA');
}

/** The ISO time `ms` after `iso`. */
export function after(iso: string, ms: number): string {
  return new Date(Date.parse(iso) + ms).toISOString();
}

/** The earliest of some ISO times; the list must not be empty. */
export const oldest = (isos: string[]): string => [...isos].sort()[0];
/** The latest of some ISO times, or undefined when there are none. */
export const latest = (isos: string[]): string | undefined => [...isos].sort().pop();

/** "1,971". */
export function num(n: number): string {
  return n.toLocaleString('en-US');
}

/** "1 task", "1,971 answers", "2 captures wait". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${num(n)} ${n === 1 ? one : many}`;
}

/** Cuts a line to 100 characters, ending in "…" when cut. */
export function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 100 ? `${flat.slice(0, 99).trimEnd()}…` : flat;
}

/** "A", "A and B", "A, B and C". */
export function names(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
