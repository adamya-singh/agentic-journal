'use client';
// Small pieces the Pretrain tab draws for a feed item: its picture, its meta line, its reason.
import React from 'react';
import { shortDate, type FeedCard } from '@/components/media/feed/api';
import { typeWords } from './posters';

/** "1 h 6 min", "14 min", "45 s". */
export function lengthText(sec?: number): string {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  if (m) return `${m} min`;
  return `${Math.round(sec)} s`;
}

/** One meta line: creator · length for a video, the source's own facts otherwise. */
export function metaLine(item: FeedCard): string {
  if (item.youtube) {
    const y = item.youtube;
    const seen =
      y.inHistory && y.watchedDay
        ? y.progress !== undefined && y.progress < 0.9
          ? `${Math.round(y.progress * 100)}% watched ${shortDate(y.watchedDay)}`
          : `watched ${shortDate(y.watchedDay)}`
        : '';
    return [item.creator.name, lengthText(y.durationSec) || (y.short ? 'Short' : ''), seen]
      .filter(Boolean)
      .join(' · ');
  }
  if (item.x)
    return [
      item.x.author.name || item.creator.name,
      item.x.author.username && `@${item.x.author.username}`,
      item.publishedAt && shortDate(item.publishedAt),
    ]
      .filter(Boolean)
      .join(' · ');
  if (item.imdb)
    return [
      typeWords(item.imdb.type) || 'Film',
      item.imdb.year,
      item.imdb.imdbRating && `IMDb ${item.imdb.imdbRating}`,
      item.imdb.genres.slice(0, 3).join(', '),
    ]
      .filter(Boolean)
      .join(' · ');
  return item.creator.name;
}

/** The second line of an item: its compass reason, else its tags. */
export function reasonLine(item: FeedCard): string {
  return item.why || item.tags.join(' · ');
}

/** The picture URL for an item, and whether it is a 2:3 poster. */
export function pictureOf(item: FeedCard, large = false): { src?: string; poster: boolean } {
  if (item.youtube)
    return {
      src: large
        ? item.youtube.thumbnail
        : item.youtube.thumbnail.replace('hqdefault', 'mqdefault'),
      poster: false,
    };
  if (item.imdb) return { src: item.imdb.poster, poster: true };
  if (item.x) {
    const m = item.x.media;
    const src =
      m.find((p) => p.preview)?.preview ||
      m.find((p) => p.url)?.url ||
      item.x.links.find((l) => l.image)?.image;
    return { src, poster: false };
  }
  return { poster: false };
}

/**
 * A 16:9 picture for the grid. A film's poster is cropped from the top; a post without a picture
 * shows the start of its text.
 */
export function GridPicture({ item }: { item: FeedCard }) {
  const { src, poster } = pictureOf(item);
  if (src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className={poster ? 'th pt-top' : 'th'}
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
      />
    );
  return (
    <span className="th pt-txt" aria-hidden="true">
      {item.x?.text || item.title}
    </span>
  );
}
