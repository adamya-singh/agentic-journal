'use client';

// OpenClaw's check on one overdue task, as the Overdue tray and the red form's popover show it: still checking, its
// proposal (Accept or No), or what went wrong (Try again). The task stays red until he presses Accept or acts himself;
// nothing here changes it otherwise. The record lives on the server (tasks/late-checks.json), so it survives a reload.
import React from 'react';
import type { LateCheckRecord } from '@/app/api/tasks/late-check/store';
import { lateAcceptLabel, lateVerdictLine } from '@/lib/sunrise/late-check-view';

// Beside the hero's tray styles (SunriseHero HERO_CSS), on the bubble DoneTray draws (.hz-bub, .hz-bb, .hz-err).
export const LATE_CHECK_CSS = `
.sr-lc{display:grid;gap:6px;max-width:min(440px,100%)}
.sr-lc-think{display:inline-flex;align-items:center;gap:7px;font:12px var(--hz-mono);color:#c9b8a6}
.sr-lc-think i{width:5px;height:5px;border-radius:50%;background:#ffd2a8;animation:sr-breathe 1.4s ease-in-out infinite}
.sr-lc-think i:nth-of-type(2){animation-delay:.2s}
.sr-lc-think i:nth-of-type(3){animation-delay:.4s}
.sr-lc .hz-bub .say{font-size:16px}
.sr-lc .hz-bub p{margin:0 0 6px}
.sr-lc .hz-bub ul{font-size:12px;color:#5a4636}
.sr-lc-done{font:12.5px var(--hz-sans);color:#ffd2a8}
.sr-lc-t{margin:0 0 8px;font:500 10.5px var(--hz-mono);letter-spacing:.1em;text-transform:uppercase;color:#ff8a5c;max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sr-tray .sr-lc-row{display:flex;gap:6px;flex-wrap:wrap}
.sr-tray .sr-old+.sr-lc{margin:0 0 8px}
`;

async function post(body: unknown): Promise<{ success: boolean; error?: string; record?: LateCheckRecord }> {
  try {
    const res = await fetch('/api/tasks/late-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { success: false, error: 'Couldn’t reach the server. Try again.' };
  }
}

/** Asks OpenClaw to check a task; returns the error to show, or null. */
export async function startLateCheck(taskId: string): Promise<string | null> {
  const res = await post({ action: 'create', taskId });
  return res.success ? null : res.error || 'That didn’t start. Try again.';
}

export function LateCheck({ record, starting, startError, onChanged, onAccepted }: {
  /** The task's check (lateCheckFor), or null while one is being started. */
  record: LateCheckRecord | null;
  /** Check was pressed and the request is on its way. */
  starting?: boolean;
  /** Starting the check failed. */
  startError?: string | null;
  /** Reload the checks. */
  onChanged: () => void;
  /** Accept went through: reload the sky in a moment. */
  onAccepted: (receipt: string) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const act = async (action: 'accept' | 'decline' | 'retry') => {
    if (!record) return;
    setBusy(true);
    setError(null);
    const res = await post({ action, id: record.id });
    setBusy(false);
    if (!res.success) { setError(res.error || 'That didn’t work. Try again.'); return; }
    onChanged();
    if (action === 'accept') onAccepted(res.record?.receipt || 'Done');
  };

  if (!record) {
    if (startError) return <div className="sr-lc"><div className="hz-err" role="alert">{startError}</div></div>;
    if (!starting) return null;
  }
  if (!record || record.status === 'thinking') {
    return (
      <div className="sr-lc">
        <span className="sr-lc-think" role="status"><i /><i /><i />OpenClaw is checking…</span>
      </div>
    );
  }
  if (record.status === 'declined') return null;
  if (record.status === 'accepted') {
    return <div className="sr-lc"><span className="sr-lc-done" role="status">{record.receipt || 'Done'}.</span></div>;
  }

  const p = record.proposal;
  return (
    <div className="sr-lc">
      <div className="hz-bub" role="group" aria-label={`OpenClaw’s check on ${record.short}`}>
        {record.status === 'proposed' && p ? (
          <>
            <div className="who">OPENCLAW · CHECKED{record.auto ? ' ON ITS OWN' : ''}</div>
            <div className="say">{lateVerdictLine(p)}</div>
            {p.reason && <p>{p.reason}</p>}
            {p.evidence.length > 0 && <ul>{p.evidence.map((line) => <li key={line}>{line}</li>)}</ul>}
            <div className="hz-acts">
              <button type="button" className="hz-bb y" disabled={busy} onClick={() => void act('accept')}>{lateAcceptLabel(p)}</button>
              <button type="button" className="hz-bb" disabled={busy} onClick={() => void act('decline')}>No</button>
            </div>
          </>
        ) : (
          <>
            <div className="who">OPENCLAW · DIDN’T WORK</div>
            <p>{record.error || 'OpenClaw couldn’t check that.'}</p>
            <div className="hz-acts">
              <button type="button" className="hz-bb y" disabled={busy} onClick={() => void act('retry')}>Try again</button>
              <button type="button" className="hz-bb" disabled={busy} onClick={() => void act('decline')}>Dismiss</button>
            </div>
          </>
        )}
        {error && <div className="hz-err" role="alert">{error}</div>}
      </div>
    </div>
  );
}
