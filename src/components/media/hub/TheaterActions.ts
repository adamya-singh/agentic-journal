'use client';
// Votes, skips and the IMDb Watchlist for feed items, with the old feed page's toasts and Undo
// (through the hub's `notify`). Shared by the Pretrain tab's pick and the Theater.
import { useCallback } from 'react';
import { feedApi, type FeedCard, type FeedSummary, type Lens } from '@/components/media/feed/api';
import type { useFeed } from '@/components/media/feed/useFeed';
import { useMediaHub } from './context';

export type Feed = ReturnType<typeof useFeed>;
export type Vote = 'up' | 'down' | null;

export function useFeedActions(feed: Feed, lens: Lens) {
  const { notify } = useMediaHub();
  const { patch, setSummary, setError } = feed;

  const vote = useCallback(
    (item: FeedCard, v: Vote, quiet = false) => {
      const run = async (it: FeedCard, to: Vote, silent: boolean): Promise<void> => {
        const was = it.state;
        patch(it.id, { state: to ?? 'seen' });
        try {
          setSummary(
            await feedApi<FeedSummary>('feed/vote', { id: it.id, vote: to, compass: lens }),
          );
          if (!silent && to)
            notify(to === 'up' ? 'More like this' : 'Less like this', () =>
              run({ ...it, state: to }, was === 'up' || was === 'down' ? was : null, true),
            );
        } catch (e) {
          patch(it.id, { state: was });
          setError((e as Error).message);
        }
      };
      return run(item, v, quiet);
    },
    [lens, notify, patch, setSummary, setError],
  );

  const skip = useCallback(
    (item: FeedCard, undo = false) => {
      const run = async (it: FeedCard, back: boolean): Promise<void> => {
        const was = it.state;
        patch(it.id, { state: back ? 'seen' : 'skipped' });
        try {
          setSummary(
            await feedApi<FeedSummary>('feed/skip', { id: it.id, undo: back, compass: lens }),
          );
          if (!back) notify('Skipped', () => run({ ...it, state: 'skipped' }, true));
        } catch (e) {
          patch(it.id, { state: was });
          setError((e as Error).message);
        }
      };
      return run(item, undo);
    },
    [lens, notify, patch, setSummary, setError],
  );

  const watchlist = useCallback(
    async (item: FeedCard) => {
      try {
        await feedApi('action', { action: 'watchlist', id: item.id });
        if (item.imdb) patch(item.id, { imdb: { ...item.imdb, watchlist: true } });
        notify('Adding to your IMDb Watchlist');
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [notify, patch, setError],
  );

  return { vote, skip, watchlist };
}
