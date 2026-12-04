'use client';

// What both practice sheets use: the words for dates and scores, the list of score moves, and the sheet as it
// stands before there is a view to show.
import React from 'react';
import { problemUrlFor, type PracticeView, type ScoreChange } from '@/lib/practice/types';
import type { LearnView } from '@/lib/learn/types';
import type { PracticeHandle } from './usePractice';

/** The view as a learning card's, when it is one (its address was /api/learn/<id>). */
export const learnOf = (view: PracticeView): LearnView | null => ('card' in view && 'item' in view ? (view as LearnView) : null);
export const fmt = (score: number) => score.toFixed(1);
export const nameOf = (view: PracticeView, topic: string) => view.topics.find((row) => row.id === topic)?.name ?? topic;
/** A problem's address on the track's site. */
export const problemUrl = (view: PracticeView, slug: string): string => problemUrlFor(view.track.problemUrl, slug);

/** YYYY-MM-DD of an ISO time, on this device's clock. */
export function dayOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const utc = (day: string) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1); };
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 864e5);

/** "today", "yesterday", "3 days ago", "never". */
export function lastWords(last: string | null, today: string): string {
  if (!last) return 'never';
  const days = daysBetween(last, today);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}
/** "Today", "Yesterday", "Dec 2". */
export function dayWords(day: string, today: string): string {
  if (!day) return '';
  const days = daysBetween(day, today);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(utc(day)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
/** "10:14 AM". */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "4 days ago". */
export function ago(iso: string): string {
  const seconds = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 90) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
export const failure = (e: unknown) => (e instanceof Error && e.message ? e.message : 'it did not work');

/** Score moves, one a line: "Hash maps & sets 3.0 → 3.4". */
export function Moves({ view, changes }: { view: PracticeView; changes: ScoreChange[] }) {
  return (
    <ul className="lc-moves" aria-label="Score changes">
      {changes.map((change, i) => (
        <li key={`${change.at}|${change.topic}|${i}`}>
          <span className="nm">{nameOf(view, change.topic)}</span>
          <span>
            {fmt(change.from)} <span aria-hidden="true">→</span><span className="xw-sr"> to </span>{' '}
            <b className={change.to > change.from ? 'up' : change.to < change.from ? 'down' : undefined}>{fmt(change.to)}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A refresh that failed while the last view is still on screen. */
export const Stale = ({ lc }: { lc: PracticeHandle }) => (lc.error ? <p className="lc-stale" role="status">Could not refresh: {lc.error}</p> : null);

/** The sheet before there is a view: opening, or why it did not open. */
export function Waiting({ lc }: { lc: PracticeHandle }) {
  if (!lc.error) return <div className="xw lc"><p className="xw-dim" role="status">Opening…</p></div>;
  return (
    <div className="xw lc">
      <div className="xw-none" role="alert">
        <b>The practice did not load.</b>
        <p>{lc.error}</p>
        <div className="xw-acts"><button type="button" className="xw-b" onClick={lc.reload}>Try again</button></div>
      </div>
    </div>
  );
}
