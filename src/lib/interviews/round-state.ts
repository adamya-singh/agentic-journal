// What shows that a round took place, and what still asks to be written up. Its time passing shows nothing: a round is
// done with something written from it, or once its meeting step is finished. Pure; the page and the server share it.
import type { NoteKind, RoundView } from './types';

/** A round this recent with nothing written from it asks to be written up. */
export const CAPTURE_WINDOW_MS = 3 * 864e5;

const NEW_YORK = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
/** An instant as New York writes it: { day: "2026-12-14", time: "11:00" }. A day alone stays that day. */
export function newYorkWhen(iso: string | undefined): { day: string; time?: string } | null {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return { day: iso };
  const at = Date.parse(iso ?? '');
  if (!Number.isFinite(at)) return null;
  const [day, time] = NEW_YORK.format(new Date(at)).split(', ');
  return { day, time };
}

const BEFORE: ReadonlySet<NoteKind> = new Set<NoteKind>(['job-description', 'prep', 'research']);
/** Whether a note was written from a round that began at `began`: nothing that prepares for it, and not saved before it. */
export function writtenAfter(note: { kind: NoteKind; date: string }, began: string): boolean {
  if (BEFORE.has(note.kind)) return false;
  const start = newYorkWhen(began), saved = newYorkWhen(note.date);
  if (!start || !saved) return true;
  return start.time && saved.time ? Date.parse(note.date) >= Date.parse(began) : saved.day >= start.day;
}

/** A round he can write up now: it is recent and nothing is written from it, whether or not it is known to have been held. */
export const toWriteUp = (round: Pick<RoundView, 'state' | 'at'>, now: number): boolean =>
  round.state === 'capture' || (round.state === 'unconfirmed' && now - Date.parse(round.at ?? '') < CAPTURE_WINDOW_MS);
