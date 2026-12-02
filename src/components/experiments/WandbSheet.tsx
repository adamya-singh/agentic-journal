'use client';

// The W&B tab of an experiment's workspace: W&B's own page for the experiment (its group, or one of its runs), in a
// frame. The frame is his browser talking to W&B with his own login there; the Journal's W&B key has no part in it.
// A browser that keeps logins out of frames (Safari, an iPhone) shows W&B logged out: the charts band on the Write-up
// tab is the view that always works. Where the experiment is on W&B is lib/experiments/charts.ts's.
import React from 'react';
import type { ChartsView } from '@/lib/experiments/charts';

/** Where an experiment is on W&B, without reading its charts: undefined while it loads, '' when it is not known. */
export function useWandbUrl(id: string): string | undefined {
  const [url, setUrl] = React.useState<string | undefined>(undefined);
  React.useEffect(() => {
    let gone = false;
    setUrl(undefined);
    fetch(`/api/experiments/charts?id=${encodeURIComponent(id)}&brief=1`, { cache: 'no-store' }).then((r) => r.json())
      .then((json) => { if (!gone) setUrl(json.success && json.data?.started ? String(json.data.wandbUrl ?? '') : ''); })
      .catch(() => { if (!gone) setUrl(''); });
    return () => { gone = true; };
  }, [id]);
  return url;
}

/** A W&B page as its frame asks for it: `jupyter=true` is W&B's own embedded layout (what its notebook frames use). */
export function frameUrl(url: string): string {
  if (!/^https:\/\//.test(url)) return '';
  return `${url}${url.includes('?') ? '&' : '?'}jupyter=true`;
}

export interface WandbPage { name: string; url: string }

/** The frame for one choice of page. `turn` changes when he presses Reload, which loads the frame again. */
export function WandbFrame({ pages, picked, onPick, turn, onReload }: { pages: WandbPage[]; picked: string; onPick: (url: string) => void; turn: number; onReload: () => void }) {
  const page = pages.find((one) => one.url === picked) ?? pages[0];
  if (!page) return <div className="xw"><p className="xw-dim">It is not known where this experiment is on W&B.</p></div>;
  return (
    <div className="xw-wandb-sheet">
      <div className="xw-wandb-bar">
        {pages.length > 1
          ? <select aria-label="Which W&B page" value={page.url} onChange={(event) => onPick(event.target.value)}>{pages.map((one) => <option key={one.url} value={one.url}>{one.name}</option>)}</select>
          : <b>{page.name}</b>}
        <button type="button" className="xw-b" onClick={onReload}>Reload</button>
        <a className="xw-b xw-wandb" href={page.url} target="_blank" rel="noopener noreferrer">Open in W&B ↗</a>
      </div>
      <p className="xw-dim">W&B&rsquo;s own page, with your W&B login in this browser. Blank or asking you to log in? Log in to W&B in a normal tab, then press Reload. Safari and iPhones keep logins out of frames: use the charts on the Write-up tab there.</p>
      {/* The sandbox lets the page run and keep its login, and stops it from taking the whole window. */}
      <iframe
        key={`${page.url} ${turn}`}
        className="xw-wandb-frame"
        title={`W&B: ${page.name}`}
        src={frameUrl(page.url)}
        referrerPolicy="no-referrer"
        allow="clipboard-write; fullscreen"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
      />
    </div>
  );
}

/** The W&B tab: the experiment's group first, then each run that has an address. */
export function WandbSheet({ id, url }: { id: string; url: string }) {
  const [runs, setRuns] = React.useState<WandbPage[]>([]);
  const [picked, setPicked] = React.useState(url);
  const [turn, setTurn] = React.useState(0);
  React.useEffect(() => {
    let gone = false;
    fetch(`/api/experiments/charts?id=${encodeURIComponent(id)}`, { cache: 'no-store' }).then((r) => r.json())
      .then((json) => {
        const view = json.success ? json.data as ChartsView | null : null;
        if (!gone && view) setRuns(view.runs.filter((run) => run.wandbUrl !== '').map((run) => ({ name: `Run ${run.name}`, url: run.wandbUrl })));
      })
      .catch(() => { /* the group's page is enough */ });
    return () => { gone = true; };
  }, [id]);
  return <WandbFrame pages={[{ name: 'All of its runs', url }, ...runs]} picked={picked} onPick={setPicked} turn={turn} onReload={() => setTurn((n) => n + 1)} />;
}
