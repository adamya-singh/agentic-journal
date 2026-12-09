'use client';
import React from 'react';
import { TIERS, TIER_LABEL } from '@/lib/media/ranking';
import { useMediaHub } from './context';
import type { TitleActions } from './TitleRules';
import type { Tier } from './types';

function Row({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="tp-yr">
      <span className="tp-yl">{label}</span>
      <span className="tp-yv">
        <span className="ln">{value}</span>
        {children}
      </span>
    </div>
  );
}

/** "Yours": Watched, Watchlist, Watching, Favorite, Rank, each only where the old card had it. */
export function TitleYours({
  id,
  a,
  onUnwind,
}: {
  id: string;
  a: TitleActions;
  onUnwind: () => void;
}) {
  const { act, busy, openRanker } = useMediaHub();
  if (!a.watched && !a.watchlist && !a.watching && !a.favorite && !a.rank) return null;
  const tier = async (t: Tier) => {
    if (await act('/ranking', { op: 'tier', id, tier: t }, `Sorted into ${t}: ${TIER_LABEL[t]}.`))
      onUnwind();
  };
  return (
    <section className="s8" aria-labelledby="tp-yours">
      <h3 id="tp-yours" className="lb">
        Yours
      </h3>
      <div>
        {a.watched && (
          <Row label="Watched" value={a.watched.value}>
            {a.watched.seen && (
              <button
                type="button"
                className="tx"
                disabled={busy}
                onClick={async () => {
                  if (
                    await act(
                      '/action',
                      { action: 'seen', id },
                      'Watch queued. It will show as watched after IMDb confirms.',
                    )
                  )
                    openRanker(id);
                }}
              >
                I saw it
              </button>
            )}
          </Row>
        )}
        {a.watchlist && (
          <Row label="Watchlist" value={a.watchlist.value}>
            {a.watchlist.add && (
              <button
                type="button"
                className="tx"
                disabled={busy}
                onClick={() =>
                  void act('/action', { action: 'watchlist', id }, 'Added to the IMDb save queue.')
                }
              >
                Add
              </button>
            )}
          </Row>
        )}
        {a.watching && (
          <Row label="Watching" value={a.watching.on ? 'Yes' : 'No'}>
            <button
              type="button"
              className="tx"
              disabled={busy}
              aria-pressed={a.watching.on}
              onClick={() =>
                void act(
                  '/title/flags',
                  { id, watching: !a.watching!.on },
                  a.watching!.on ? 'No longer watching.' : 'Marked as watching.',
                )
              }
            >
              {a.watching.on ? 'Stop' : 'I am watching it'}
            </button>
          </Row>
        )}
        {a.favorite && (
          <Row label="Favorite" value={a.favorite.on ? 'On' : 'Off'}>
            <button
              type="button"
              className="tx"
              disabled={busy}
              aria-pressed={a.favorite.on}
              onClick={() =>
                void act(
                  '/title/flags',
                  { id, favorite: !a.favorite!.on },
                  a.favorite!.on ? 'No longer a favorite.' : 'Marked as a favorite.',
                )
              }
            >
              {a.favorite.on ? 'Remove' : 'Add'}
            </button>
          </Row>
        )}
        {a.rank && (
          <Row label="Rank" value={a.rank.value}>
            {a.rank.button && (
              <button type="button" className="tx" onClick={() => openRanker(id)}>
                {a.rank.button}
              </button>
            )}
            {a.rank.tiers &&
              TIERS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="tx"
                  disabled={busy}
                  aria-label={`Rank in tier ${t}: ${TIER_LABEL[t]}`}
                  title={TIER_LABEL[t]}
                  onClick={() => void tier(t)}
                >
                  {t}
                </button>
              ))}
          </Row>
        )}
      </div>
    </section>
  );
}
