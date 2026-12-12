'use client';

import React from 'react';
import { storySlot, type ShownStory } from '@/lib/clock-stories/types';
import { barlow, barlowCondensed } from './fonts';
import type { ClockParts } from './time';

// The phone clock with stories under it: a small news broadcast, readable from across a room, no touch needed.
// Which story shows comes from the wall clock (plus what NEXT skipped), so reopening the clock does not restart it.
// The story area takes what the clock, the ticker and the footer leave; a story too tall for it first shrinks its
// picture, then drops it, then shrinks its type, and is clipped last, never drawn over the clock.

const GROUND = '#06120c';
const GOLD = '#e6c463';
const CREAM = '#f3eedd';
const MUTED = 'rgba(243,238,221,0.65)';
const SOFT = 'rgba(243,238,221,0.78)';
const CONDENSED = "var(--font-barlow-condensed), 'Barlow Condensed', 'Arial Narrow', sans-serif";
const MONO = 'var(--font-geist-mono), ui-monospace, monospace';

const CSS = `
@keyframes cs-in{from{opacity:0;transform:translateX(18px)}to{opacity:1;transform:none}}
@keyframes cs-crawl{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@keyframes cs-blink{0%,60%{opacity:1}80%{opacity:.25}100%{opacity:1}}
.cs-seg{animation:cs-in .5s ease-out both}
.cs-crawl{animation:cs-crawl linear infinite}
.cs-blink{animation:cs-blink 1.6s ease-in-out infinite}
.cs-hl{margin:0;font-family:${CONDENSED};font-weight:700;text-transform:uppercase;line-height:1;letter-spacing:.005em;overflow-wrap:anywhere}
.cs-shot{display:block;width:100%;object-fit:cover;border-radius:4px;border-top:3px solid ${GOLD};box-sizing:border-box;background:#0e2118;flex:none}
@media (prefers-reduced-motion:reduce){.cs-seg,.cs-crawl,.cs-blink{animation:none}}
`;

/** Font size scaled by the story's fit (--k, and a row's own --fk for figures that are too wide). */
const fs = (px: number, wide = false) => `calc(${px}px * var(--k, 1)${wide ? ' * var(--fk, 1)' : ''})`;

function Label({ story }: { story: ShownStory }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flex: 'none' }}>
      <span style={{ height: 26, padding: '0 10px', display: 'flex', alignItems: 'center', background: GOLD, color: GROUND, fontFamily: CONDENSED, fontWeight: 700, fontSize: 17, letterSpacing: '0.12em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
        {story.label}
      </span>
      {story.topic && (
        <span style={{ fontFamily: MONO, fontSize: 13, color: MUTED, textTransform: 'uppercase', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{story.topic}</span>
      )}
    </div>
  );
}

function SourceLine({ story }: { story: ShownStory }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontFamily: MONO, fontSize: 13, lineHeight: '16px', flex: 'none', minWidth: 0 }}>
      <span aria-hidden="true" style={{ width: 4, height: 16, background: GOLD, flex: 'none' }} />
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        <span style={{ color: GOLD }}>{story.source.name}</span>
        {story.source.note && <span style={{ color: MUTED }}> · {story.source.note}</span>}
      </span>
    </div>
  );
}

/** The story's main picture; its height is the fit's to change (data-fit-pic holds the height it wants). */
function Shot({ story, height, onBroken }: { story: ShownStory; height: number; onBroken: (url: string) => void }) {
  if (!story.imageUrl) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a stored picture served by the Journal, at a size the fit sets
    <img
      className="cs-shot"
      src={story.imageUrl}
      alt={story.imageAlt ?? ''}
      data-fit-pic={height}
      style={{ height }}
      onError={() => onBroken(story.imageUrl!)}
    />
  );
}

function StoryTemplate({ story, onBroken }: { story: ShownStory; onBroken: (url: string) => void }) {
  const pic = !!story.imageUrl;
  return (
    <>
      <Label story={story} />
      <Shot story={story} height={192} onBroken={onBroken} />
      <h2 className="cs-hl" style={{ fontSize: fs(pic ? 40 : 54) }}>{story.headline}</h2>
      {story.dek && <div style={{ fontSize: fs(pic ? 17 : 20), lineHeight: 1.3, color: SOFT }}>{story.dek}</div>}
      <SourceLine story={story} />
    </>
  );
}

function Arrow() {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 30" fill="none" stroke={GOLD} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
      style={{ width: 'calc(40px * var(--k, 1) * var(--fk, 1))', height: 'calc(30px * var(--k, 1) * var(--fk, 1))', flex: 'none' }}>
      <path d="M3 15h32M24 5l11 10-11 10" />
    </svg>
  );
}

function NumberTemplate({ story, onBroken }: { story: ShownStory; onBroken: (url: string) => void }) {
  const pic = !!story.imageUrl;
  const figure = story.figure ?? { to: '' };
  return (
    <>
      <Label story={story} />
      <Shot story={story} height={190} onBroken={onBroken} />
      <div data-fit-wide="" style={{ display: 'flex', alignItems: 'baseline', gap: 12, fontFamily: CONDENSED, fontWeight: 700, lineHeight: 0.9, whiteSpace: 'nowrap', overflow: 'hidden', flex: 'none' }}>
        {figure.from && (
          <>
            <span style={{ fontSize: fs(pic ? 60 : 76, true), color: MUTED }}>{figure.from}</span>
            <Arrow />
          </>
        )}
        <span style={{ fontSize: fs(pic ? 84 : 108, true), color: GOLD }}>{figure.to}</span>
      </div>
      <h2 className="cs-hl" style={{ fontSize: fs(pic ? 30 : 38) }}>{story.headline}</h2>
      {story.dek && <div style={{ fontSize: fs(pic ? 17 : 20), lineHeight: 1.3, color: SOFT }}>{story.dek}</div>}
      <SourceLine story={story} />
    </>
  );
}

/** A figure's type size by its length, so "$3.5–4B" fits where "03" does: in a gold box, or in the figure column. */
const boxFigure = (figure: string) => {
  const n = [...figure].length;
  return n <= 3 ? 34 : n <= 5 ? 27 : n <= 6 ? 23 : 20;
};
const columnFigure = (figure: string) => {
  const n = [...figure].length;
  return n <= 5 ? 34 : n <= 7 ? 30 : 26;
};

function RundownTemplate({ story, onBroken }: { story: ShownStory; onBroken: (url: string) => void }) {
  const top = !!story.imageUrl;
  const items = story.items ?? [];
  const anyThumb = items.some((it) => it.imageUrl);
  // With a picture on top the rows are the run of show: a figure column and rules between rows. Without one, each row
  // leads with its thumbnail or a gold box (its figure, or its number).
  const column = top && !anyThumb;
  const hl = column ? 24 : top ? 22 : anyThumb ? 25 : 28;
  return (
    <>
      <Label story={story} />
      <Shot story={story} height={136} onBroken={onBroken} />
      {items.map((it, i) => {
        const mark = it.figure ?? String(i + 1).padStart(2, '0');
        return (
          <React.Fragment key={i}>
            {column && i > 0 && <div aria-hidden="true" style={{ height: 1, background: 'rgba(243,238,221,0.14)', flex: 'none' }} />}
            <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flex: 'none' }}>
              {it.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- a stored picture served by the Journal
                <img
                  src={it.imageUrl}
                  alt={it.imageAlt ?? it.headline}
                  onError={() => onBroken(it.imageUrl!)}
                  style={{ width: fs(88), height: fs(66), objectFit: 'cover', borderRadius: 3, flex: 'none', background: '#0e2118' }}
                />
              ) : column ? (
                <span style={{ flex: 'none', width: 96, fontFamily: CONDENSED, fontWeight: 700, fontSize: fs(columnFigure(mark)), lineHeight: 1, color: GOLD, overflowWrap: 'anywhere' }}>{mark}</span>
              ) : (
                <div aria-hidden={!it.figure} style={{ width: fs(88), height: fs(66), boxSizing: 'border-box', border: `2px solid ${GOLD}`, borderRadius: 3, flex: 'none', display: 'grid', placeItems: 'center', fontFamily: CONDENSED, fontWeight: 700, fontSize: fs(boxFigure(mark)), color: GOLD, whiteSpace: 'nowrap' }}>
                  {mark}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                <h2 className="cs-hl" style={{ fontSize: fs(hl) }}>{it.headline}</h2>
                {it.source && <span style={{ fontFamily: MONO, fontSize: 13, color: GOLD }}>{it.source}</span>}
              </div>
            </div>
          </React.Fragment>
        );
      })}
      {/* Rows that name their own sources need no line for the whole rundown. */}
      {!items.some((it) => it.source) && <SourceLine story={story} />}
    </>
  );
}

const MIN_PICTURE = 88;

/** Fits the story into the room it has: the picture shrinks first, then goes, then the type shrinks (to 60%); past that it is clipped. */
function fit(box: HTMLElement | null, seg: HTMLElement | null) {
  if (!box || !seg) return;
  const style = getComputedStyle(box);
  const room = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const pic = seg.querySelector<HTMLElement>('[data-fit-pic]');
  const want = pic ? Number(pic.dataset.fitPic) : 0;
  const set = (k: number, height: number) => {
    seg.style.setProperty('--k', String(k));
    if (pic) {
      pic.style.height = `${height}px`;
      pic.style.display = height ? '' : 'none';
    }
  };
  set(1, want);
  // A figure too wide for the screen is shrunk to fit its row.
  for (const row of seg.querySelectorAll<HTMLElement>('[data-fit-wide]')) {
    row.style.setProperty('--fk', '1');
    if (row.scrollWidth > row.clientWidth) row.style.setProperty('--fk', String(Math.max(0.3, (row.clientWidth / row.scrollWidth) * 0.98)));
  }
  const fits = () => seg.offsetHeight <= room + 0.5;
  if (fits()) return;
  const steps: [number, number][] = [];
  if (pic) {
    // The picture shrinks to a strip, then the type gives a little to keep it, then the picture goes.
    for (let height = want - 8; height >= MIN_PICTURE; height -= 8) steps.push([1, height]);
    for (let k = 95; k >= 85; k -= 5) steps.push([k / 100, MIN_PICTURE]);
  }
  for (let k = 100; k >= 60; k -= 5) steps.push([k / 100, 0]);
  for (const [k, height] of steps) {
    set(k, height);
    if (fits()) return;
  }
}

/** The headlines still to come after `index`, in order, as the ticker crawls them (a rundown: its rows). */
function comingUp(stories: ShownStory[], index: number): string[] {
  const out: string[] = [];
  for (let step = 1; step < stories.length; step++) {
    const s = stories[(index + step) % stories.length];
    if (s.kind === 'rundown') out.push(...(s.items ?? []).map((it) => it.headline));
    else if (s.headline) out.push(s.headline);
  }
  return out;
}

export interface StoryBroadcastProps {
  stories: ShownStory[];
  paceSeconds: number;
  now: Date;
  clock: ClockParts;
  closeButtonRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

export function StoryBroadcast({ stories, paceSeconds, now, clock, closeButtonRef, onClose }: StoryBroadcastProps) {
  // How far NEXT moved the broadcast ahead of the wall clock, in ms: each press skips to the start of the next story.
  const [ahead, setAhead] = React.useState(0);
  const [broken, setBroken] = React.useState<Set<string>>(() => new Set());
  const boxRef = React.useRef<HTMLDivElement>(null);
  const segRef = React.useRef<HTMLDivElement>(null);

  const at = now.getTime() + ahead;
  const slot = storySlot(at, stories.length, paceSeconds);
  const raw = stories[slot.index];
  // A picture that does not load is left out, and the story is drawn as one without it.
  const story: ShownStory = React.useMemo(() => ({
    ...raw,
    imageUrl: raw.imageUrl && !broken.has(raw.imageUrl) ? raw.imageUrl : undefined,
    items: raw.items?.map((it) => ({ ...it, imageUrl: it.imageUrl && !broken.has(it.imageUrl) ? it.imageUrl : undefined })),
  }), [raw, broken]);
  const onBroken = React.useCallback((url: string) => setBroken((prev) => new Set(prev).add(url)), []);

  const next = () => {
    const pace = paceSeconds * 1000;
    setAhead((value) => value + (pace - (((Date.now() + value) % pace) + pace) % pace));
  };

  React.useLayoutEffect(() => fit(boxRef.current, segRef.current), [story]);
  React.useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const refit = () => fit(boxRef.current, segRef.current);
    const observer = new ResizeObserver(refit);
    observer.observe(box);
    // The broadcast type arrives after the first paint; measure again with it.
    document.fonts?.ready.then(refit).catch(() => undefined);
    document.fonts?.addEventListener?.('loadingdone', refit);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', refit);
    };
  }, []);

  const ticker = comingUp(stories, slot.index);
  const crawlText = ticker.join('  ◆  ') + '  ◆';
  const left = `${Math.floor(slot.secondsLeft / 60)}:${String(slot.secondsLeft % 60).padStart(2, '0')}`;
  const Template = story.kind === 'number' ? NumberTemplate : story.kind === 'rundown' ? RundownTemplate : StoryTemplate;

  return (
    <div
      className={`${barlow.variable} ${barlowCondensed.variable} flex h-full min-h-0 flex-col`}
      style={{ background: GROUND, color: CREAM, fontFamily: "var(--font-barlow), 'Barlow', system-ui, sans-serif" }}
    >
      <style>{CSS}</style>

      <div className="flex flex-none items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex min-w-0 items-center gap-2.5">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, height: 24, padding: '0 9px', borderRadius: 3, background: '#ff5548', color: '#1a0503', fontFamily: CONDENSED, fontWeight: 700, fontSize: 16, letterSpacing: '0.1em' }}>
            <span className="cs-blink" aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: '#1a0503' }} />
            LIVE
          </span>
          <span style={{ fontFamily: MONO, fontSize: 12, letterSpacing: '0.14em', color: MUTED, whiteSpace: 'nowrap' }}>EASTERN · {clock.zone}</span>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label="Close clock"
          className="grid h-11 w-11 flex-none place-items-center rounded-full transition-colors"
          style={{ background: 'rgba(243,238,221,0.1)', color: 'rgba(243,238,221,0.85)' }}
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>

      <div className="flex flex-none flex-col items-center px-4 pt-2.5">
        <div className="flex items-baseline justify-center font-mono font-medium leading-none tracking-[-0.075em] tabular-nums">
          <span style={{ fontSize: 'clamp(3.5rem, min(27vw, 13dvh), 7rem)', color: '#ffffff' }}>
            {clock.hours}:{clock.minutes}
          </span>
          <span style={{ fontSize: 'clamp(1.25rem, min(8vw, 4dvh), 2.25rem)', marginLeft: '0.12em', color: GOLD }}>{clock.seconds}</span>
        </div>
        <div className="mt-3 flex items-center gap-3 text-base tracking-wide" style={{ color: 'rgba(243,238,221,0.68)' }}>
          <span>{clock.dayPeriod}</span>
          <span aria-hidden="true" className="h-1 w-1 rounded-full" style={{ background: 'rgba(243,238,221,0.35)' }} />
          <span>{clock.date}</span>
        </div>
      </div>

      <div ref={boxRef} className="flex min-h-0 flex-1 flex-col overflow-hidden" style={{ padding: '18px clamp(16px, 6vw, 24px) 8px' }}>
        <div
          key={`${slot.index}-${story.id}`}
          ref={segRef}
          className="cs-seg"
          data-story={story.id}
          style={{ display: 'flex', flexDirection: 'column', gap: story.kind === 'rundown' && !story.imageUrl ? 14 : 12, flex: 'none' }}
        >
          <Template story={story} onBroken={onBroken} />
        </div>
      </div>

      {ticker.length > 0 && (
        <div className="flex flex-none items-center overflow-hidden" style={{ height: 34, background: '#0e2118', borderTop: '1px solid rgba(230,196,99,0.4)' }}>
          <span style={{ flex: 'none', height: 34, padding: '0 10px', display: 'flex', alignItems: 'center', background: GOLD, color: GROUND, fontFamily: CONDENSED, fontWeight: 700, fontSize: 15, letterSpacing: '0.1em' }}>
            COMING UP
          </span>
          <div className="min-w-0 flex-1 overflow-hidden">
            <div
              className="cs-crawl"
              aria-hidden="true"
              style={{ display: 'inline-flex', whiteSpace: 'nowrap', fontFamily: MONO, fontSize: 14, color: CREAM, textTransform: 'uppercase', animationDuration: `${Math.max(20, crawlText.length * 0.22)}s` }}
            >
              <span style={{ paddingLeft: 18 }}>{crawlText}</span>
              <span style={{ paddingLeft: 18 }}>{crawlText}</span>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-none flex-col gap-1 px-6 pb-[max(14px,env(safe-area-inset-bottom))]" style={{ background: GROUND }}>
        <div className="-mx-6 overflow-hidden" style={{ height: 3, background: 'rgba(243,238,221,0.14)' }}>
          <div style={{ height: 3, background: GOLD, width: `${(slot.progress * 100).toFixed(1)}%` }} />
        </div>
        <div className="flex min-h-11 items-center justify-between gap-3">
          <div style={{ fontSize: 14, color: 'rgba(243,238,221,0.68)' }}>
            Story {slot.index + 1} of {stories.length}
            {stories.length > 1 && <> · next in <span style={{ fontFamily: MONO }}>{left}</span></>}
          </div>
          {stories.length > 1 && (
            <button
              type="button"
              onClick={next}
              aria-label="Next story"
              style={{ height: 44, padding: '0 16px', borderRadius: 4, border: '1px solid rgba(230,196,99,0.6)', background: 'transparent', color: GOLD, fontFamily: CONDENSED, fontWeight: 700, fontSize: 17, letterSpacing: '0.1em', cursor: 'pointer' }}
            >
              NEXT
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
