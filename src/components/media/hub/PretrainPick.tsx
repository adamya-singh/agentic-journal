'use client';
// The one pick at the top of the Pretrain tab: picture, title, one meta line, the reasons, actions.
import React from 'react';
import type { FeedCard } from '@/components/media/feed/api';
import { metaLine, pictureOf } from './PretrainBits';
import type { Vote } from './TheaterActions';

export function PretrainPick({
  item,
  onPlay,
  onVote,
  onSkip,
  onWatchlist,
}: {
  item: FeedCard;
  onPlay: () => void;
  onVote: (v: Vote) => void;
  onSkip: () => void;
  onWatchlist: () => void;
}) {
  const { src, poster } = pictureOf(item, true);
  const up = item.state === 'up';
  const film = item.imdb;
  return (
    <section aria-label="Your next watch" className="pt-pick">
      {src && (
        <div className={poster ? 'pt-pic pt-po' : 'pt-pic'}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={poster ? 'po' : 'th'} src={src} alt="" referrerPolicy="no-referrer" />
        </div>
      )}
      <div className="pt-text">
        <h2 className={`${item.title.length < 28 ? 'hx' : 'hs'} pt-clamp`}>{item.title}</h2>
        <p className="pt-meta">{metaLine(item)}</p>
        {(item.why || item.learned) && (
          <dl className="pt-dl">
            {item.why && (
              <>
                <dt className="lb">Compass</dt>
                <dd>{item.why}</dd>
              </>
            )}
            {item.learned && (
              <>
                <dt className="lb">You</dt>
                <dd>{item.learned}</dd>
              </>
            )}
          </dl>
        )}
        <div className="acts">
          <button type="button" className="pri" onClick={onPlay}>
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
            Play
          </button>
          <button
            type="button"
            className="tx"
            aria-pressed={up}
            onClick={() => onVote(up ? null : 'up')}
          >
            {up && (
              <svg
                aria-hidden="true"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
            More like this
          </button>
          <button type="button" className="tx" onClick={() => onVote('down')}>
            Less like this
          </button>
          <button type="button" className="tx" onClick={onSkip}>
            Skip
          </button>
          {film &&
            (film.watchlist ? (
              <span className="ln">On your IMDb Watchlist</span>
            ) : (
              <button type="button" className="tx" onClick={onWatchlist}>
                Watchlist
              </button>
            ))}
          {film && (
            <a
              className="tx"
              href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${item.title} ${film.year || ''} trailer`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Trailer
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
