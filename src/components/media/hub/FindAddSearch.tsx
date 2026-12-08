'use client';
import React from 'react';
import { useMediaHub } from './context';

/** A hit from `unwind/search` (shows from TVmaze with an IMDb id, films from IMDb). */
export interface SearchHit {
  id: string;
  kind: 'series' | 'film';
  title: string;
  year?: string;
  poster?: string;
  network?: string;
}

/** Search results for shows and films: "Add to Unwind", or "In Unwind" when it is there. */
export function FindAddSearch({
  hits,
  inUnwind,
  adding,
  onAdd,
}: {
  hits: SearchHit[];
  inUnwind: Set<string>;
  adding?: string;
  onAdd: (h: SearchHit) => void;
}) {
  const { posterOf } = useMediaHub();
  if (!hits.length) return <p className="ln fa-sub">Nothing found.</p>;
  return (
    <ul className="rows fa-sub" aria-label="Shows and films">
      {hits.map((h) => {
        const pic = posterOf(h.id) || h.poster;
        return (
        <li key={h.id} className="fa-row">
          <span className="fa-pic">
            {pic ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="po" src={pic} alt="" loading="lazy" referrerPolicy="no-referrer" />
            ) : (
              <span className="po" />
            )}
          </span>
          <span className="rw">
            <span className="ti t1">{h.title}</span>
            <span className="sub t1">
              {[h.kind === 'film' ? 'Film' : 'TV series', h.year, h.network].filter(Boolean).join(' · ')}
            </span>
          </span>
          {inUnwind.has(h.id) ? (
            <span className="ln">In Unwind</span>
          ) : (
            <button
              type="button"
              className="sec"
              disabled={!!adding}
              aria-label={`Add ${h.title} to Unwind`}
              onClick={() => onAdd(h)}
            >
              {adding === h.id ? 'Adding…' : 'Add to Unwind'}
            </button>
          )}
        </li>
        );
      })}
    </ul>
  );
}
