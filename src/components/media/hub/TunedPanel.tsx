'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { feedApi, type FeedView } from '@/components/media/feed/api';
import type { YouTubeSummary } from '@/lib/media/youtube-store';
import { useMediaHub } from './context';
import { savedLens, usePretrainShared } from './PretrainStore';
import { TunedSources } from './TunedSources';
import { loadUnwind, useUnwind } from './UnwindData';
import { compassSentence, curatorLine, fromWhatYouDo, leanings } from './TunedRules';

/** The side panel's body for "How it is tuned": what the picks learn from. */
export function TunedPanel() {
  const { data, downloads, openSheet, feedUrl } = useMediaHub();
  // The compass the Pretrain tab is on (it publishes it), else the one it would open on.
  const shown = usePretrainShared().lens;
  const want = shown === 'long' || shown === 'short' ? shown : savedLens(feedUrl.pretrain.compass);
  const [feed, setFeed] = useState<FeedView>();
  const unwind = useUnwind().view;
  const [youtube, setYouTube] = useState<YouTubeSummary>();
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState(false);

  useEffect(() => {
    let live = true;
    const loadFeed = async () => {
      let v = await feedApi<FeedView>(`feed?compass=${want}&filter=queue`);
      // The Pretrain tab falls back to the long-term compass when the short one is not usable.
      if (want === 'short' && !v.compasses.short.usable)
        v = await feedApi<FeedView>('feed?compass=long&filter=queue');
      if (live) setFeed(v);
    };
    loadFeed().catch(() => live && setFailed(true));
    loadUnwind().catch(() => undefined);
    feedApi<YouTubeSummary>('youtube')
      .then((v) => live && setYouTube(v))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [want]);

  const lens = feed?.compass === 'short' ? 'short' : 'long';
  const compass = feed?.compasses[lens];
  const summary = feed?.summary;
  const lean = summary ? leanings(summary.learned) : undefined;
  const curator = summary && curatorLine(summary, lens);
  const yours = fromWhatYouDo(data, downloads, youtube);

  return (
    <>
      <h2 className="hs">How it is tuned</h2>

      <section className="s8" aria-labelledby="tu-pre">
        <h3 id="tu-pre" className="lb">
          Pretrain
        </h3>
        {!feed ? (
          <p className="ln">{failed ? 'Your feed could not be loaded.' : 'Loading…'}</p>
        ) : compass?.available ? (
          <>
            <p className="note tu-clamp">{compassSentence(lens, compass, '', 'Follows')}</p>
            {full && (
              <div className="s8">
                {compass.relation && <p className="note">{compass.relation}</p>}
                <pre className="tu-pre">{compass.text}</pre>
                <p className="ln">
                  Kept by OpenClaw in {compass.source.replace(/^\/home\/[^/]+/, '~')}. Ask OpenClaw
                  to change it.
                </p>
              </div>
            )}
            {!compass.usable && (
              <p className="ln">
                Nothing has been judged against it yet. OpenClaw re-judges your feed on its next
                pass.
              </p>
            )}
          </>
        ) : (
          <p className="note">
            {lens === 'short'
              ? 'No short-term compass yet. Once OpenClaw writes one, you can tune the feed to this stretch of time.'
              : 'OpenClaw’s North Star could not be read.'}
          </p>
        )}
        {summary && lean && (
          <dl className="tu-dl">
            {summary.learned.votes === 0 ? (
              <div>
                <dt>Your votes</dt>
                <dd className="tu-wrap">
                  None yet. Each vote moves its topics and its creator, and the feed reorders.
                </dd>
              </div>
            ) : (
              <div>
                <dt>Your votes</dt>
                <dd className="t1 tn">
                  {summary.learned.ups.toLocaleString()} up ·{' '}
                  {summary.learned.downs.toLocaleString()} down
                </dd>
              </div>
            )}
            {lean.map((r) => (
              <div key={r.label}>
                <dt>{r.label}</dt>
                <dd className="t1" title={r.value}>
                  {r.value}
                </dd>
              </div>
            ))}
            {curator && (
              <div>
                <dt>OpenClaw</dt>
                <dd className="t1 tn" title={curator.title}>
                  {curator.text}
                </dd>
              </div>
            )}
          </dl>
        )}
        <div className="acts">
          <Link className="tx" href="/compass">
            Open compass
          </Link>
          {compass?.available && (
            <button
              type="button"
              className="tx"
              aria-expanded={full}
              onClick={() => setFull(!full)}
            >
              {full ? 'Hide the compass' : 'Read all of it'}
            </button>
          )}
        </div>
      </section>

      <section className="s8" aria-labelledby="tu-unw">
        <h3 id="tu-unw" className="lb">
          Unwind
        </h3>
        {unwind ? (
          <>
            <p className="note tu-clamp2">Follows your taste card: {unwind.taste.summary}</p>
            {unwind.taste.moods.length > 0 && (
              <p className="ln t1">Moods: {unwind.taste.moods.join(', ')}</p>
            )}
          </>
        ) : (
          <p className="ln">Loading…</p>
        )}
        <button
          type="button"
          className="tx"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => openSheet('taste')}
        >
          Edit card
        </button>
      </section>

      {yours.length > 0 && (
        <section className="s12" aria-labelledby="tu-you">
          <h3 id="tu-you" className="lb">
            From what you do
          </h3>
          <dl className="tu-dl">
            {yours.map((r) => (
              <div key={r.label}>
                <dt>{r.label}</dt>
                <dd className="t1" title={r.value}>
                  {r.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <TunedSources youtube={youtube} />
    </>
  );
}
