'use client';
import React, { useState } from 'react';
import type { YouTubeSummary } from '@/lib/media/youtube-store';
import { useMediaHub } from './context';

const day = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';

/** "Sources" in How it is tuned: IMDb, its picks, YouTube history, and what he hid. */
export function TunedSources({ youtube }: { youtube?: YouTubeSummary }) {
  const hub = useMediaHub();
  const { data, busy, act, refreshImdb, syncYouTube, imdbSyncing, youtubeSyncing, openSheet } = hub;
  const [hidden, setHidden] = useState(false);
  if (!data) return null;
  const imdb = data.account
    ? ['IMDb', data.account.name, data.syncedAt && `synced ${day(data.syncedAt)}`]
    : ['IMDb', 'not connected'];
  const yt = youtube?.account
    ? [
        'YouTube history',
        `${youtube.pending.toLocaleString()} of ${youtube.total.toLocaleString()} videos undecided`,
        youtube.lastSyncAt && `synced ${day(youtube.lastSyncAt)}`,
      ]
    : ['YouTube history', youtube?.pendingAccount ? 'confirm the account' : 'not connected'];
  const n = data.dismissed.length;
  return (
    <section className="s12" aria-labelledby="tu-src">
      <h3 id="tu-src" className="lb">
        Sources
      </h3>
      <div className="rows">
        <div className="tu-src">
          <span>{imdb.filter(Boolean).join(' · ')}</span>
          <button
            type="button"
            className="tx"
            disabled={busy || imdbSyncing}
            onClick={() => void refreshImdb()}
          >
            {imdbSyncing ? 'Refreshing…' : data.account ? 'Refresh' : 'Connect IMDb'}
          </button>
        </div>
        {data.account && (
          <div className="tu-src">
            <span>
              {data.picks.length.toLocaleString()} {data.picks.length === 1 ? 'pick' : 'picks'} from
              your account
            </span>
            <a
              className="tx"
              href="https://www.imdb.com/what-to-watch/top-picks/"
              target="_blank"
              rel="noreferrer"
            >
              Explore IMDb
            </a>
          </div>
        )}
        <div className="tu-src">
          <span>{yt.filter(Boolean).join(' · ')}</span>
          <span className="acts">
            {!youtube?.pendingAccount && (
              <button
                type="button"
                className="tx"
                disabled={busy || youtubeSyncing}
                onClick={() => void syncYouTube()}
              >
                {youtubeSyncing ? 'Syncing…' : youtube?.account ? 'Sync' : 'Connect'}
              </button>
            )}
            {(youtube?.account || youtube?.pendingAccount) && (
              <button type="button" className="tx" onClick={() => openSheet('youtube')}>
                {youtube?.pendingAccount ? 'Confirm' : 'Decide'}
              </button>
            )}
          </span>
        </div>
        <div className="tu-src">
          <span>Not interested · {n ? n.toLocaleString() : 'nothing yet'}</span>
          {n > 0 && (
            <button
              type="button"
              className="tx"
              aria-expanded={hidden}
              aria-controls="tu-hidden"
              onClick={() => setHidden(!hidden)}
            >
              {hidden ? 'Hide' : 'Show'}
            </button>
          )}
        </div>
        {hidden && n > 0 && (
          <div id="tu-hidden" className="s8">
            <ul className="tu-hid">
              {data.dismissed.map((t) => (
                <li key={t.id}>
                  <a className="t1" href={t.url} target="_blank" rel="noreferrer">
                    {t.title}
                  </a>
                  <button
                    type="button"
                    className="tx"
                    disabled={busy}
                    onClick={() =>
                      void act('/feedback', { id: t.id, value: null }, 'Recommendation restored.')
                    }
                  >
                    Restore
                  </button>
                </li>
              ))}
            </ul>
            <p className="ln">
              Interested and Not interested are private Journal preferences. Seen, ratings, and
              Watchlist saves go to IMDb.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
