'use client';
import React from 'react';
import { useMediaHub } from './context';
import type { MediaTitle } from './types';

/**
 * A title's 2:3 picture. An IMDb poster fills the frame; a YouTube thumbnail sits whole inside
 * it over a blurred copy, so videos line up with posters. No poster: the empty placeholder.
 */
export function LibraryPicture({ title }: { title: MediaTitle }) {
  // The hub's resolver: a title missing a poster here may have one in another store.
  const src = useMediaHub().posterOf(title.id) || title.poster;
  if (!src) return <span className="po" aria-hidden="true" />;
  if (title.source === 'youtube')
    return (
      <span className="po lib-vf" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
      </span>
    );
  return (
    // IMDb already supplies resized images; keep the remote source as given.
    // eslint-disable-next-line @next/next/no-img-element
    <img className="po" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
  );
}

/** A poster item: the whole item is one button that opens the title panel. */
export function LibraryPoster({
  title,
  line,
  onOpen,
}: {
  title: MediaTitle;
  line: string;
  onOpen: (id: string) => void;
}) {
  return (
    <button type="button" className="it" onClick={() => onOpen(title.id)}>
      <LibraryPicture title={title} />
      <span className="lib-two">
        <span className="ti t1">{title.title}</span>
        {line && <span className="sub t1">{line}</span>}
      </span>
    </button>
  );
}
