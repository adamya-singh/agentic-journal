'use client';
import React from 'react';

/** A poster item: one button (picture, title, one fact) that opens the title panel. */
export function UnwindPoster({
  title,
  poster,
  fact,
  onOpen,
}: {
  title: string;
  poster?: string;
  fact?: string;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="it" onClick={onOpen}>
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="po" src={poster} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span className="po" aria-hidden="true" />
      )}
      <span className="uw-tx">
        <span className="ti t1">{title}</span>
        {fact && <span className="sub t1">{fact}</span>}
      </span>
    </button>
  );
}
