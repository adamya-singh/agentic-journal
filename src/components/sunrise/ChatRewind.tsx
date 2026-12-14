'use client';

// Rewinding a workspace chat to before one of his messages (lib/chat-rewind.ts): "Rewind to here" on each of his
// messages, the card that says what would go back (the chat, the workspace, or both; what this chat changed comes
// out, what he or anything else changed is left as is unless he says Put back), and the line with Undo after it.
// In the chat pane's own classes and inks; the dark theme turns them over as it does the rest of the pane.
import React from 'react';
import { chosenItems, listWords, type RewindChoice, type RewindPlanView } from '@/lib/chat-rewind';

export const REWIND_CSS = `
/* One message: its lines, and under them a row of actions (Copy; on his, Rewind), in one hover target. The row's
   height is always kept so nothing moves when it shows; it fades in on hover or focus, and stays on a touch screen. */
.srk-msg{flex:none;display:flex;flex-direction:column;gap:inherit;position:relative}
.srk-acts{flex:none;display:flex;align-items:center;gap:2px;height:24px;margin-top:-4px;opacity:0;transition:opacity .12s ease}
.srk-msg.you>.srk-acts{align-self:flex-end}
.srk-msg.openclaw>.srk-acts{align-self:flex-start;margin-left:-4px}
.srk-msg:hover>.srk-acts,.srk-msg:focus-within>.srk-acts,.srk-msg.menu-on>.srk-acts{opacity:1}
@media (hover:none){.srk-acts{opacity:.75}}
.srk-acts time{font:10.5px var(--mono);color:#8a6a52;margin-right:4px;white-space:nowrap}
.srp .srk-act{display:inline-grid;place-items:center;width:28px;height:24px;border:0;border-radius:8px;background:none;color:#8a6a52;cursor:pointer;padding:0}
.srp .srk-act:hover{color:#22130a;background:rgba(120,70,30,.09)}
.srp .srk-act[aria-disabled=true]{opacity:.4;cursor:default}
.srp .srk-act[aria-disabled=true]:hover{background:none;color:#8a6a52}
.srp .srk-act.done{color:var(--a)}
.srk-act:focus-visible{outline:2px solid var(--a);outline-offset:1px}
.rw-busy .srk-acts{visibility:hidden}
/* The right-click menu on a message, in the pane's own look. */
.srk{position:relative}
.srk-menu{position:absolute;z-index:30;min-width:176px;display:grid;padding:4px;border-radius:12px;border:1px solid rgba(40,22,10,.2);background:#fffdfa;box-shadow:0 12px 28px -14px rgba(60,30,10,.55)}
.srp .srk-menu button{display:flex;align-items:center;gap:9px;width:100%;padding:6px 10px;border:0;border-radius:8px;background:none;color:#22130a;font:500 13px var(--sans);text-align:left;cursor:pointer;outline:0}
.srp .srk-menu button:hover,.srp .srk-menu button:focus{background:rgba(120,70,30,.09)}
.srp .srk-menu button[aria-disabled=true]{color:#8a6a52;cursor:default}
.srk-menu button svg{flex:none;color:#8a6a52}
.cols-1 .srk-acts{opacity:.75}
.srp.cols-1 .srk-act{width:36px;height:32px}
.cols-1 .srk-acts{height:32px}
.srk-rwcut{flex:none;display:flex;align-items:center;gap:10px;margin:4px 0 0;font:500 9.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--a)}
.srk-rwcut::before,.srk-rwcut::after{content:"";flex:1;border-top:1px dashed color-mix(in srgb,var(--a) 55%,transparent)}
.srk-rw{flex:none;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin:0 14px 8px;padding:11px 14px;border:1px solid rgba(40,22,10,.22);border-radius:16px;background:#fffdfa;box-shadow:0 8px 20px -16px rgba(60,30,10,.5);max-height:55%;overflow:auto;overscroll-behavior:contain}
.srk-rw-h{display:flex;align-items:baseline;gap:10px}
.srk-rw-h b{font:600 14.5px/1.3 var(--sans);color:#22130a}
.srk-rw-h span{margin-left:auto;font:10.5px var(--mono);color:#8a6a52}
.srk-rw-opts{justify-self:start;display:flex;flex-wrap:wrap;gap:2px;margin:0;border:1px solid rgba(60,30,10,.18);border-radius:999px;padding:2px;background:#fff;min-width:0}
.srk-rw-opt{position:relative;flex:1 1 auto;padding:4px 12px;border-radius:999px;font:500 12.5px/1.4 var(--sans);text-align:center;white-space:nowrap;color:#6a4a32;cursor:pointer;transition:background .12s,color .12s}
.srk-rw-opt input{position:absolute;inset:0;opacity:0;margin:0;pointer-events:none}
.srk-rw-opt:hover{color:#22130a;background:rgba(120,70,30,.07)}
.srk-rw-opt.on,.srk-rw-opt.on:hover{background:#22130a;color:#fff6ec}
.srk-rw-opt:has(input:focus-visible){outline:2px solid var(--a);outline-offset:1px}
.srk-rw-opt.off{opacity:.42;cursor:default}
.srk-rw-opt.off:hover{background:none;color:#6a4a32}
.srk-rw-say{margin:-2px 0 0;font-size:12.5px;line-height:1.4;color:#4a2a14}
.srk-rw-say.dim{color:#8a6a52}
.srk-rw-what{display:grid;gap:3px;padding:8px 11px 9px;border-radius:12px;background:rgba(120,70,30,.06);font-size:12.5px;line-height:1.4;color:#4a2a14}
.srk-rw-what p{margin:0;display:grid;grid-template-columns:72px minmax(0,1fr);gap:8px}
.srk-rw-what p>i{font:500 9.5px/1.85 var(--mono);font-style:normal;letter-spacing:.08em;text-transform:uppercase;color:#8a6a52;white-space:nowrap}
.srk-rw-what p>span{min-width:0;overflow-wrap:anywhere}
.srk-rw-what p>span.none{color:#8a6a52}
.srk-rw-what.still>p:not(.srk-rw-kh)>span{color:#8a6a52}
.srk-rw-what.still .srk-rw-k{opacity:.5}
.srk-rw-what p.srk-rw-kh{margin-top:4px;padding-top:7px;border-top:1px solid rgba(60,30,10,.1)}
.srk-rw-kh>span{color:#8a6a52;font-size:12px}
.srk-rw-k{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:2px 0 2px 80px}
.srk-rw-k b{display:block;font:600 12.5px/1.35 var(--sans);color:#22130a;overflow-wrap:anywhere}
.srk-rw-k small{display:block;font-size:12px;line-height:1.35;color:#6a4a32}
.srk-rw-seg{display:inline-flex;border:1px solid rgba(60,30,10,.18);border-radius:999px;padding:2px;background:#fff}
.srp .srk-rw-seg button{border:0;background:none;border-radius:999px;padding:3px 10px;font:500 12px var(--sans);color:#6a4a32;cursor:pointer;white-space:nowrap}
.srp .srk-rw-seg button:hover{color:#22130a}
.srp .srk-rw-seg button:disabled{cursor:default}
.srp .srk-rw-seg button[aria-pressed=true]{background:#22130a;color:#fff6ec}
.srk-rw-seg button:focus-visible{outline:2px solid var(--a);outline-offset:1px}
.srk-rw-btns{display:flex;align-items:center;justify-content:flex-end;gap:14px;margin-top:2px}
.srk-rw-note{flex:1;min-width:0;margin:0;font-size:12px;line-height:1.4;color:#8a6a52}
.srp .srk-rw-btns .srk-send{height:34px}
.srk-rw .srk-back:focus-visible,.srk-rw .srk-send:focus-visible{outline:2px solid var(--a);outline-offset:2px}
/* While the card is open his words in the composer stay a few lines tall, so the cut stays in view above. */
.srk:has(>.srk-rw) .srk-foot .srk-box textarea{max-height:66px}
.srk-rwdone{flex:none;align-self:stretch;display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;margin-top:6px;padding:9px 12px;border-radius:12px;border:1px dashed color-mix(in srgb,var(--a) 45%,transparent);font-size:12.5px;line-height:1.4;color:#4a2a14}
.srk-rwdone span{flex:1;min-width:180px}
.srk-rwdone small{flex-basis:100%;font:10.5px var(--mono);color:#8a6a52}
.srp .srk-rwdone button{flex:none;font:600 12.5px var(--sans);color:#4a2a14;background:rgba(255,255,255,.75);border:1px solid color-mix(in srgb,var(--a) 30%,transparent);border-radius:999px;padding:3px 12px;cursor:pointer}
.srp .srk-rwdone button:hover{border-color:var(--a);background:#fff}
.srp .srk-rwdone button:disabled{opacity:.5;cursor:default}
.srk-rwdone button:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.cols-1 .srk-rw{margin:0 0 8px;padding:12px;max-height:40vh}
.cols-1 .srk-rw-what p{grid-template-columns:minmax(0,1fr);gap:0}
.cols-1 .srk-rw-opts{justify-self:stretch;border-radius:14px}
.cols-1 .srk-rw-opt{border-radius:11px;padding:7px 12px;font-size:14px}
.cols-1 .srk-rw-k{grid-template-columns:minmax(0,1fr);padding-left:0}
.cols-1 .srk-rw-k .srk-rw-seg{justify-self:start}
.srp.cols-1 .srk-rw-seg button{min-height:34px;padding:0 14px;font-size:14px}
.cols-1 .srk-rw-btns{position:sticky;bottom:-12px;gap:12px;margin:0 -12px -12px;padding:8px 12px 10px;background:#fffdfa;border-top:1px solid rgba(60,30,10,.1)}
.cols-1 .srk-rw-note{font-size:12px;line-height:1.35}
.srp.cols-1 .srk-rw-btns .srk-send{height:44px}
.srp.cols-1 .srk-rwdone button{min-height:40px;padding:0 16px}
.cols-1 .srk-rw-h span{display:none}
`;

export function RewindArrow({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.2 6.2A5.2 5.2 0 1 1 3 9.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M2.6 2.8v3.6h3.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A rewind he has opened and not yet done: the message, what it would do (once read), and what he picked. */
export interface RewindFlow {
  index: number;
  when: string;
  messages: number;
  plan: RewindPlanView | null;
  error: string | null;
  choice: RewindChoice;
  putBack: string[];
  busy: boolean;
}

const OPTIONS: { id: RewindChoice; words: string }[] = [
  { id: 'both', words: 'The chat and the workspace' },
  { id: 'chat', words: 'The chat only' },
  { id: 'work', words: 'The workspace only' },
];

const messagesWords = (n: number) => `${n} ${n === 1 ? 'message leaves' : 'messages leave'} the chat`;

/** The card between the chat and the composer while he picks what goes back. Esc or Cancel leaves it. */
export function RewindCard({ flow, onChoose, onKeep, onCancel, onRewind }: {
  flow: RewindFlow;
  onChoose: (choice: RewindChoice) => void;
  onKeep: (key: string, putBack: boolean) => void;
  onCancel: () => void;
  onRewind: () => void;
}) {
  const ref = React.useRef<HTMLElement>(null);
  const { plan, choice, when } = flow;
  const ws = plan?.workspace;
  const available = !!ws?.available;
  const chosen = ws && ws.available ? chosenItems(ws, flow.putBack) : [];
  const nothing = chosen.length === 0;
  const n = plan?.messages ?? flow.messages;

  // Esc leaves the card from anywhere in the pane; the first choice has the focus when it opens.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onCancel(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);
  React.useEffect(() => { ref.current?.querySelector<HTMLInputElement>('input:checked')?.focus({ preventScroll: true }); }, [plan !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = !plan ? 'Looking at what changed in the workspace since…'
    : choice === 'chat' ? `${messagesWords(n)}. The workspace stays as it is.`
      : choice === 'work' ? (nothing ? 'Nothing in the workspace to put back.' : `The chat stays whole. The workspace goes back to ${when}.`)
        : nothing ? `${messagesWords(n)}. Nothing in the workspace to put back.` : `${messagesWords(n)}, and the workspace goes back to ${when}.`;
  const out = chosen.filter((i) => i.change === 'out').map((i) => i.name);
  const back = chosen.filter((i) => i.change !== 'out').map((i) => (i.change === 'changed' ? `${i.name}, as it was` : i.name));
  const kept = ws && ws.available ? ws.items.filter((i) => i.owner !== 'chat') : [];
  const still = choice === 'chat';
  const canRewind = !!plan && !plan.working && !flow.busy && !(choice === 'work' && nothing) && !(choice !== 'chat' && !available);

  return (
    <section className="srk-rw" aria-label="Rewind this chat" ref={ref}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); onCancel(); } }} onKeyUp={(e) => e.stopPropagation()}>
      <div className="srk-rw-h"><b>Rewind to {when}</b><span>Esc to cancel</span></div>
      <fieldset className="srk-rw-opts">
        <legend className="sr-only">What to put back</legend>
        {OPTIONS.map((o) => {
          const off = !plan || (o.id !== 'chat' && !available) || (o.id === 'work' && nothing && choice !== 'work');
          return (
            <label key={o.id} className={`srk-rw-opt${choice === o.id ? ' on' : ''}${off ? ' off' : ''}`}
              title={off && plan ? (available ? 'Nothing this chat changed in the workspace since' : ws && !ws.available ? ws.reason : '') : undefined}>
              <input type="radio" name="rw-choice" value={o.id} checked={choice === o.id} disabled={off} onChange={() => onChoose(o.id)} />
              {o.words}
            </label>
          );
        })}
      </fieldset>
      <p className="srk-rw-say" aria-live="polite">{say}</p>
      {ws && !ws.available && <p className="srk-rw-say dim">{ws.reason}</p>}
      {plan?.working && <p className="srk-err" role="alert">OpenClaw is working in this chat. Stop it, or wait for its answer, before you rewind.</p>}
      {ws && ws.available && (
        <div className={`srk-rw-what${still ? ' still' : ''}`}>
          <p><i>Out</i>{!still && out.length ? <span>{listWords(out)}</span> : <span className="none">Nothing</span>}</p>
          <p><i>Back</i>{!still && back.length ? <span>{listWords(back)}</span> : <span className="none">Nothing</span>}</p>
          {ws.notCovered.length > 0 && (
            <p><i>Not covered</i><span>{listWords(ws.notCovered.map((p) => p.split('/').pop() ?? p))} changed since, but {ws.notCovered.length === 1 ? 'it is' : 'they are'} over 25 MB or locked, so {ws.notCovered.length === 1 ? 'it was' : 'they were'} not kept and {ws.notCovered.length === 1 ? 'stays' : 'stay'} as {ws.notCovered.length === 1 ? 'it is' : 'they are'}.</span></p>
          )}
          {kept.length > 0 && <p className="srk-rw-kh"><i>Left as is</i><span>Changed since by you or outside this chat</span></p>}
          {kept.map((k) => {
            const putBack = !still && flow.putBack.includes(k.key);
            return (
              <div key={k.key} className="srk-rw-k">
                <span><b>{k.name}</b>{k.why && <small>{k.why}</small>}</span>
                <span className="srk-rw-seg" role="group" aria-label={`${k.name}: keep it or put it back`}>
                  <button type="button" aria-pressed={!putBack} disabled={still} onClick={() => onKeep(k.key, false)}>Keep it</button>
                  <button type="button" aria-pressed={putBack} disabled={still} onClick={() => onKeep(k.key, true)}>Put back</button>
                </span>
              </div>
            );
          })}
        </div>
      )}
      {flow.error && <p className="srk-err" role="alert">{flow.error}</p>}
      <div className="srk-rw-btns">
        <p className="srk-rw-note">{plan?.outward ?? ''}</p>
        <button type="button" className="srk-back" onClick={onCancel}>Cancel</button>
        <button type="button" className="srk-send" disabled={!canRewind} onClick={onRewind}>{flow.busy ? 'Rewinding…' : 'Rewind'}</button>
      </div>
    </section>
  );
}

/** After a rewind: what it did, with Undo until his next message in this chat. */
export function RewindDoneLine({ words, undoing, onUndo }: { words: string; undoing: boolean; onUndo: () => void }) {
  return (
    <div className="srk-rwdone" role="status">
      <span>{words}</span>
      <button type="button" disabled={undoing} onClick={onUndo}>{undoing ? 'Undoing…' : 'Undo'}</button>
      <small>Undo stays here until you send your next message in this chat.</small>
    </div>
  );
}

function CopyIcon({ done }: { done?: boolean }) {
  return done
    ? <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    : <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

/** Puts text on the clipboard; where the page may not use the clipboard API, the old way. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* the old way below */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

/** What Rewind says while it cannot be pressed. */
export const REWIND_WORKING = 'OpenClaw is working in this chat. Stop it, or wait for its answer, to rewind.';

/** The row under a message: Copy, and on his messages the time and Rewind to here. */
export function MessageActs({ text, when, onRewind, working }: { text: string; when?: string; onRewind?: () => void; working?: boolean }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className="srk-acts">
      {when && <time>{when}</time>}
      <button type="button" className={`srk-act${copied ? ' done' : ''}`} title={copied ? 'Copied' : 'Copy'} aria-label={copied ? 'Copied' : 'Copy'}
        onClick={() => { void copyText(text).then((ok) => setCopied(ok)); }}>
        <CopyIcon done={copied} />
      </button>
      {onRewind && (
        <button type="button" className="srk-act" title={working ? REWIND_WORKING : 'Rewind to here'} aria-label="Rewind to here" aria-disabled={working || undefined}
          onClick={() => { if (!working) onRewind(); }}>
          <RewindArrow size={14} />
        </button>
      )}
    </div>
  );
}

export interface MenuAt { x: number; y: number; index: number }

/**
 * The menu a right-click on one of his messages opens, at the pointer and inside the pane and the window: Copy and
 * Rewind to here. Arrow keys move, Enter presses, Esc, a click elsewhere or a scroll closes it.
 */
export function MessageMenu({ at, host, text, working, onRewind, onClose }: {
  at: MenuAt; host: HTMLElement; text: string; working: boolean; onRewind: () => void; onClose: () => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [place, setPlace] = React.useState<{ left: number; top: number } | null>(null);
  React.useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const box = host.getBoundingClientRect();
    const right = Math.min(box.right, window.innerWidth) - 6;
    const bottom = Math.min(box.bottom, window.innerHeight) - 6;
    const left = Math.max(Math.max(box.left, 0) + 6, Math.min(at.x, right - menu.offsetWidth));
    const top = Math.max(Math.max(box.top, 0) + 6, at.y + menu.offsetHeight > bottom ? at.y - menu.offsetHeight : at.y);
    setPlace({ left: left - box.left, top: top - box.top });
  }, [at, host]);
  // Once it is placed (and so can take the focus), the first item has it.
  const placed = place !== null;
  React.useEffect(() => { if (placed) ref.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true }); }, [placed]);
  React.useEffect(() => {
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const scrolled = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener('mousedown', away, true);
    document.addEventListener('contextmenu', away, true);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', away, true);
      document.removeEventListener('contextmenu', away, true);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
  };
  return (
    <div className="srk-menu" role="menu" aria-label="This message" ref={ref} onKeyDown={onKeyDown} onKeyUp={(e) => e.stopPropagation()}
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      <button type="button" role="menuitem" onClick={() => { void copyText(text); onClose(); }}><CopyIcon />Copy</button>
      <button type="button" role="menuitem" aria-disabled={working || undefined} title={working ? REWIND_WORKING : undefined}
        onClick={() => { if (working) return; onClose(); onRewind(); }}><RewindArrow size={14} />Rewind to here</button>
    </div>
  );
}
