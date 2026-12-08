'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { feedApi } from '@/components/media/feed/api';
import type { NeverRule, TasteCard } from '@/lib/media/unwind-store';
import { CloseIcon } from './CloseIcon';
import { useMediaHub } from './context';
import { TasteCalibrate, TasteChannels, type TasteData } from './TasteCalibrate';

const list = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

/** The body of the "Taste card" sheet: the old taste page, whole (card, calibrate, channels). */
export function TasteSheet() {
  const { sheet, posterOf } = useMediaHub();
  const [data, setData] = useState<TasteData>();
  const [draft, setDraft] = useState<TasteCard>();
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await feedApi<TasteData>('unwind/taste');
      setData(d);
      setDraft(d.taste);
      setDirty(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // Opened from "Review" on the Unwind tab: go straight to the channels waiting for him.
  const toChannels = sheet?.arg === 'channels' && !!data;
  useEffect(() => {
    if (toChannels)
      document.getElementById('md-taste-channels')?.scrollIntoView({ block: 'start' });
  }, [toChannels]);

  const edit = (patch: Partial<TasteCard>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
    setSaved(false);
  };
  const setNever = (i: number, patch: Partial<NeverRule>) =>
    edit({ never: draft!.never.map((n, j) => (j === i ? { ...n, ...patch } : n)) });
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const { summary, moods, anchors, never } = draft;
      await feedApi('unwind/taste', { summary, moods, anchors, never });
      await load();
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="hrow">
        <div className="s8" style={{ flex: '1 1 320px' }}>
          <h2 className="hs">Taste card</h2>
          <p className="ln">
            OpenClaw reads this before it picks anything for Unwind. Every line is yours to edit,
            and your votes keep it honest.
          </p>
        </div>
        <button
          type="button"
          className="pri"
          disabled={!dirty || saving}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : saved && !dirty ? 'Saved' : 'Save card'}
        </button>
      </div>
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
      {!draft || !data ? (
        !error && <p className="ln">Loading your taste card…</p>
      ) : (
        <div className="s40">
          <div className="ts-two">
            <section className="s8" aria-labelledby="ts-sum">
              <h3 id="ts-sum" className="lb">
                What Unwind is for
              </h3>
              <label htmlFor="ts-summary" className="vh">
                Summary
              </label>
              <textarea
                id="ts-summary"
                rows={5}
                className="in"
                value={draft.summary}
                onChange={(e) => edit({ summary: e.target.value })}
              />
              <p className="ln">
                Version {data.taste.version}. A new version makes OpenClaw re-judge what is waiting.
              </p>
            </section>
            <section className="s8" aria-labelledby="ts-judge">
              <h3 id="ts-judge" className="lb">
                How a pick is judged
              </h3>
              <p className="note">Two scores, and a pick needs both.</p>
              <dl className="tp-why">
                <dt className="lb">Fun</dt>
                <dd>
                  Would you enjoy it on an evening off? Lectures and news score low here; they
                  belong in Pretrain.
                </dd>
                <dt className="lb">Fit</dt>
                <dd>
                  Would the person in your compass be fine having watched it? Brainrot scores low
                  however fun it is.
                </dd>
              </dl>
              <p className="ln">In when fun is at least 0.6 and fit at least 0.45.</p>
            </section>
          </div>

          <section className="s8" aria-labelledby="ts-moods">
            <h3 id="ts-moods" className="lb">
              Moods OpenClaw picks from
            </h3>
            <ul className="ts-list">
              {draft.moods.map((m, i) => (
                <li key={i} className="ts-mood">
                  <label className="vh" htmlFor={`ts-mood-${i}`}>
                    Mood
                  </label>
                  <input
                    id={`ts-mood-${i}`}
                    className="in ts-name"
                    value={m.name}
                    onChange={(e) =>
                      edit({
                        moods: draft.moods.map((x, j) =>
                          j === i ? { ...x, name: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <label className="vh" htmlFor={`ts-mood-ex-${i}`}>
                    Examples
                  </label>
                  <input
                    id={`ts-mood-ex-${i}`}
                    className="in"
                    placeholder="Examples"
                    value={m.examples}
                    onChange={(e) =>
                      edit({
                        moods: draft.moods.map((x, j) =>
                          j === i ? { ...x, examples: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="x"
                    aria-label={`Remove ${m.name || 'this mood'}`}
                    onClick={() => edit({ moods: draft.moods.filter((_, j) => j !== i) })}
                  >
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="tx"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => edit({ moods: [...draft.moods, { name: '', examples: '' }] })}
            >
              Add a mood
            </button>
          </section>

          <section className="s8" aria-labelledby="ts-anchors">
            <h3 id="ts-anchors" className="lb">
              Anchors: more like these
            </h3>
            <ul className="pgrid">
              {data.anchors
                .filter((a) => draft.anchors.includes(a.id))
                .map((a) => (
                  <li key={a.id} className="s4">
                    {posterOf(a.id) || a.poster ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className="po"
                        src={posterOf(a.id) || a.poster}
                        alt=""
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="po" />
                    )}
                    <span className="ti t1">{a.title}</span>
                    <button
                      type="button"
                      className="tx"
                      aria-label={`Remove ${a.title}`}
                      onClick={() => edit({ anchors: draft.anchors.filter((x) => x !== a.id) })}
                    >
                      Remove
                    </button>
                  </li>
                ))}
            </ul>
            <p className="ln">“Loved it” below adds a title here.</p>
          </section>

          <section className="s8" aria-labelledby="ts-never">
            <h3 id="ts-never" className="lb">
              Never, even to unwind
            </h3>
            <p className="note">Ruled out before the judge sees them.</p>
            <ul className="ts-list">
              {draft.never.map((n, i) => (
                <li key={i} className="s8">
                  <div className="ts-rule">
                    <input
                      id={`ts-never-on-${i}`}
                      type="checkbox"
                      className="ts-check"
                      aria-label={`${n.name || 'This rule'} is on`}
                      checked={n.on}
                      onChange={(e) => setNever(i, { on: e.target.checked })}
                    />
                    <input
                      aria-label="Rule name"
                      className="in"
                      value={n.name}
                      onChange={(e) => setNever(i, { name: e.target.value })}
                    />
                    <button
                      type="button"
                      className="x"
                      aria-label={`Remove ${n.name || 'this rule'}`}
                      onClick={() => edit({ never: draft.never.filter((_, j) => j !== i) })}
                    >
                      <CloseIcon />
                    </button>
                  </div>
                  <div key={`${i}:${draft.never.length}`} className="ts-two ts-indent">
                    <input
                      aria-label="Channels"
                      className="in"
                      placeholder="Channels: @handle, @handle"
                      defaultValue={n.channels.join(', ')}
                      onBlur={(e) => setNever(i, { channels: list(e.target.value) })}
                    />
                    <input
                      aria-label="Title words"
                      className="in"
                      placeholder="Title words: askreddit, …"
                      defaultValue={n.keywords.join(', ')}
                      onBlur={(e) => setNever(i, { keywords: list(e.target.value) })}
                    />
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="tx"
              style={{ alignSelf: 'flex-start' }}
              onClick={() =>
                edit({
                  never: [...draft.never, { name: '', channels: [], keywords: [], on: true }],
                })
              }
            >
              Add a rule
            </button>
          </section>

          <TasteCalibrate
            data={data}
            setData={setData}
            dirty={dirty}
            load={load}
            onError={setError}
          />
          <TasteChannels channels={data.channels} load={load} onError={setError} />
        </div>
      )}
    </>
  );
}
