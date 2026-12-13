'use client';

// The task brief, in two sizes: the Tether card that rides beside a task, and the full brief window.
import React from 'react';
import { Markdown as Md } from '../markdown/Markdown';
import type { BriefAction, BriefLink, BriefRelated, BriefSource, TaskBrief } from '@/lib/task-brief';
import { confirmText, runBriefAction } from './brief-actions';
import { CHAT_CSS } from './BriefChat';
import { CardSessions, SESSIONS_CSS } from './CardSessions';

export const BRIEF_CSS = `
.hzb{color:var(--hz-ink);font:13.5px/1.5 var(--hz-sans)}
.hzb a{color:var(--hz-em)}
.hzb-eyebrow{display:flex;flex-wrap:wrap;gap:4px 8px;font:500 10.5px var(--hz-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--hz-dim)}
.hzb-eyebrow{align-items:center}
.hzb-eyebrow b{font-weight:600;color:#1b0d05;background:var(--hz-em);border-radius:6px;padding:2px 8px}
.hzb-ttl{margin:10px 0 2px;font:italic 400 30px/1.03 var(--hz-serif);text-wrap:balance}
.hzb-full{margin:0;font-size:12.5px;color:var(--hz-dim)}
.hzb-when{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}
.hzb-zc{font:500 12px var(--hz-mono);padding:3px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.22);white-space:nowrap}
.hzb-zc.hold{border-color:#ff5a1f;color:#ff8a5c;background:#120a06}
.hzb-zc.ignition{background:#fff6ec;color:#1b0d05;border-color:#fff6ec;box-shadow:0 0 14px 2px rgba(255,179,122,.35)}
.hzb-zc.climb{background:rgba(255,255,255,.88);color:#10213a;border-color:transparent}
.hzb-zc.undated{border-style:dashed}
.hzb-where{font-size:12.5px;color:var(--hz-dim)}
.hzb-note{margin:6px 0 0;font-size:12.5px;color:var(--hz-dim)}
.hzb-stakes{margin:10px 0 0;color:#dfe5ee}
.hzb-next{margin-top:14px;border:1px solid rgba(255,190,120,.3);background:radial-gradient(140% 120% at 0% 0%,rgba(255,154,60,.2),rgba(255,154,60,.04) 60%);border-radius:16px;padding:14px}
.hzb-lab{font:500 10px var(--hz-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--hz-em)}
.hzb-go{display:inline-flex;align-items:center;gap:8px;margin-top:8px;background:linear-gradient(180deg,#ffd9a0,#ff9a3c);color:#1b0d05;border:0;border-radius:12px;padding:10px 15px;font:600 14px var(--hz-sans);text-decoration:none;cursor:pointer;max-width:100%;text-align:left;box-shadow:0 10px 30px -10px rgba(255,140,50,.75),inset 0 1px 0 rgba(255,255,255,.6)}
.hzb a.hzb-go{color:#1b0d05}
.hzb-go:hover{filter:brightness(1.05)}
.hzb-next p{margin:8px 0 0;font-size:13px;color:#d6dde8}
.hzb-sec{margin-top:16px}
.hzb-sec>h4{margin:0 0 7px;font:500 10px var(--hz-mono);letter-spacing:.14em;text-transform:uppercase;color:#8d98aa}
.hzb-flags{display:grid;gap:7px}
.hzb-flag{display:grid;grid-template-columns:12px minmax(0,1fr);gap:8px;font-size:13px;line-height:1.45;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.13)}
.hzb-flag i{width:9px;height:9px;border-radius:50%;margin-top:5px}
.hzb-flag.warn{border-color:rgba(255,90,31,.45)} .hzb-flag.warn i{background:#ff5a1f}
.hzb-flag.info i{background:#8fb6ec}
.hzb-flag.gap{border-style:dashed} .hzb-flag.gap i{border:1.5px dashed #c9b8a6}
.hzb-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:5px 14px;margin:0;font-size:13px}
.hzb-facts dt{color:var(--hz-dim);font:12px var(--hz-mono);padding-top:1px}
.hzb-facts dd{margin:0;min-width:0;overflow-wrap:anywhere}
.hzb-steps{list-style:none;margin:0;padding:0;display:grid;gap:5px;font-size:13px}
.hzb-steps li{display:grid;grid-template-columns:16px minmax(0,1fr);gap:8px}
.hzb-steps li::before{content:"";width:12px;height:12px;border:1.5px solid rgba(255,255,255,.22);border-radius:3px;margin-top:3px}
.hzb-steps li.done::before{background:#7fd1b9;border-color:#7fd1b9}
.hzb-steps li.done{color:var(--hz-dim);text-decoration:line-through}
.hzb-links{display:flex;flex-wrap:wrap;gap:6px}
.hzb-lk{display:inline-flex;gap:6px;align-items:baseline;font-size:12.5px;color:var(--hz-ink)!important;text-decoration:none;border:1px solid rgba(255,255,255,.22);border-radius:8px;padding:4px 9px;background:rgba(255,255,255,.045);max-width:100%}
.hzb-lk:hover{border-color:#ffd2a8}
.hzb-lk small{font:10px var(--hz-mono);color:var(--hz-dim);text-transform:uppercase;letter-spacing:.08em}
.hzb-lk span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hzb-rel{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.hzb-rel button{display:grid;grid-template-columns:10px minmax(0,1fr) auto;gap:9px;align-items:center;width:100%;font:13px var(--hz-sans);color:var(--hz-ink);text-align:left;background:transparent;border:0;padding:4px 6px;border-radius:7px;cursor:pointer}
.hzb-rel button:hover,.hzb-rel button:focus-visible{background:rgba(255,255,255,.06);outline:none}
.hzb-rel em{font:normal 11px var(--hz-mono);color:#6f7b8d;margin-left:6px}
.hzb-rel .d{font:11px var(--hz-mono);color:var(--hz-dim);white-space:nowrap}
.hzb-dot{width:9px;height:9px;border-radius:50%;border:1.5px solid var(--hz-dim);box-sizing:border-box}
.hzb-dot.done{background:#7fd1b9;border-color:#7fd1b9}
.hzb-dot.over{background:#ff5a1f;border-color:#ff5a1f}
.hzb-dot.target{background:#ffd2a8;border-color:#ffd2a8}
.hzb-run{display:flex;overflow-x:auto;padding:4px 0 2px}
.hzb-run button{flex:1 0 88px;min-width:88px;position:relative;padding:18px 8px 0 0;font:11.5px/1.3 var(--hz-sans);color:var(--hz-ink);text-align:left;background:transparent;border:0;cursor:pointer}
.hzb-run button::before{content:"";position:absolute;left:0;right:0;top:7px;height:1.5px;background:rgba(255,255,255,.22)}
.hzb-run button:first-child::before{left:6px}
.hzb-run .hzb-dot{position:absolute;top:3px;left:2px;background:#0a0f1b}
.hzb-run .hzb-dot.done{background:#7fd1b9} .hzb-run .hzb-dot.over{background:#ff5a1f} .hzb-run .hzb-dot.target{background:#ffd2a8}
.hzb-run b{display:block;font-weight:500}
.hzb-run span{font:10.5px var(--hz-mono);color:var(--hz-dim)}
.hzb-run .target b{color:#ffd2a8}
.hzb-run button:hover b{text-decoration:underline}
.hzb details{border-top:1px solid rgba(255,255,255,.13);padding-top:10px;margin-top:14px}
.hzb summary{cursor:pointer;font:500 10.5px var(--hz-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--hz-dim);list-style:none}
.hzb summary::-webkit-details-marker{display:none}
.hzb summary::before{content:"▸ ";color:#ffd2a8}
.hzb details[open] summary::before{content:"▾ "}
.hzb-imgs{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.hzb-imgs a{display:block;max-width:100%}
.hzb-imgs img{display:block;max-width:100%;max-height:160px;border-radius:6px;border:1px solid rgba(255,255,255,.12);object-fit:contain;background:rgba(0,0,0,.25)}
.hzb-md{font-size:13px;color:#d6dde8;margin-top:8px;line-height:1.55;overflow-wrap:anywhere}
.hzb-md p,.hzb-md ul,.hzb-md ol{margin:6px 0}
.hzb-md ul,.hzb-md ol{padding-left:18px}
.hzb-md strong{color:var(--hz-ink)}
.hzb-md{--foreground:#d6dde8;--background:rgba(0,0,0,.22);--muted:rgba(255,255,255,.08);--muted-foreground:#a9b4c4;--border:rgba(255,255,255,.14);--sidebar:rgba(255,255,255,.04);--primary:#ffd2a8;--primary-foreground:#1b0d05;--jmd-term:rgba(0,0,0,.42);--jmd-term-ink:#dfe6f0}
.hzb-raw{white-space:pre-wrap;word-break:break-word;font:11.5px/1.5 var(--hz-mono);color:var(--hz-dim);background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.13);border-radius:8px;padding:10px;margin:8px 0 0;max-height:260px;overflow:auto}
.hzb-hist{list-style:none;margin:8px 0 0;padding:0;font-size:12.5px;display:grid;gap:3px}
.hzb-hist li{display:grid;grid-template-columns:56px minmax(0,1fr);gap:8px}
.hzb-hist time{font:11.5px var(--hz-mono);color:var(--hz-dim)}
.hzb-foot{display:flex;flex-wrap:wrap;gap:6px;margin-top:16px;padding-top:12px;border-top:1px solid rgba(255,255,255,.13)}
.hzb-fb{font:500 12px var(--hz-mono);border:1px solid rgba(255,255,255,.22);background:transparent;border-radius:999px;padding:4px 12px;cursor:pointer;color:var(--hz-ink)}
.hzb-fb:hover,.hzb-fb:focus-visible{border-color:#ffd2a8;outline:none}
.hzb-fb:disabled{opacity:.5;cursor:default}
.hzb-more{background:transparent;border:0;color:#ffd2a8;font:500 12.5px var(--hz-sans);cursor:pointer;padding:0}
.hzb-cardfoot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px}
.hzb-x{position:absolute;top:12px;right:12px;width:30px;height:30px;border-radius:50%;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.35);cursor:pointer;color:#dfe5ee;font-size:16px;line-height:1;transition:transform .2s,border-color .2s}
.hzb-x:hover{transform:rotate(90deg)}
.hzb-x:hover,.hzb-x:focus-visible{color:var(--hz-ink);border-color:#ffd2a8;outline:none}
.hzb-loading{font-size:13px;color:var(--hz-dim);padding:6px 0}
.hzb-oc{display:inline-block;font:10px/1.5 var(--hz-mono);letter-spacing:.04em;color:#e2b88f;border:1px dashed rgba(255,210,168,.45);border-radius:5px;padding:0 5px;margin-left:6px;white-space:nowrap;vertical-align:1px}
.hzb-agent{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-top:12px;font:12px/1.45 var(--hz-sans);color:var(--hz-dim)}
.hzb-agent b{font:500 10.5px var(--hz-mono);letter-spacing:.12em;text-transform:uppercase;color:#e2b88f}
.hzb-agent .pulse{width:7px;height:7px;border-radius:50%;background:#ffd2a8;animation:hzb-pulse 1.4s ease-in-out infinite}
@keyframes hzb-pulse{50%{opacity:.25}}
.hzb-agent button{font:500 11px var(--hz-mono);border:1px solid rgba(255,255,255,.22);background:transparent;border-radius:999px;padding:2px 10px;cursor:pointer;color:var(--hz-ink)}
.hzb-agent button:hover,.hzb-agent button:focus-visible{border-color:#ffd2a8;outline:none}
.hzb-act{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:7px}
.hzb-act button{font:500 12px var(--hz-sans);border-radius:999px;padding:3px 11px;cursor:pointer;border:1px solid rgba(255,210,168,.55);background:transparent;color:#ffd2a8}
.hzb-act button.y{background:#ffd2a8;color:#1b0d05;border-color:#ffd2a8}
.hzb-act button:disabled{opacity:.5;cursor:default}
.hzb-act span{font-size:12.5px;color:var(--hz-ink)}
.hzb-act .ok{color:#7fd1b9;font:500 12px var(--hz-sans)}
.hzb-act .err{color:#ff8a5c;font-size:12px;width:100%}
.hzb-act pre{width:100%;margin:2px 0 0;white-space:pre-wrap;font:11.5px/1.45 var(--hz-mono);color:var(--hz-dim);max-height:140px;overflow:auto}
@media (prefers-reduced-motion:reduce){.hzb-agent .pulse{animation:none}}
` + CHAT_CSS + SESSIONS_CSS;

export interface BriefActions {
  onGoto: (taskId: string) => void;
  onDone: () => void;
  onLetGo?: () => void;
  busy?: boolean;
  /** Ask OpenClaw to fill this brief again. */
  onRefresh?: () => void;
  /** A suggested action ran: record it and reload. */
  onActionDone?: (actionId: string) => void;
}

const SRC_LABEL: Partial<Record<BriefSource, string>> = { canvas: 'canvas', email: 'email', web: 'web', journal: 'journal', notes: 'notes', jobs: 'jobs' };

/** Marks a line OpenClaw added: where it read it, or that it is its own guess. */
function Oc({ item }: { item: { oc?: true; src: BriefSource } }) {
  if (!item.oc) return null;
  const read = SRC_LABEL[item.src];
  return (
    <span className="hzb-oc" title={read ? `OpenClaw read this in ${read}` : 'OpenClaw’s inference, not something it read. May be wrong.'}>
      {read ? `OpenClaw · ${read}` : 'OpenClaw guess'}
    </span>
  );
}

function ago(iso: string | null): string {
  if (!iso) return '';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

/** Where OpenClaw's background fill stands for this task. */
function AgentStatus({ brief, onRefresh, compact }: { brief: TaskBrief; onRefresh?: () => void; compact?: boolean }) {
  const a = brief.agent;
  if (!a) return null;
  const working = a.status === 'queued' || a.status === 'running';
  if (compact && !working) return null;
  return (
    <div className="hzb-agent" role="status">
      {working && <i className="pulse" aria-hidden="true" />}
      <b>OpenClaw</b>
      {a.status === 'running' && <span>is reading Canvas, email and your journal for this…</span>}
      {a.status === 'queued' && <span>will fill this in shortly.</span>}
      {a.status === 'done' && <span>{a.summary ? `${a.summary} · ` : ''}{ago(a.finishedAt)}</span>}
      {a.status === 'failed' && <span>couldn’t fill this in{a.error ? `: ${a.error}` : '.'}</span>}
      {!compact && !working && onRefresh && (
        <button type="button" onClick={onRefresh}>{a.status === 'failed' ? 'Retry' : 'Refresh'}</button>
      )}
    </div>
  );
}

/** A suggested fix: press, confirm, done. */
function FlagAction({ action, brief, onActionDone }: { action: BriefAction; brief: TaskBrief; onActionDone?: (id: string) => void }) {
  const [phase, setPhase] = React.useState<'idle' | 'confirm' | 'running' | 'done'>(action.done ? 'done' : 'idle');
  const [error, setError] = React.useState<string | null>(null);
  if (phase === 'done') return <div className="hzb-act"><span className="ok">Done: {action.label}</span></div>;
  const run = async () => {
    setPhase('running');
    setError(null);
    try {
      await runBriefAction(action, brief);
      setPhase('done');
      onActionDone?.(action.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t work.');
      setPhase('confirm');
    }
  };
  return (
    <div className="hzb-act">
      {phase === 'idle' ? (
        <button type="button" onClick={() => setPhase('confirm')}>{action.label}</button>
      ) : (
        <>
          <span>{confirmText(action, brief)}</span>
          <button type="button" className="y" disabled={phase === 'running'} onClick={() => void run()}>{phase === 'running' ? 'Working…' : 'Confirm'}</button>
          <button type="button" disabled={phase === 'running'} onClick={() => { setPhase('idle'); setError(null); }}>Cancel</button>
          {action.kind === 'save-notes' && <pre>{action.markdown}</pre>}
          {error && <span className="err" role="alert">{error}</span>}
        </>
      )}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  assessment: 'Online assessment', exam: 'Exam', assignment: 'Assignment', 'catch-up': 'Missed class', presentation: 'Presentation',
  reading: 'Reading', build: 'Build', errand: 'Errand', plan: 'Plan', task: 'Task',
};
const LINK_KIND: Record<BriefLink['kind'], string> = {
  start: 'start', canvas: 'canvas', slides: 'slides', email: 'email', posting: 'posting', app: 'journal', link: 'link',
};

const isInternal = (href: string) => href.startsWith('/');

function Head({ brief }: { brief: TaskBrief }) {
  const w = brief.when;
  const zone = w.zone === 'hold' ? 'hold' : w.zone;
  return (
    <>
      <div className="hzb-eyebrow">
        <b>{KIND_LABEL[brief.kind] ?? brief.kind}</b>
        <span>{brief.course?.name ?? brief.group}</span>
        {brief.course?.code && <span>{brief.course.code}</span>}
      </div>
      <h3 className="hzb-ttl">{brief.short}</h3>
      {brief.title !== brief.short && <p className="hzb-full">{brief.title}</p>}
      <div className="hzb-when">
        <span className={`hzb-zc ${zone}`}>{w.day}{w.left ? ` · ${w.left}` : ''}</span>
        {w.implied && <span className="hzb-zc undated">assumed</span>}
        {w.where && <span className="hzb-where">{w.where}{w.whereOc && <span className="hzb-oc" title="OpenClaw found this">OpenClaw</span>}</span>}
      </div>
      {w.note && <p className="hzb-note">{w.note}</p>}
      {brief.stakes && <p className="hzb-stakes">{brief.stakes}{brief.stakesOc && <span className="hzb-oc" title="OpenClaw wrote this line">OpenClaw</span>}</p>}
      {brief.images?.length > 0 && (
        <div className="hzb-imgs">
          {brief.images.map((src) => (
            <a key={src} href={src} target="_blank" rel="noopener noreferrer" title="Open image">
              {/* eslint-disable-next-line @next/next/no-img-element -- notes images are local API URLs */}
              <img src={src} alt="Attached image" loading="lazy" />
            </a>
          ))}
        </div>
      )}
    </>
  );
}

function Next({ brief, onGoto }: { brief: TaskBrief; onGoto: (id: string) => void }) {
  const n = brief.next;
  if (!n) return null;
  const label = <>{n.label} →</>;
  return (
    <div className="hzb-next">
      <div className="hzb-lab">Start here</div>
      {n.href ? (
        <a className="hzb-go" href={n.href} {...(isInternal(n.href) ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>{label}</a>
      ) : n.taskId ? (
        <button type="button" className="hzb-go" onClick={() => onGoto(n.taskId as string)}>{label}</button>
      ) : (
        <span className="hzb-go">{n.label}</span>
      )}
      {n.detail && <p>{n.detail}<Oc item={n} /></p>}
      {!n.detail && n.oc && <p><Oc item={n} /></p>}
    </div>
  );
}

function Flags({ brief, max, onActionDone }: { brief: TaskBrief; max?: number; onActionDone?: (id: string) => void }) {
  const flags = brief.flags.slice(0, max ?? brief.flags.length);
  if (!flags.length) return null;
  return (
    <div className="hzb-sec">
      <h4>Heads up</h4>
      <div className="hzb-flags">
        {flags.map((f, i) => (
          <div key={i} className={`hzb-flag ${f.level}`}>
            <i />
            <div>
              {f.text}<Oc item={f} />
              {f.action && max === undefined && <FlagAction action={f.action} brief={brief} onActionDone={onActionDone} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Facts({ brief, max }: { brief: TaskBrief; max?: number }) {
  const facts = brief.facts.slice(0, max ?? brief.facts.length);
  if (!facts.length) return null;
  return (
    <div className="hzb-sec">
      <h4>Facts</h4>
      <dl className="hzb-facts">
        {facts.map((f, i) => <React.Fragment key={i}><dt>{f.k}</dt><dd>{f.v}<Oc item={f} /></dd></React.Fragment>)}
      </dl>
    </div>
  );
}

function Related({ brief, onGoto }: { brief: TaskBrief; onGoto: (id: string) => void }) {
  if (!brief.related.length) return null;
  const go = (r: BriefRelated) => { if (r.state !== 'target' && r.state !== 'done') onGoto(r.taskId); };
  if (brief.runway) {
    return (
      <div className="hzb-sec">
        <h4>Runway to the exam</h4>
        <div className="hzb-run">
          {brief.related.map((r) => (
            <button key={r.taskId} type="button" className={r.state} title={r.rel} onClick={() => go(r)} disabled={r.state === 'target' || r.state === 'done'}>
              <i className={`hzb-dot ${r.state}`} /><b>{r.short}</b><span>{r.day}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="hzb-sec">
      <h4>Connected</h4>
      <ul className="hzb-rel">
        {brief.related.map((r) => (
          <li key={r.taskId}>
            <button type="button" onClick={() => go(r)}>
              <i className={`hzb-dot ${r.state}`} />
              <span>{r.short}<em>{r.rel}</em><Oc item={r} /></span>
              <span className="d">{r.day}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Links({ brief }: { brief: TaskBrief }) {
  if (!brief.links.length) return null;
  return (
    <div className="hzb-sec">
      <h4>Links</h4>
      <div className="hzb-links">
        {brief.links.map((l) => (
          <a key={l.href} className="hzb-lk" href={l.href} title={l.label} {...(isInternal(l.href) ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
            <small>{LINK_KIND[l.kind]}</small><span>{l.label}</span>{l.oc && <small>· OpenClaw</small>}
          </a>
        ))}
      </div>
    </div>
  );
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="hzb-md">
      <Md components={{ a: ({ href, ...props }) => <a href={href} {...props} {...(href && !isInternal(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})} /> }}>{text}</Md>
    </div>
  );
}

/** What a new Claude Code / Codex / OpenClaw session started on this task is told. */
const briefPrompt = (b: TaskBrief) =>
  [`Task from my Agentic Journal: ${b.title}`, b.stakes, b.next && `Start here: ${b.next.label}`].filter(Boolean).join('\n');

/** The small card beside the task: what it is, the one thing to press, three facts and the top warning. The chat with OpenClaw folds out of it. */
export function BriefCompact({ brief, loading, onGoto, onOpenFull, onClose, chatOpen, onToggleChat }: {
  brief: TaskBrief | null; loading: boolean; onGoto: (id: string) => void; onOpenFull: () => void; onClose: () => void;
  chatOpen: boolean; onToggleChat: () => void;
}) {
  return (
    <>
      <button type="button" className="hzb-x" onClick={onClose} aria-label="Close">×</button>
      <div className="hzb">
        {!brief ? <div className="hzb-loading">{loading ? 'Gathering what the Journal knows…' : 'Could not load this task.'}</div> : (
          <>
            <Head brief={brief} />
            <Next brief={brief} onGoto={onGoto} />
            <Facts brief={brief} max={3} />
            <Flags brief={brief} max={1} />
            <CardSessions target={`task:${brief.id}`} variant="compact" onMore={onOpenFull} />
            <AgentStatus brief={brief} compact />
            <div className="hzb-cardfoot">
              <button type="button" className="hzb-more" onClick={onOpenFull}>Open full brief →</button>
              <button type="button" className="hzb-ask" aria-expanded={chatOpen} onClick={onToggleChat}>Ask OpenClaw</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** Everything known about the task, ordered for starting it. */
export function BriefFull({ brief, actions }: { brief: TaskBrief; actions: BriefActions }) {
  return (
    <div className="hzb">
      <Head brief={brief} />
      <Next brief={brief} onGoto={actions.onGoto} />
      <AgentStatus brief={brief} onRefresh={actions.onRefresh} />
      <Flags brief={brief} onActionDone={actions.onActionDone} />
      {brief.steps.length > 0 && (
        <div className="hzb-sec">
          <h4>Steps</h4>
          <ul className="hzb-steps">
            {brief.steps.map((s, i) => (
              <li key={i} className={s.done ? 'done' : undefined}>
                <span>{s.href ? <a href={s.href} target="_blank" rel="noopener noreferrer">{s.text}</a> : s.text}<Oc item={s} /></span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Related brief={brief} onGoto={actions.onGoto} />
      <CardSessions target={`task:${brief.id}`} variant="full" prompt={briefPrompt(brief)} />
      <Facts brief={brief} />
      <Links brief={brief} />
      {brief.sections.map((s) => (
        <details key={s.title} open={brief.sections.length <= 2}>
          <summary>{s.title}{s.oc && <span className="hzb-oc">{SRC_LABEL[s.src] ? `OpenClaw · ${SRC_LABEL[s.src]}` : 'OpenClaw guess'}</span>}</summary>
          <Markdown text={s.markdown} />
        </details>
      ))}
      {brief.history.length > 0 && (
        <details>
          <summary>History</summary>
          <ul className="hzb-hist">{brief.history.map((h, i) => <li key={i}><time>{h.when}</time><span>{h.text}</span></li>)}</ul>
        </details>
      )}
      {brief.notesMarkdown && (
        <details>
          <summary>Original notes</summary>
          <pre className="hzb-raw">{brief.notesMarkdown}</pre>
        </details>
      )}
      <div className="hzb-foot">
        <button type="button" className="hzb-fb" disabled={actions.busy} onClick={actions.onDone}>Done</button>
        {actions.onLetGo && (
          <button type="button" className="hzb-fb" disabled={actions.busy} onClick={actions.onLetGo}
            title="No longer worth doing. Takes it off your lists without counting it as done.">Let go</button>
        )}
      </div>
    </div>
  );
}
