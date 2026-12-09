'use client';
import React from 'react';
import { clock, type FeedCard } from '@/components/media/feed/api';

/** A clip item: one button (thumbnail, title, creator and length) that plays it in the Theater. */
export function UnwindClip({ clip, onPlay }: { clip: FeedCard; onPlay: () => void }) {
  const src = clip.youtube?.thumbnail || clip.x?.media[0]?.preview || clip.x?.author.avatar || '';
  const title = clip.title || clip.x?.text.slice(0, 90) || 'Clip';
  const fact = [clip.creator.name, clock(clip.youtube?.durationSec)].filter(Boolean).join(' · ');
  return (
    <button type="button" className="it" onClick={onPlay}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="th" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span className="th" aria-hidden="true" />
      )}
      <span className="uw-tx">
        <span className="ti t1">{title}</span>
        {fact && <span className="sub t1">{fact}</span>}
      </span>
    </button>
  );
}
