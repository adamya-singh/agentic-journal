'use client';
import React, { useId } from 'react';
import type { FeedCard, FeedFilter } from '@/components/media/feed/api';
import { UnwindClip } from './UnwindClip';

/** Unwind's clips come from YouTube and X; films are not part of them. */
export type ClipSource = 'all' | 'youtube' | 'x';

/**
 * "Clips for in between": the clips row, with the two quiet selects the old clip stream had
 * (Show: For you / Voted / Skipped; Source: Everything / Clips / Posts). Pressing a clip plays it
 * in the Theater, where its vote or skip can be changed.
 */
export function UnwindClips({
  clips,
  show,
  source,
  onShow,
  onSource,
  limit,
  more,
  loading,
  onPlay,
}: {
  clips: FeedCard[];
  show: FeedFilter;
  source: ClipSource;
  onShow: (v: FeedFilter) => void;
  onSource: (v: ClipSource) => void;
  /** How many clips show until "Show all"; undefined shows all. */
  limit?: number;
  /** The row's "Show all N", drawn at the right of its label row. */
  more?: React.ReactNode;
  loading: boolean;
  onPlay: (id: string) => void;
}) {
  const ids = useId();
  const empty =
    show === 'voted'
      ? 'Nothing voted yet. Votes on clips show up here.'
      : show === 'skipped'
        ? 'Nothing skipped.'
        : source !== 'all'
          ? 'No clips from this source yet.'
          : 'No clips yet. OpenClaw judges your history against your taste card on its next pass.';
  return (
    <section className="s16" aria-labelledby={`${ids}-label`}>
      <div className="pt-head">
        <h3 id={`${ids}-label`} className="lb">
          Clips for in between
        </h3>
        <div className="pt-qs">
          <label className="vh" htmlFor={`${ids}-show`}>
            Show
          </label>
          <select
            id={`${ids}-show`}
            className="qs"
            value={show}
            onChange={(e) => onShow(e.target.value as FeedFilter)}
          >
            <option value="queue">For you</option>
            <option value="voted">Voted</option>
            <option value="skipped">Skipped</option>
          </select>
          <label className="vh" htmlFor={`${ids}-source`}>
            Source
          </label>
          <select
            id={`${ids}-source`}
            className="qs"
            value={source}
            onChange={(e) => onSource(e.target.value as ClipSource)}
          >
            <option value="all">Everything</option>
            <option value="youtube">Clips</option>
            <option value="x">Posts</option>
          </select>
          {more}
        </div>
      </div>
      {clips.length ? (
        <div className="tgrid">
          {(limit === undefined ? clips : clips.slice(0, limit)).map((c) => (
            <UnwindClip key={c.id} clip={c} onPlay={() => onPlay(c.id)} />
          ))}
        </div>
      ) : (
        <p className="ln">{loading ? 'Loading clips…' : empty}</p>
      )}
    </section>
  );
}
