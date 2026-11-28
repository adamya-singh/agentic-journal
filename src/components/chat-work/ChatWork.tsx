'use client';

// What OpenClaw is doing, or did, in one turn of a chat: its tool calls and thoughts as a short list of steps
// (lib/chat-steps.ts). While the turn is out the list grows as steps start, the one that runs shows its command
// and a clock, and only the last few show. Once the answer is there the list folds to one line above it.
// Pressing a step shows its command and what came back. Every OpenClaw chat in the Journal draws it.
import React from 'react';
import { clockWords, spanWords, type ChatLive, type ChatStep, type ChatWork } from '@/lib/chat-steps';

/** The stylesheet, written out with one surface's colours so a stylesheet of literals (lib/dark-css.ts) can turn it. */
export function chatWorkCss(root: string, c: { ink: string; mid: string; dim: string; line: string; accent: string; fail: string; term: string; termInk: string; mono: string }): string {
  return `
${root} .ocw{align-self:stretch;display:grid;grid-template-columns:minmax(0,1fr);gap:2px;min-width:0}
${root} .ocw-head{display:flex;align-items:center;gap:8px;width:100%;min-height:24px;padding:2px 0;border:0;background:none;text-align:left;cursor:pointer;font:500 12px ${c.mono};color:${c.mid};font-variant-numeric:tabular-nums}
${root} .ocw-head b{font-weight:500;color:${c.ink}}
${root} .ocw-head .bad{color:${c.fail}}
${root} .ocw-head .chev{margin-left:auto;font-size:9px;color:${c.dim};transition:transform .15s}
${root} .ocw.open .ocw-head .chev{transform:rotate(90deg)}
${root} .ocw-head:focus-visible,${root} .ocw-row:focus-visible,${root} .ocw-more:focus-visible{outline:2px solid ${c.accent};outline-offset:2px;border-radius:4px}
${root} .ocw-spin{flex:none;box-sizing:border-box;width:11px;height:11px;border-radius:50%;border:1.6px solid ${c.line};border-top-color:${c.accent};animation:ocw-spin .8s linear infinite}
${root} .ocw-steps{display:grid;grid-template-columns:minmax(0,1fr);margin:0 0 0 5px;padding:2px 0 2px 13px;border-left:1px solid ${c.line};list-style:none;min-width:0}
${root} .ocw-steps li{min-width:0;margin:0;padding:0;list-style:none}
${root} .ocw-more{margin:1px 0 3px;padding:0;border:0;background:none;cursor:pointer;font:11.5px ${c.mono};color:${c.dim};text-decoration:underline;text-underline-offset:3px}
${root} .ocw-row{display:grid;grid-template-columns:14px minmax(0,1fr) auto;gap:8px;align-items:baseline;width:100%;padding:3px 0;border:0;background:none;text-align:left;cursor:pointer;font-size:.93em;line-height:1.4;color:${c.mid}}
${root} .ocw-row .g{font:500 11px/1 ${c.mono};font-style:normal;text-align:center;color:${c.dim}}
${root} .ocw-row .t{min-width:0;overflow-wrap:anywhere}
${root} .ocw-row:hover .t{text-decoration:underline;text-underline-offset:3px}
${root} .ocw-row .t small{margin-left:7px;font:10.5px ${c.mono};color:${c.dim}}
${root} .ocw-row .d{font:11px ${c.mono};color:${c.dim};font-variant-numeric:tabular-nums;white-space:nowrap}
${root} .ocw-step[data-s="run"] .ocw-row{color:${c.ink}}
${root} .ocw-step[data-s="run"] .g{align-self:center;justify-self:center}
${root} .ocw-step[data-s="fail"] .g,${root} .ocw-step[data-s="fail"] .d{color:${c.fail}}
${root} .ocw-step[data-s="fail"] .t{color:${c.ink}}
${root} .ocw-cmd{display:block;margin:1px 0 4px 22px;padding:0;background:none;font:11.5px/1.45 ${c.mono};color:${c.dim};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${root} .ocw-cmd::before{content:"$ ";color:${c.accent}}
${root} .ocw-step pre{margin:2px 0 6px 22px;padding:8px 10px;border-radius:9px;background:${c.term};color:${c.termInk};font:11.5px/1.5 ${c.mono};white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto}
${root} .ocw-step pre b{display:block;margin-bottom:5px;font-weight:500;opacity:.62}
${root} .ocw-step pre i{font-style:normal;opacity:.55}
${root} .ocw.tight .ocw-head{font-size:11px}
${root} .ocw.tight .ocw-row{grid-template-columns:12px minmax(0,1fr) auto;gap:7px}
${root} .ocw.tight .ocw-row .t small{display:none}
${root} .ocw.tight .ocw-steps{padding-left:10px}
${root} .ocw.tight .ocw-cmd,${root} .ocw.tight .ocw-step pre{margin-left:19px;font-size:11px}
@keyframes ocw-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){${root} .ocw-spin{animation:none}}
`;
}

const GLYPH: Record<ChatStep['state'], string> = { run: '', ok: '✓', fail: '✕', left: '↷', cut: '–' };

function stepTime(step: ChatStep, now: number): string {
  if (step.kind === 'thought') return '';
  if (step.end === null) return clockWords(now - step.at);
  const took = spanWords(step.end - step.at);
  return step.state === 'fail' ? `failed · ${took}` : step.state === 'left' ? `left running · ${took}` : step.state === 'cut' ? 'stopped' : took;
}

function Step({ step, now, open, onToggle }: { step: ChatStep; now: number; open: boolean; onToggle: () => void }) {
  const running = step.state === 'run';
  const more = !!(step.cmd || step.out);
  return (
    <li className="ocw-step" data-s={step.state}>
      <button type="button" className="ocw-row" onClick={onToggle} aria-expanded={more ? open : undefined} title={more ? (open ? 'Hide what it ran' : 'Show what it ran and what came back') : undefined}>
        {running ? <i className="g ocw-spin" aria-label="running" /> : <i className="g" aria-hidden="true">{GLYPH[step.state]}</i>}
        <span className="t">{step.title}<small>{step.kind === 'thought' ? 'thought' : step.tool}</small></span>
        <span className="d">{stepTime(step, now)}</span>
      </button>
      {running && !open && step.cmd && <code className="ocw-cmd">{step.cmd}</code>}
      {open && more && (
        <pre>
          {step.cmd && <b>$ {step.cmd}</b>}
          {step.out ?? (running ? <i>running…</i> : step.kind === 'tool' ? <i>nothing came back</i> : null)}
        </pre>
      )}
    </li>
  );
}

function useOpened(): [Set<string>, (id: string) => void] {
  const [opened, setOpened] = React.useState<Set<string>>(() => new Set());
  const toggle = React.useCallback((id: string) => setOpened((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; }), []);
  return [opened, toggle];
}

/** The turn that is out. `tail` is how many of its latest steps show until he asks for the earlier ones. */
export function LiveWork({ live, tail = 4, tight }: { live: ChatLive; tail?: number; tight?: boolean }) {
  // The clock runs on the server's time: the steps' moments are its, and this device's clock may differ.
  const skew = React.useMemo(() => live.now - Date.now(), [live.now]);
  const [now, setNow] = React.useState(() => live.now);
  React.useEffect(() => {
    setNow(Date.now() + skew);
    const timer = window.setInterval(() => setNow(Date.now() + skew), 1000);
    return () => window.clearInterval(timer);
  }, [skew]);
  const [all, setAll] = React.useState(false);
  const [opened, toggle] = useOpened();
  const { steps } = live;
  const calls = steps.filter((s) => s.kind === 'tool').length;
  const running = steps.some((s) => s.state === 'run');
  const early = all ? 0 : Math.max(0, steps.length - tail);
  const what = steps.length === 0 ? 'Starting' : !running && live.said ? 'Writing the answer' : 'Working';
  return (
    <div className={`ocw live${all ? ' open' : ''}${tight ? ' tight' : ''}`} role="status" aria-label={`OpenClaw is working${calls ? `, step ${calls}` : ''}`}>
      <button type="button" className="ocw-head" onClick={() => setAll((was) => !was)} disabled={steps.length <= tail} style={steps.length <= tail ? { cursor: 'default' } : undefined}>
        <i className="ocw-spin" aria-hidden="true" />
        <b>{what}</b>
        <span>{clockWords(now - live.since)}{calls > 0 && ` · step ${calls}`}</span>
      </button>
      {steps.length > 0 && (
        <ol className="ocw-steps">
          {early > 0 && <li><button type="button" className="ocw-more" onClick={() => setAll(true)}>{early} earlier step{early === 1 ? '' : 's'}</button></li>}
          {steps.slice(early).map((step) => <Step key={step.id} step={step} now={now} open={opened.has(step.id)} onToggle={() => toggle(step.id)} />)}
        </ol>
      )}
    </div>
  );
}

/** A finished turn's steps, folded to one line above its answer. */
export const DoneWork = React.memo(function DoneWork({ work, tight }: { work: ChatWork; tight?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [opened, toggle] = useOpened();
  const calls = work.steps.filter((s) => s.kind === 'tool').length;
  const failed = work.steps.filter((s) => s.state === 'fail').length;
  return (
    <div className={`ocw${open ? ' open' : ''}${tight ? ' tight' : ''}`}>
      <button type="button" className="ocw-head" onClick={() => setOpen((was) => !was)} aria-expanded={open}>
        <span>
          {calls > 0 ? `Worked for ${spanWords(work.ms)} · ${calls} step${calls === 1 ? '' : 's'}` : `Thought for ${spanWords(work.ms)}`}
          {failed > 0 && <> · <span className="bad">{failed} failed</span></>}
          {work.unanswered && ' · no answer'}
        </span>
        <span className="chev" aria-hidden="true">▶</span>
      </button>
      {open && (
        <ol className="ocw-steps">
          {work.steps.map((step) => <Step key={step.id} step={step} now={0} open={opened.has(step.id)} onToggle={() => toggle(step.id)} />)}
        </ol>
      )}
    </div>
  );
}, (was, now) => was.tight === now.tight && workKey(was.work) === workKey(now.work));

/** Enough of a turn's steps to tell whether what is drawn is still right, without comparing them all. */
export function workKey(work: ChatWork | undefined): string {
  return work ? `${work.steps.length}:${work.ms}:${work.steps[work.steps.length - 1]?.id ?? ''}:${work.unanswered ? 'u' : ''}` : '';
}
