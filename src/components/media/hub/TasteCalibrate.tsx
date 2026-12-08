'use client';
import React from 'react';
import { feedApi } from '@/components/media/feed/api';
import { useMediaHub } from './context';
import type { OfficialChannel, TasteCard } from '@/lib/media/unwind-store';

type Answer = 'loved' | 'want' | 'not';
/** What GET unwind/taste returns (the old taste page's data). */
export interface TasteData {
  taste: TasteCard;
  channels: OfficialChannel[];
  calibrate: {
    id: string;
    kind: 'series' | 'film';
    title: string;
    year?: string;
    poster?: string;
    answer: Answer | null;
  }[];
  anchors: { id: string; title: string; poster?: string }[];
}
const ANSWERS: { value: Answer; label: string }[] = [
  { value: 'loved', label: 'Loved it' },
  { value: 'want', label: 'Want to' },
  { value: 'not', label: 'Not me' },
];

/** Calibrate: one tap per title. "Loved it" adds an anchor, "Want to" puts it on deck. */
export function TasteCalibrate({
  data,
  setData,
  dirty,
  load,
  onError,
}: {
  data: TasteData;
  setData: React.Dispatch<React.SetStateAction<TasteData | undefined>>;
  dirty: boolean;
  load: () => Promise<void>;
  onError: (text: string) => void;
}) {
  const answer = async (id: string, a: Answer | null) => {
    setData(
      (d) =>
        d && { ...d, calibrate: d.calibrate.map((c) => (c.id === id ? { ...c, answer: a } : c)) },
    );
    try {
      await feedApi('unwind/calibrate', { id, answer: a });
      // Reloading would throw away unsaved card edits.
      if (!dirty) await load();
    } catch (e) {
      onError((e as Error).message);
      void load();
    }
  };
  const { posterOf } = useMediaHub();
  if (!data.calibrate.length) return null;
  return (
    <section className="s8" aria-labelledby="ts-cal">
      <h3 id="ts-cal" className="lb">
        Calibrate
      </h3>
      <p className="note">One tap each. “Want to” puts it on deck.</p>
      <ul className="pgrid ts-cal">
        {data.calibrate.map((c) => (
          <li key={c.id} className="s4">
            {posterOf(c.id) || c.poster ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className={c.answer === 'not' ? 'po ts-off' : 'po'}
                src={posterOf(c.id) || c.poster}
                alt=""
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className={c.answer === 'not' ? 'po ts-off' : 'po'} />
            )}
            <span className="ti t1" title={c.title}>
              {c.title}
            </span>
            <div role="radiogroup" aria-label={`Your take on ${c.title}`} className="ts-ans">
              {ANSWERS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={c.answer === a.value}
                  className="tb"
                  onClick={() => void answer(c.id, c.answer === a.value ? null : a.value)}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Official channels: studios whose full uploads play in Unwind, approved by him. */
export function TasteChannels({
  channels,
  load,
  onError,
}: {
  channels: OfficialChannel[];
  load: () => Promise<void>;
  onError: (text: string) => void;
}) {
  const decide = async (channelId: string, approved: boolean) => {
    try {
      await feedApi('unwind/channel', { channelId, approved });
      await load();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const waiting = channels.filter((c) => !c.approved).length;
  return (
    <section id="md-taste-channels" className="s8" aria-labelledby="ts-ch">
      <h3 id="ts-ch" className={waiting ? 'act' : 'lb'}>
        Official channels
      </h3>
      <p className="note">
        Studios whose full uploads play in Unwind. OpenClaw only uses full episodes from channels
        you approve here.
      </p>
      {channels.length > 0 && (
        <ul className="rows">
          {channels.map((c) => (
            <li key={c.channelId} className="row">
              <span className="rw">
                <a
                  className="ti t1"
                  href={`https://www.youtube.com/channel/${c.channelId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {c.name}
                </a>
                <span className="sub">
                  {c.approved
                    ? 'Approved'
                    : `Proposed by ${c.proposedBy === 'you' ? 'you' : 'OpenClaw'}`}
                </span>
              </span>
              <span className="acts">
                {!c.approved && (
                  <button
                    type="button"
                    className="sec"
                    onClick={() => void decide(c.channelId, true)}
                  >
                    Approve
                  </button>
                )}
                <button
                  type="button"
                  className="tx"
                  onClick={() => void decide(c.channelId, false)}
                >
                  {c.approved ? 'Remove' : 'Skip'}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
