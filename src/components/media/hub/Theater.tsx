'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { addedByLabel, ago, type Lens } from '@/components/media/feed/api';
import { SoundContext, togglePlayback } from '@/components/media/feed/Player';
import { TheaterView } from '@/components/media/feed/TheaterView';
import type { useFeed } from '@/components/media/feed/useFeed';
import { CloseIcon } from './CloseIcon';
import { LAYER_CLASS, keepForToast } from './layer';
import { readPrefs, savePrefs } from './PretrainStore';
import { useFeedActions } from './TheaterActions';

export interface TheaterProps {
  open: boolean;
  onClose: () => void;
  lens: Lens;
  feed: ReturnType<typeof useFeed>;
  index: number;
  onIndex: (i: number) => void;
  markSeen?: boolean;
}

const KEYS: [string, string][] = [
  ['J / K', 'next / previous'],
  ['U', 'up'],
  ['D', 'down'],
  ['S', 'skip'],
  ['M', 'sound'],
  ['Space', 'play / pause'],
  ['O', 'open'],
  ['T', 'close'],
  ['?', 'these keys'],
];

/**
 * The player over the whole window, for the Pretrain tab and Unwind's clips. It hosts the feed's
 * TheaterView and owns votes, skips, the Watchlist, sound, autoplay, keys and "seen". Closing it
 * leaves the tab as it was.
 */
export function Theater({ open, onClose, lens, feed, index, onIndex, markSeen }: TheaterProps) {
  const { items, hasMore, loadingMore, loadMore, error, setError } = feed;
  const { vote, skip, watchlist } = useFeedActions(feed, lens);
  const [soundOn, setSoundOn] = useState(false);
  const [autoplay, setAutoplayState] = useState(true);
  const [help, setHelp] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (readPrefs().autoplay === false) setAutoplayState(false);
  }, []);
  const setAutoplay = useCallback((on: boolean) => {
    setAutoplayState(on);
    savePrefs({ autoplay: on });
  }, []);
  const more = useCallback(() => void loadMore(), [loadMore]);

  const at = Math.max(0, Math.min(index, items.length - 1));
  const item = items[at];
  const itemId = item?.id;

  // A queue item counts as seen after a moment on the stage.
  const seen = feed.markSeen;
  useEffect(() => {
    if (!open || !markSeen || !itemId) return;
    const t = setTimeout(() => seen(itemId), 1500);
    return () => clearTimeout(t);
  }, [open, markSeen, itemId, seen]);

  useEffect(() => {
    if (!open) return;
    const step = (dir: 1 | -1) => onIndex(Math.max(0, Math.min(items.length - 1, at + dir)));
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) ||
        t.isContentEditable ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      const k = e.key.toLowerCase();
      if (k === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        step(1);
      } else if (k === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        step(-1);
      } else if (k === 'u' && item) void vote(item, item.state === 'up' ? null : 'up');
      else if (k === 'd' && item) {
        void vote(item, item.state === 'down' ? null : 'down');
        if (item.state !== 'down') setTimeout(() => step(1), 300);
      } else if (k === 's' && item) {
        void skip(item);
        setTimeout(() => step(1), 200);
      } else if (k === 'o' && item) window.open(item.url, '_blank', 'noopener');
      else if (k === 'm') setSoundOn((s) => !s);
      else if (k === 't') onClose();
      else if (e.key === ' ' && item) {
        e.preventDefault();
        togglePlayback();
      } else if (e.key === '?') setHelp((h) => !h);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items.length, at, item, onIndex, onClose, vote, skip]);

  const film = item?.imdb;
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <div className={LAYER_CLASS}>
          <Dialog.Content
            ref={content}
            className="thr"
            aria-modal="true"
            aria-describedby={undefined}
            tabIndex={-1}
            onOpenAutoFocus={(e) => {
              // Focus the stage, not the close button, so Space and Return reach the player keys.
              e.preventDefault();
              content.current?.focus();
            }}
            onInteractOutside={keepForToast}
          >
            <SoundContext.Provider value={{ on: soundOn, set: setSoundOn }}>
              <div className="thr-bar">
                <Dialog.Title className="lb">
                  {lens === 'taste' ? 'Unwind' : 'Pretrain'}
                </Dialog.Title>
                {item && (
                  <span className="ln t1 thr-from" title={new Date(item.addedAt).toLocaleString()}>
                    {addedByLabel(item.addedBy)}
                    {item.addedBy === 'openclaw' ? ` · ${ago(item.addedAt)}` : ''}
                  </span>
                )}
                <span className="thr-acts">
                  {item?.state === 'skipped' && (
                    <button type="button" className="tx" onClick={() => void skip(item, true)}>
                      Put it back in your feed
                    </button>
                  )}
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
                  <button
                    type="button"
                    className="tx thr-keys"
                    aria-expanded={help}
                    onClick={() => setHelp((h) => !h)}
                  >
                    Keys
                  </button>
                  <Dialog.Close className="x thr-x" aria-label="Close the Theater">
                    <CloseIcon />
                  </Dialog.Close>
                </span>
              </div>
              <div className="thr-in">
                {help && (
                  <p className="thr-help">
                    {KEYS.map(([k, v]) => (
                      <span key={k}>
                        <kbd>{k}</kbd> {v}
                      </span>
                    ))}
                  </p>
                )}
                {error && (
                  <p className="oops" role="alert">
                    <span>{error}</span>
                    <button
                      type="button"
                      className="tx"
                      aria-label="Dismiss error"
                      onClick={() => setError('')}
                    >
                      <CloseIcon />
                    </button>
                  </p>
                )}
                {item ? (
                  <TheaterView
                    items={items}
                    index={at}
                    setIndex={onIndex}
                    onVote={(i, v) => void vote(i, v)}
                    onSkip={(i) => void skip(i)}
                    onWatchlist={(i) => void watchlist(i)}
                    autoplay={autoplay}
                    setAutoplay={setAutoplay}
                    hasMore={hasMore}
                    loadingMore={loadingMore}
                    loadMore={more}
                  />
                ) : (
                  <p className="ln">Nothing to play here.</p>
                )}
              </div>
            </SoundContext.Provider>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
