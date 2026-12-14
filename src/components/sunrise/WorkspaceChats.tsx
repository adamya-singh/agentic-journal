'use client';

// His chats with OpenClaw about one task, in the task's workspace: a list of them (most recent first), one open at
// a time, and one composer. Each chat is its own OpenClaw session, so "Continue in OpenClaw" opens the very same
// conversation in the Control UI. Every message he sends carries the surface he was on, and a chat started from a
// page says which. Nothing is shown that was not said: a task with no chats has an empty list.
import React from 'react';
import { Markdown } from '../markdown/Markdown';
import { canThinkAt, hasModel, modelInUse, modelName, thinkingName, type OpenClawModel, type OpenClawModels } from '@/lib/openclaw-models';
import { openClawChatUrl } from '@/lib/openclaw-ui';
import { CHAT_CONTINUE_TEXT, MAX_CHAT_MESSAGE, type ChatState, type ChatSurfaceRef, type ChatThreadSummary, type ChatThreadView, type ChatMessageView } from '@/lib/task-chat';
import { AGENT_LABEL } from '@/lib/code-agents/protocol';
import { askingWords, mergeChatRows, sessionActivityAt, type ChatRow } from '@/lib/code-sessions-ui';
import { AgentMark, CodeMiniChat, CodeSessionRow } from './code-sessions/CodeRows';
import { NewChat } from './code-sessions/NewChat';
import { SessionPane } from './code-sessions/SessionPane';
import type { CodeSessions } from './code-sessions/useCodeSessions';
import { chatWorkCss, DoneWork, LiveWork, workKey } from '../chat-work/ChatWork';
import { liveDoing } from '@/lib/chat-steps';
import { AttachImages, chatImagesCss, DraftImages, postChat, SentImages, useChatImages, type ChatImagesDraft } from '../chat-images/ChatImages';
import { shortWhen, type RewindChoice, type RewindDone, type RewindPlanView } from '@/lib/chat-rewind';
import { pickerGroups } from '@/lib/chat-picker';
import { MessageActs, MessageMenu, REWIND_CSS, RewindCard, RewindDoneLine, type MenuAt, type RewindFlow } from './ChatRewind';
import { DeletedLine, PICKER_CSS, PinMark, RenameField, RowTools } from './ChatPicker';

export const CHATS_CSS = `
.srk{display:flex;flex-direction:column;min-height:0;height:100%;font:13.5px/1.45 var(--sans);color:#22130a}
.srk-head{flex:none;display:flex;align-items:center;gap:8px;padding:14px 14px 10px 16px}
.srk-head h3{margin:0;font:400 24px/1 var(--serif)}
.srk-head .n{font:500 10.5px var(--mono);padding:2px 7px;border-radius:999px;background:rgba(34,19,10,.08);color:#5b4230}
.srk-head .sp{margin-left:auto}
.srp .srk-back{border:0;background:none;padding:2px 0;font:500 13px var(--sans);color:var(--a);cursor:pointer}
.srk-back:hover{text-decoration:underline}
.srk-pill{flex:none;font:500 10px var(--mono);letter-spacing:.04em;padding:2px 8px;border-radius:999px;background:rgba(34,19,10,.07);color:#6a4a32;white-space:nowrap}
.srk-pill.waiting{background:color-mix(in srgb,var(--a) 16%,#fff);color:var(--a)}
.srk-pill.working{background:#22130a;color:#ffe9d2}
.srk-list{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:8px;padding:2px 12px 12px}
.srk-row{flex:none;position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:4px;padding:10px 12px;border-radius:14px;border:1px solid rgba(255,255,255,.95);background:rgba(255,255,255,.7);box-shadow:0 1px 2px rgba(120,60,10,.08);cursor:pointer}
.srk-row:hover{background:#fff;border-color:color-mix(in srgb,var(--a) 35%,#fff)}
/* The row opens its chat wherever it is pressed; the page chip in it is its own button, on top. */
.srk-rowmain{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-width:0;width:100%;padding:0;border:0;background:none;text-align:left;color:inherit;font:inherit;cursor:pointer;outline:0}
.srk-rowmain::after{content:"";position:absolute;inset:0;border-radius:14px}
.srk-rowmain:focus-visible::after{box-shadow:0 0 0 2px var(--a)}
.srk-row .srk-about{position:relative;z-index:1}
.srk-row .t{display:flex;align-items:flex-start;gap:8px}
.srk-row .t b{flex:1;min-width:0;font:600 13.5px/1.3 var(--sans);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.srk-row .l{color:#6a4a32;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.srk-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font:10.5px var(--mono);color:#8a6a52}
.srp .srk-about{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;padding:2px 9px 2px 3px;border-radius:999px;border:1px solid rgba(60,30,10,.16);background:#fff;color:#22130a;font:500 11.5px var(--sans);cursor:pointer}
.srk-about small{flex:none;font:500 9px var(--mono);letter-spacing:.08em;text-transform:uppercase;padding:1px 6px;border-radius:999px;background:#22130a;color:#fff6ec}
.srk-about span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button.srk-about:hover{border-color:var(--a)}
.srp span.srk-about{cursor:default}
.srk-thread{flex:none;display:grid;grid-template-columns:minmax(0,1fr);gap:5px;padding:0 16px 10px;border-bottom:1px solid rgba(60,30,10,.1)}
.srk-thread b{font:600 15px/1.3 var(--sans)}
.srk-thread a{color:var(--a);font:500 12px var(--sans);text-underline-offset:3px}
.srk-log{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:8px;padding:12px 14px}
.srk-who{font:500 9.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:#8a6a52}
.srk-who.you{align-self:flex-end}
.srk-who em{font-style:normal;letter-spacing:.02em;text-transform:none;color:#a08268}
.srk-note{margin:0;font-size:12px;color:#8a6a52}
.srk-m{max-width:92%;padding:8px 12px;border-radius:14px;overflow-wrap:anywhere}
.srk-m.you{align-self:flex-end;white-space:pre-wrap;background:#22130a;color:#fff6ec;border-bottom-right-radius:5px}
.srk-m.openclaw{align-self:flex-start;background:rgba(255,255,255,.9);border:1px solid rgba(60,30,10,.1);border-bottom-left-radius:5px}
.srk-m.openclaw p,.srk-m.openclaw ul,.srk-m.openclaw ol{margin:5px 0}
.srk-m.openclaw .jmd>:first-child{margin-top:0} .srk-m.openclaw .jmd>:last-child{margin-bottom:0}
.srk-m.openclaw ul,.srk-m.openclaw ol{padding-left:18px}
.srk-m.openclaw ul{list-style:disc}
.srk-m.openclaw ol{list-style:decimal}
.srk-m.openclaw a{color:var(--a)}
.srk-m.openclaw code{font:12px var(--mono);background:rgba(120,70,30,.09);border-radius:5px;padding:1px 4px}
.srk-m.openclaw pre code{background:none;padding:0}
.srk-m.openclaw,.srk-m.agent,.srk-qtext{--foreground:#22130a;--background:#fffdfa;--muted:rgba(120,70,30,.09);--muted-foreground:#8a6a52;--border:rgba(60,30,10,.16);--sidebar:rgba(120,70,30,.05);--primary:var(--a);--primary-foreground:#fff6ec}
.srk-log .srk-about.said{align-self:flex-end}
.srk-dots{align-self:flex-start;display:flex;gap:4px;padding:11px 13px;border-radius:14px;border-bottom-left-radius:5px;background:rgba(255,255,255,.9);border:1px solid rgba(60,30,10,.1)}
.srk-dots i{width:6px;height:6px;border-radius:50%;background:var(--a);animation:srk-b 1.2s ease-in-out infinite}
.srk-dots i:nth-child(2){animation-delay:.15s} .srk-dots i:nth-child(3){animation-delay:.3s}
@keyframes srk-b{0%,60%,100%{opacity:.25}30%{opacity:1}}
.srk-err{margin:0;font-size:12.5px;color:#a3361a}
.srk-err button{font:600 12.5px var(--sans);color:#4a2a14;background:rgba(255,255,255,.75);border:1px solid color-mix(in srgb,var(--a) 30%,transparent);border-radius:999px;padding:3px 11px;margin-left:8px;cursor:pointer}
.srk-err button:hover{border-color:var(--a);background:#fff}
.srk-err button:disabled{opacity:.5;cursor:default}
.srk-empty{margin-top:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;color:#6a4a32;font-size:13px}
.srk-empty p{margin:0}
.srk-sugg{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.srk-sugg button{font:13px var(--sans);color:#4a2a14;background:rgba(255,255,255,.75);border:1px solid color-mix(in srgb,var(--a) 30%,transparent);border-radius:999px;padding:5px 12px;cursor:pointer;text-align:left}
.srk-sugg button:hover{border-color:var(--a);background:#fff}
.srk-sugg button:disabled{opacity:.5;cursor:default}
.srk-foot{flex:none;display:grid;grid-template-columns:minmax(0,1fr);gap:7px;padding:10px 12px 12px;border-top:1px solid rgba(60,30,10,.1)}
.srk-on{display:flex;align-items:center;gap:8px;min-width:0;font:11px var(--mono);color:#8a6a52}
.srk-on .srk-about{flex:0 1 auto}
/* The OpenClaw model that answers in this task's chats and how hard it thinks: the selectors OpenClaw's own app
   has, here. */
/* The chip beside them gives way first, so what is picked can be read. */
.srk-on:has(.srk-picks) .srk-about{flex:0 100 auto}
.srk-picks{flex:0 1 auto;min-width:0;display:flex;gap:6px;margin-left:auto}
.srp .srk-model{flex:0 1 auto;min-width:0;max-width:190px;height:26px;padding:0 26px 0 10px;border-radius:999px;border:1px solid rgba(60,30,10,.18);color:#22130a;font:500 12px var(--sans);cursor:pointer;outline:0;text-overflow:ellipsis;appearance:none;-webkit-appearance:none;
  background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%235b4230' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 10px center;background-color:#fff}
/* The ground is its own declaration so the dark theme turns it over (lib/dark-css.ts leaves anything with a url()
   alone); the chevron drawn into the url is turned here by hand, light on the dark pill. */
.dark .srp .srk-model{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23d9c7b6' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
.srp .srk-model:hover,.srp .srk-model:focus-visible{border-color:var(--a)}
.srp .srk-model.picked{border-color:color-mix(in srgb,var(--a) 45%,transparent);background-color:color-mix(in srgb,var(--a) 8%,#fff)}
.srk-meta .srk-about{flex:0 1 auto}
.srk-box{display:flex;align-items:flex-end;gap:8px}
.srk-box textarea{flex:1;min-width:0;resize:none;max-height:120px;padding:9px 13px;border-radius:16px;border:1px solid rgba(60,30,10,.18);background:rgba(255,255,255,.9);color:#22130a;font:14px/1.4 var(--sans);outline:0;box-shadow:inset 0 1px 2px rgba(40,22,10,.1)}
.srk-box textarea:focus{border-color:var(--a);box-shadow:inset 0 1px 2px rgba(40,22,10,.1),0 0 0 3px color-mix(in srgb,var(--a) 20%,transparent)}
.srk-box textarea::placeholder{color:#a08268}
.srp .srk-send{flex:none;height:38px;padding:0 16px;border-radius:999px;border:1px solid #120a05;background:linear-gradient(180deg,#4a3526,#22130a 55%,#170c06);color:#fff6ec;font:600 13px var(--sans);cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 2px 0 #0c0603}
.srp .srk-send:disabled{cursor:default;background:rgba(34,19,10,.1);border-color:rgba(34,19,10,.1);color:#8a6a52;box-shadow:none}
/* The same composer in one line, under the surface, while the chats are folded away. */
.srk-mini{flex:none;display:grid;grid-template-columns:minmax(0,1fr);gap:5px;padding:8px 10px 10px;border-top:1px solid rgba(60,30,10,.1);background:rgba(255,255,255,.55)}
.srk-mini .st{display:flex;align-items:center;gap:8px;min-width:0;font-size:12.5px;color:#5b4230}
.srk-mini .st span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srk-mini .st button{flex:none;border:0;background:none;padding:0;color:var(--a);font:500 12.5px var(--sans);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.srk-mini .srk-box{align-items:center}
.srk-mini .srk-box textarea{border-radius:999px;max-height:38px;height:38px;white-space:nowrap;overflow:hidden}
.srk-orb{flex:none;position:relative;width:34px;height:34px;border-radius:50%;border:0;cursor:pointer;background:radial-gradient(circle at 34% 30%,#fff,var(--glow) 46%,var(--a) 100%);box-shadow:0 0 0 4px var(--a-soft)}
.srk-orb.working{animation:srp-breathe 1.1s ease-in-out infinite}
.srk-orb em{position:absolute;right:-4px;top:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:#22130a;color:#fff6ec;font:600 10px/16px var(--mono);font-style:normal;text-align:center}
.srk-orb.waiting em{background:var(--a)}
/* A wide screen: the chats are a pane of their own beside the work, read like a page. What OpenClaw says runs the
   pane's width with no bubble around it; the composer is one box, with what the message is about under the words. */
.wide .srk{font-size:14.5px;line-height:1.55}
.wide .srk-log{gap:10px;padding:16px 20px 18px}
.wide .srk-m.you{max-width:84%;padding:10px 14px}
.wide .srk-m.openclaw{max-width:100%;padding:0;border:0;border-radius:0;background:none}
.wide .srk-m.openclaw p,.wide .srk-m.openclaw ul,.wide .srk-m.openclaw ol{margin:8px 0}
.wide .srk-m.openclaw code{font-size:12.5px}
.wide .srk-foot{margin:0 14px 14px;padding:10px 10px 10px 14px;border:1px solid rgba(40,22,10,.22);border-radius:16px;background:#fffdfa;box-shadow:0 8px 20px -16px rgba(60,30,10,.5)}
.wide .srk-foot:focus-within{border-color:var(--a);box-shadow:0 0 0 3px color-mix(in srgb,var(--a) 20%,transparent)}
.wide .srk-foot .srk-box{order:1}
.wide .srk-foot .srk-on{order:2}
.wide .srk-foot .srk-box textarea{min-height:46px;max-height:220px;padding:3px 0;border:0;border-radius:0;background:none;box-shadow:none;font-size:15px}
.wide .srk-foot .srk-box textarea:focus{box-shadow:none}
/* A phone: the chats are the whole Chat tab. What is typed in is 16px (iOS zooms in on anything smaller), and what
   is pressed is a finger wide. */
.cols-1 .srk-box textarea{font-size:16px;max-height:160px}
.cols-1 .srk-on{flex-wrap:wrap;row-gap:6px}
.srp.cols-1 .srk-model{height:36px;max-width:none;font-size:16px}
.srp.cols-1 .srk-send{height:44px;padding:0 18px;font-size:15px}
.srp.cols-1 .srk-back{padding:12px 8px;margin:-12px -8px;font-size:15px}
.srp.cols-1 .srk-about{position:relative;min-height:28px}
.srp.cols-1 .srk-about::before{content:"";position:absolute;inset:-8px -2px}
.cols-1 .srk-sugg button{min-height:44px;padding:8px 14px;font-size:15px}
.cols-1 .srk-thread a{display:inline-block;padding:10px 0;margin:-10px 0}
.cols-1 .srk-head{padding:12px 12px 8px 16px}
/* What OpenClaw is doing in the turn that is out, and what it did for each answer (chat-work/ChatWork.tsx). */
${chatWorkCss('.srk', { ink: '#22130a', mid: '#6a4a32', dim: '#8a6a52', line: 'rgba(60,30,10,.16)', accent: 'var(--a)', fail: '#a3361a', term: '#22130a', termInk: '#ffe9d2', mono: 'var(--mono)' })}
/* Images he sends: waiting above the words, and in the thread (chat-images/ChatImages.tsx). */
${chatImagesCss(':is(.srk,.srk-mini)', { ink: '#22130a', dim: '#8a6a52', line: 'rgba(60,30,10,.16)', accent: 'var(--a)', ground: '#fff', chip: '#22130a', chipInk: '#fff6ec' })}
.srk-foot.cim-drop,.srk-mini.cim-drop{outline-offset:-3px}
.wide .srk-foot .cim-thumbs{padding-top:2px}
.srk-mini .cim-thumbs{padding:2px 0 2px 42px}
.srk-box .cim-attach{align-self:center}
.cols-1 .srk-box .cim-attach{width:44px;height:44px}
.srk-row .l.doing,.srk-mini .st .doing{display:flex;align-items:center;gap:7px;min-width:0}
.srk-row .l.doing span,.srk-mini .st .doing span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.srk-row .l.doing em{flex:none;font:10.5px var(--mono);font-style:normal;color:#8a6a52}
.srk-mini .st .doing{flex:1}
.srk-mini .ocw-spin{flex:none;box-sizing:border-box;width:11px;height:11px;border-radius:50%;border:1.6px solid rgba(60,30,10,.16);border-top-color:var(--a);animation:ocw-spin .8s linear infinite}
/* While OpenClaw works, Send is Stop. */
.srp .srk-send.stop{display:inline-flex;align-items:center;gap:7px;background:#fffdfa;border-color:#22130a;color:#22130a;box-shadow:none}
.srp .srk-send.stop::before{content:"";width:9px;height:9px;border-radius:2px;background:currentColor}
.srp .srk-send.stop:disabled{opacity:.5;background:#fffdfa;border-color:#22130a;color:#22130a}
/* Rewinding a chat to one of his messages (ChatRewind.tsx), and managing the list of chats (ChatPicker.tsx). */
${REWIND_CSS}
${PICKER_CSS}
`;

const POLL_BUSY_MS = 2500;
const POLL_QUIET_MS = 20_000;
// With a chat open, what is said in its session from OpenClaw's own app shows up within a few seconds.
const POLL_OPEN_MS = 5000;
export const CHAT_SUGGESTIONS = ['What should I do first?', 'How long will this take?', 'What am I missing?'];
const STATE_WORDS: Record<ChatState, string> = { working: 'Working', waiting: 'Waiting on you', idle: 'Idle' };

async function answerOf<T>(res: Response): Promise<T> {
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || 'That didn’t send.');
  return json.data as T;
}
const call = async <T,>(url: string, init?: RequestInit): Promise<T> => answerOf<T>(await fetch(url, init));
const post = async <T,>(body: object, images?: File[]) => answerOf<T>(await postChat('/api/tasks/brief-chat', body, images));
const postSessions = async <T,>(body: object) => call<T>('/api/tasks/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
/** How long a deleted chat can still come back (CHAT_DELETE_UNDO_MS on the server, less the way there and back). */
const DELETE_UNDO_SHOWN_MS = 7000;

/** "just now", "12m ago", "Tue Oct 20 · 9:20 PM". */
export function chatWhen(iso: string, now = Date.now()): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const mins = Math.round((now - at) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (new Date(now).toDateString() === d.toDateString()) return time;
  return `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · ${time}`;
}

export interface TaskChats {
  loaded: boolean;
  threads: ChatThreadSummary[];
  /** The chat that is open: its id, 'new' for one not yet started, or null for the list. */
  current: string | 'new' | null;
  thread: ChatThreadView | null;
  draft: string;
  sending: boolean;
  error: string | null;
  waiting: number;
  working: number;
  /** The OpenClaw model picked for this task's chats ("provider/model"), or null for OpenClaw's default. */
  model: string | null;
  setModel: (model: string | null) => void;
  /** How hard that model thinks in this task's chats ("off", "low", "high" and so on), or null for the model's default. */
  thinking: string | null;
  setThinking: (level: string | null) => void;
  setDraft: (text: string) => void;
  /** The images waiting to go with the next message from the composer. */
  images: ChatImagesDraft;
  open: (id: string) => void;
  startNew: () => void;
  back: () => void;
  /** Sends a message; `withImages` takes the waiting images with it (the composer's Send does, a suggestion does not). */
  send: (text: string, about: ChatSurfaceRef | null, withImages?: boolean) => Promise<void>;
  /** Stops the turn that is out in the open chat. */
  stop: () => void;
  stopping: boolean;
  /** A rewind of the open chat he is picking, or null. */
  rewind: RewindFlow | null;
  startRewind: (index: number) => void;
  cancelRewind: () => void;
  chooseRewind: (choice: RewindChoice) => void;
  keepRewind: (key: string, putBack: boolean) => void;
  applyRewind: () => void;
  undoRewind: () => void;
  undoing: boolean;
  /** Renames a chat; the name he gives stays. */
  rename: (id: string, title: string) => Promise<boolean>;
  pin: (id: string, pinned: boolean) => void;
  /** Deletes a chat from the list, with Undo for a few seconds. OpenClaw's session itself stays. */
  remove: (id: string, title: string) => void;
  /** The chat he just deleted, while it can come back. */
  removed: { id: string; title: string } | null;
  undoRemove: () => void;
}

/**
 * The task's chats, kept in step with the server. `watching` is true while he can see the open chat: only then
 * does what OpenClaw said count as read.
 */
export function useTaskChats(taskId: string, watching: boolean): TaskChats {
  const [threads, setThreads] = React.useState<ChatThreadSummary[]>([]);
  const [thread, setThread] = React.useState<ChatThreadView | null>(null);
  const [current, setCurrent] = React.useState<string | 'new' | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const images = useChatImages();
  const currentRef = React.useRef(current);
  currentRef.current = current;
  // The model picked for the task's chats, and how hard it thinks. While a pick of his is on its way, a read that
  // set off before it does not put the old one back.
  const [model, setModelState] = React.useState<string | null>(null);
  const [thinking, setThinkingState] = React.useState<string | null>(null);
  const picking = React.useRef(0);

  // Only the newest read is shown. A read that set off before a message was sent can come back
  // after it, with the chat as it was before: that put the composer back as if nothing was out.
  const reads = React.useRef(0);
  const load = React.useCallback(async () => {
    const id = currentRef.current;
    const mine = ++reads.current;
    const wanted = id && id !== 'new' ? `&thread=${encodeURIComponent(id)}` : '';
    try {
      const data = await call<{ threads: ChatThreadSummary[]; thread: ChatThreadView | null; model?: string | null; thinking?: string | null }>(`/api/tasks/brief-chat?id=${encodeURIComponent(taskId)}&list=1${wanted}`);
      if (mine !== reads.current) return;
      setThreads(data.threads);
      if (picking.current === 0) { setModelState(data.model ?? null); setThinkingState(data.thinking ?? null); }
      if (currentRef.current === id) setThread(id && id !== 'new' ? data.thread : null);
    } catch { /* keep what we have */ }
    setLoaded(true);
  }, [taskId]);

  React.useEffect(() => { void load(); }, [load, current]);
  const busy = threads.some((t) => t.state === 'working') || !!thread?.pending;
  React.useEffect(() => {
    const open = watching && current !== null && current !== 'new';
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, busy ? POLL_BUSY_MS : open ? POLL_OPEN_MS : POLL_QUIET_MS);
    return () => window.clearInterval(timer);
  }, [busy, load, watching, current]);

  // He is looking at what OpenClaw said: it no longer waits on him.
  const unseen = watching && thread !== null && thread.id === current && thread.state === 'waiting' ? thread.id : null;
  React.useEffect(() => {
    if (!unseen) return;
    void post<ChatThreadView>({ action: 'seen', taskId, threadId: unseen })
      .then((seen) => { if (currentRef.current === seen.id) setThread(seen); return load(); })
      .catch(() => {});
  }, [unseen, taskId, load]);

  const send = React.useCallback(async (typed: string, about: ChatSurfaceRef | null, withImages = false) => {
    const text = typed.trim();
    const files = withImages ? images.files() : [];
    const id = currentRef.current;
    if ((!text && !files.length) || sending || (id && id !== 'new' && thread?.id === id && thread.pending)) return;
    setSending(true);
    setError(null);
    try {
      const sent = await post<ChatThreadView>({ action: 'send', taskId, text, ...(id && id !== 'new' ? { threadId: id } : { fresh: true }), ...(about ? { about } : {}) }, files);
      // The images went with it; if it did not go, they wait in the composer to be sent again.
      if (files.length) images.clear();
      reads.current += 1;   // reads still out show the chat from before this message
      // Still where he sent it from: show it. If he has gone back or opened another chat since,
      // he stays there; the message is in its chat.
      if (currentRef.current === id) {
        currentRef.current = sent.id;
        setCurrent(sent.id);
        setThread(sent);
        setDraft('');
      }
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t send.');
    } finally {
      setSending(false);
    }
  }, [taskId, sending, thread, load, images]);

  const [stopping, setStopping] = React.useState(false);
  const stop = React.useCallback(() => {
    const id = currentRef.current;
    if (!id || id === 'new' || stopping) return;
    setStopping(true);
    setError(null);
    void post<ChatThreadView>({ action: 'stop', taskId, threadId: id })
      .then((stoppedThread) => { reads.current += 1; if (currentRef.current === id) setThread(stoppedThread); })
      .catch((err) => setError(err instanceof Error ? err.message : 'That could not be stopped.'))
      .finally(() => { setStopping(false); void load(); });
  }, [taskId, stopping, load]);

  const pick = React.useCallback((change: { action: 'model'; model: string | null } | { action: 'thinking'; thinking: string | null }) => {
    const id = currentRef.current;
    setError(null);
    if (change.action === 'model') setModelState(change.model);
    else setThinkingState(change.thinking);
    picking.current += 1;
    reads.current += 1;   // reads still out carry the picks from before this one
    // The answer is both picks as they now stand: a new model takes off an effort it cannot think at.
    void post<{ model: string | null; thinking: string | null }>({ ...change, taskId, ...(id && id !== 'new' ? { threadId: id } : {}) })
      .then((saved) => { setModelState(saved.model); setThinkingState(saved.thinking); })
      .catch((err) => setError(err instanceof Error ? err.message : 'That could not be picked.'))
      .finally(() => { picking.current -= 1; void load(); });
  }, [taskId, load]);
  const setModel = React.useCallback((next: string | null) => pick({ action: 'model', model: next }), [pick]);
  const setThinking = React.useCallback((next: string | null) => pick({ action: 'thinking', thinking: next }), [pick]);

  // ---- Rewinding the open chat to one of his messages.
  const [rewind, setRewind] = React.useState<RewindFlow | null>(null);
  const rewindRef = React.useRef(rewind);
  rewindRef.current = rewind;
  const draftBefore = React.useRef('');
  const undoDraft = React.useRef<string | null>(null);
  const [undoing, setUndoing] = React.useState(false);
  // Another chat opened, or the list: the rewind he was picking is left.
  React.useEffect(() => { setRewind(null); }, [current]);

  const startRewind = React.useCallback((index: number) => {
    const t = thread;
    const m = t?.messages[index];
    if (!t || !m || m.role !== 'you' || rewindRef.current) return;
    draftBefore.current = draft;
    setDraft(m.text);
    setError(null);
    setRewind({ index, when: shortWhen(m.at), messages: t.messages.length - index, plan: null, error: null, choice: 'both', putBack: [], busy: false });
    void post<RewindPlanView>({ action: 'rewind-plan', taskId, threadId: t.id, index })
      .then((plan) => setRewind((was) => (was && was.index === index ? { ...was, plan, when: plan.when || was.when, choice: plan.workspace.available ? was.choice : 'chat' } : was)))
      .catch((err) => setRewind((was) => (was && was.index === index ? { ...was, error: err instanceof Error ? err.message : 'What changed could not be read.' } : was)));
  }, [thread, draft, taskId]);
  const cancelRewind = React.useCallback(() => {
    if (!rewindRef.current || rewindRef.current.busy) return;
    setRewind(null);
    setDraft(draftBefore.current);
  }, []);
  const chooseRewind = React.useCallback((choice: RewindChoice) => {
    const was = rewindRef.current;
    if (!was) return;
    setRewind({ ...was, choice });
    // Only a rewind of the chat gives his words back to change and send again.
    setDraft(choice === 'work' ? draftBefore.current : was.plan?.text ?? thread?.messages[was.index]?.text ?? '');
  }, [thread]);
  const keepRewind = React.useCallback((key: string, back: boolean) => {
    setRewind((was) => (was ? { ...was, putBack: back ? [...new Set([...was.putBack, key])] : was.putBack.filter((k) => k !== key) } : was));
  }, []);
  const applyRewind = React.useCallback(() => {
    const was = rewindRef.current;
    const id = currentRef.current;
    if (!was || was.busy || !id || id === 'new') return;
    setRewind({ ...was, busy: true, error: null });
    const putBack = was.plan?.workspace.available ? was.putBack.filter((k) => was.plan!.workspace.items.some((i) => i.key === k)) : [];
    void post<{ done: RewindDone; thread: ChatThreadView | null }>({ action: 'rewind', taskId, threadId: id, index: was.index, choice: was.choice, putBack })
      .then(({ done, thread: after }) => {
        reads.current += 1;
        undoDraft.current = draftBefore.current;
        setRewind(null);
        if (after && currentRef.current === after.id) setThread(after);
        setDraft(done.choice === 'work' || done.text === null ? draftBefore.current : done.text);
        void load();
      })
      .catch((err) => setRewind((now) => (now ? { ...now, busy: false, error: err instanceof Error ? err.message : 'That could not be rewound.' } : now)));
  }, [taskId, load]);
  const undoRewind = React.useCallback(() => {
    const id = currentRef.current;
    const rewound = thread?.rewound;
    if (!id || id === 'new' || !rewound || undoing) return;
    setUndoing(true);
    setError(null);
    void post<ChatThreadView | null>({ action: 'rewind-undo', taskId, threadId: id, id: rewound.id })
      .then((after) => {
        reads.current += 1;
        if (after && currentRef.current === after.id) setThread(after);
        if (undoDraft.current !== null) setDraft(undoDraft.current);
        undoDraft.current = null;
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'That could not be undone.'))
      .finally(() => { setUndoing(false); void load(); });
  }, [taskId, thread, undoing, load]);

  // ---- The list: rename, pin, delete.
  const rename = React.useCallback(async (id: string, title: string) => {
    setError(null);
    setThreads((was) => was.map((t) => (t.id === id ? { ...t, title } : t)));
    try {
      await post({ action: 'rename', taskId, threadId: id, title });
      reads.current += 1;
      void load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'It could not be renamed.');
      void load();
      return false;
    }
  }, [taskId, load]);
  const pin = React.useCallback((id: string, pinned: boolean) => {
    setError(null);
    setThreads((was) => was.map((t) => (t.id === id ? { ...t, pinnedAt: pinned ? new Date().toISOString() : undefined } : t)));
    reads.current += 1;
    void post({ action: 'pin', taskId, threadId: id, pinned })
      .catch((err) => setError(err instanceof Error ? err.message : 'It could not be pinned.'))
      .finally(() => { void load(); });
  }, [taskId, load]);
  const [removed, setRemoved] = React.useState<{ id: string; title: string } | null>(null);
  React.useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(null), DELETE_UNDO_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [removed]);
  const remove = React.useCallback((id: string, title: string) => {
    setError(null);
    setThreads((was) => was.filter((t) => t.id !== id));
    reads.current += 1;
    void post({ action: 'delete', taskId, threadId: id })
      .then(() => setRemoved({ id, title }))
      .catch((err) => setError(err instanceof Error ? err.message : 'It could not be deleted.'))
      .finally(() => { void load(); });
  }, [taskId, load]);
  const undoRemove = React.useCallback(() => {
    const was = removed;
    if (!was) return;
    setRemoved(null);
    reads.current += 1;
    void post({ action: 'undelete', taskId, threadId: was.id })
      .catch((err) => setError(err instanceof Error ? err.message : 'It could not come back.'))
      .finally(() => { void load(); });
  }, [taskId, removed, load]);

  return {
    rewind, startRewind, cancelRewind, chooseRewind, keepRewind, applyRewind, undoRewind, undoing,
    rename, pin, remove, removed, undoRemove,
    loaded, threads, current, thread: thread && thread.id === current ? thread : null, draft, sending, error, model, setModel, thinking, setThinking,
    waiting: threads.filter((t) => t.state === 'waiting').length,
    working: threads.filter((t) => t.state === 'working').length,
    setDraft,
    images,
    // Opening the chat that is already the current one (from the strip under a surface) keeps what is loaded.
    open: (id) => { setError(null); if (currentRef.current === id) { void load(); return; } setThread(null); setCurrent(id); },
    startNew: () => { setError(null); setThread(null); setCurrent('new'); },
    back: () => { setError(null); setThread(null); setCurrent(null); },
    send,
    stop,
    stopping,
  };
}

/** The surface a chat or a message is about. Pressing it shows that surface. */
export function AboutChip({ about, onShow, said }: { about: ChatSurfaceRef; onShow?: (about: ChatSurfaceRef) => void; said?: boolean }) {
  // The work of one step of a job is that step's task.
  const inner = <><small>{about.kind === 'web' ? 'web' : about.kind === 'file' ? 'file' : about.step ? 'task' : 'work'}</small><span>{about.label}{about.kind === 'file' && about.page ? ` · page ${about.page}` : ''}</span></>;
  const title = about.url ?? about.label;
  return onShow
    ? <button type="button" className={`srk-about${said ? ' said' : ''}`} title={title} onClick={(e) => { e.stopPropagation(); onShow(about); }}>{inner}</button>
    : <span className={`srk-about${said ? ' said' : ''}`} title={title}>{inner}</span>;
}

/** A thinking effort in the selector, its level first so it reads when the box is narrow: "High thinking", "No thinking". */
const thinkingWords = (model: OpenClawModel | undefined, level: string) => (level === 'off' ? 'No thinking' : `${thinkingName(model, level)} thinking`);

// The models OpenClaw is set up with are asked for once per page; if that fails, the next composer asks again.
let modelsAsked: Promise<OpenClawModels | null> | null = null;
function useOpenClawModels(wanted: boolean): OpenClawModels | null {
  const [list, setList] = React.useState<OpenClawModels | null>(null);
  React.useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    modelsAsked ??= call<OpenClawModels>('/api/openclaw/models').catch(() => { modelsAsked = null; return null; });
    void modelsAsked.then((got) => { if (!cancelled) setList(got); });
    return () => { cancelled = true; };
  }, [wanted]);
  return list;
}

/** A touch screen's keyboard has one Return key and no Shift+Enter: there it makes a new line and Send sends. */
function useTouchKeyboard(): boolean {
  const [coarse] = React.useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
  return coarse;
}

/**
 * The one composer. Enter sends and Shift+Enter makes a new line (on a phone, or any touch screen, Enter makes a new
 * line and only Send sends); nothing typed here reaches the page's shortcuts; Escape first leaves the field.
 * `oneLine` is its folded form under the surface.
 */
export function ChatComposer({ chats, about, oneLine, autoFocus, touch, onShowSurface, subject = 'task' }: {
  chats: TaskChats; about: ChatSurfaceRef | null; oneLine?: boolean; autoFocus?: boolean; touch?: boolean; onShowSurface?: (about: ChatSurfaceRef) => void;
  /** What the chats are about, as its labels name it ("this task"; the Experiments page's project chats say "project"). */
  subject?: string;
}) {
  const newlines = useTouchKeyboard() || !!touch;
  const models = useOpenClawModels(!oneLine);
  // The efforts on offer are the ones the model in use can think at.
  const using = modelInUse(models, chats.model);
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const pending = !!chats.thread?.pending;
  const working = pending || chats.thread?.state === 'working';
  const shown = chats.current;
  React.useEffect(() => { if (autoFocus) ref.current?.focus({ preventScroll: true }); }, [autoFocus, shown]);
  // The box grows with what is typed, up to its max-height.
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || oneLine) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [chats.draft, oneLine]);
  const submit = () => void chats.send(chats.draft, about, true);
  const { images } = chats;
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // What is typed here is his message and nothing else: no shortcut of the page sees it.
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); if (chats.rewind) chats.cancelRewind(); else e.currentTarget.blur(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !newlines) { e.preventDefault(); if (!chats.rewind) submit(); }
  };
  const placeholder = chats.thread ? (pending ? 'OpenClaw is working…' : 'Message OpenClaw…') : chats.current === null && chats.threads.length > 0 ? 'Start a new chat with OpenClaw…' : 'Ask OpenClaw about this, or tell it what to do…';
  const box = (
    <div className="srk-box">
      <textarea
        ref={ref}
        rows={1}
        value={chats.draft}
        maxLength={MAX_CHAT_MESSAGE}
        placeholder={placeholder}
        aria-label={`Message OpenClaw about this ${subject}`}
        onChange={(e) => chats.setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => e.stopPropagation()}
        onPaste={images.onPaste}
        enterKeyHint={newlines ? 'enter' : 'send'}
      />
      <AttachImages draft={images} disabled={chats.sending} />
      {working
        ? <button type="button" className="srk-send stop" disabled={chats.stopping} onClick={chats.stop} title="Stop what OpenClaw is doing in this chat">{chats.stopping ? 'Stopping' : 'Stop'}</button>
        : <button type="button" className="srk-send" disabled={(!chats.draft.trim() && !images.list.length) || chats.sending || pending || !!chats.rewind} onClick={submit}>Send</button>}
    </div>
  );
  if (oneLine) return box;
  const problem = chats.error ?? images.error;
  return (
    <div className={`srk-foot${images.dragging ? ' cim-drop' : ''}`} {...images.dropProps}>
      {problem && <p className="srk-err" role="alert">{problem}</p>}
      <DraftImages draft={images} />
      {(about || models) && (
        <div className="srk-on">
          {about && <>about <AboutChip about={about} onShow={onShowSurface} /></>}
          {models && (
            <span className="srk-picks">
              <select className={`srk-model${chats.model ? ' picked' : ''}`} value={chats.model ?? ''} onChange={(e) => chats.setModel(e.target.value || null)}
                onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}
                aria-label={`The OpenClaw model that answers in this ${subject}’s chats`} title={`The OpenClaw model that answers in this ${subject}’s chats. It holds for every chat of this ${subject} until you pick another.`}>
                <option value="">{models.defaultKey ? `Default · ${modelName(models, models.defaultKey)}` : 'OpenClaw’s default'}</option>
                {models.models.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
                {chats.model && !hasModel(models, chats.model) && <option value={chats.model}>{modelName(models, chats.model)} (no longer set up)</option>}
              </select>
              {using && using.thinking.length > 0 && (
                <select className={`srk-model${chats.thinking ? ' picked' : ''}`} value={chats.thinking ?? ''} onChange={(e) => chats.setThinking(e.target.value || null)}
                  onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}
                  aria-label={`How hard the model thinks in this ${subject}’s chats`} title={`How hard the model thinks before it answers in this ${subject}’s chats. More thinking is slower and costs more.`}>
                  <option value="">{using.thinkingDefault ? `${thinkingWords(using, using.thinkingDefault)} · default` : 'Default thinking'}</option>
                  {using.thinking.map((level) => <option key={level.id} value={level.id}>{thinkingWords(using, level.id)}</option>)}
                  {chats.thinking && !canThinkAt(using, chats.thinking) && <option value={chats.thinking}>{thinkingWords(using, chats.thinking)}</option>}
                </select>
              )}
            </span>
          )}
        </div>
      )}
      {box}
    </div>
  );
}


/**
 * One message of a chat. Drawn again only when it changed: the panel redraws on every key typed in the composer
 * and on every poll, and a long chat would otherwise parse all of its markdown each time.
 */
const ChatMessage = React.memo(function ChatMessage({ message: m, index, working, menuOn, onRewind, onMenu, onShowSurface }: {
  message: ChatMessageView; index: number;
  /** The chat is working: Rewind shows why it cannot be pressed. */
  working: boolean;
  /** The right-click menu is open on this message. */
  menuOn: boolean;
  /** Rewind to here and the right-click menu, on his messages. */
  onRewind?: (index: number) => void;
  onMenu?: (e: React.MouseEvent<HTMLDivElement>, index: number) => void;
  onShowSurface: (about: ChatSurfaceRef) => void;
}) {
  const mine = m.role === 'you';
  return (
    <>
      <div className={`srk-msg ${m.role}${menuOn ? ' menu-on' : ''}`} data-mi={index} onContextMenu={onMenu ? (e) => onMenu(e, index) : undefined}>
        <span className={`srk-who ${m.role}`}>{mine ? 'You' : 'OpenClaw'}{m.from === 'app' && <em title="Said in this OpenClaw session outside the Journal"> · in the OpenClaw app</em>}</span>
        {m.work && !m.work.unanswered && <DoneWork work={m.work} />}
        {mine && <SentImages names={m.images} />}
        {(m.role === 'openclaw' || m.text || !m.images?.length) && (
          <div className={`srk-m ${m.role}`}>
            {m.role === 'openclaw' ? <Markdown math="guarded">{m.text}</Markdown> : m.text}
          </div>
        )}
        {m.about && <AboutChip about={m.about} onShow={onShowSurface} said />}
        {(m.text || onRewind) && <MessageActs text={m.text} when={mine ? shortWhen(m.at) : undefined} working={working} onRewind={onRewind ? () => onRewind(index) : undefined} />}
      </div>
      {m.work?.unanswered && <><span className="srk-who openclaw">OpenClaw</span><DoneWork work={m.work} /></>}
    </>
  );
}, (was, now) => was.onShowSurface === now.onShowSurface && was.index === now.index && was.working === now.working && was.menuOn === now.menuOn
  && was.onRewind === now.onRewind && was.onMenu === now.onMenu
  && was.message.role === now.message.role && was.message.text === now.message.text
  && was.message.at === now.message.at && was.message.about?.kind === now.message.about?.kind && was.message.about?.label === now.message.about?.label
  && was.message.about?.url === now.message.about?.url && was.message.about?.block === now.message.about?.block && was.message.about?.page === now.message.about?.page
  && was.message.about?.step === now.message.about?.step
  && was.message.from === now.message.from && workKey(was.message.work) === workKey(now.message.work)
  && (was.message.images ?? []).join() === (now.message.images ?? []).join());

/**
 * The chats panel: the list, or the one chat that is open. `phone` is the whole Chat tab of a phone's workspace:
 * a new chat can always be started, and the composer leaves Enter for new lines.
 */
export function ChatsPanel({ chats, code, about, autoFocus, phone, onShowSurface, onClose, below, subject = 'task', suggestions = CHAT_SUGGESTIONS }: {
  chats: TaskChats; about: ChatSurfaceRef | null; autoFocus: boolean; phone?: boolean; onShowSurface: (about: ChatSurfaceRef) => void; onClose?: () => void;
  /** What the chats are about, as the panel's words name it: "this task" unless told otherwise (the Experiments page's project chats: "project"). */
  subject?: string;
  /** The questions offered while there is no chat yet (CHAT_SUGGESTIONS unless told otherwise). */
  suggestions?: readonly string[];
  /** The task's Codex and Claude Code sessions: listed with the chats, started from New chat, opened here. */
  code?: CodeSessions;
  below?: React.ReactNode;        // what follows the chats in the list (the sessions that worked on the task)
}) {
  const logRef = React.useRef<HTMLDivElement>(null);
  const { thread } = chats;
  const count = thread?.messages.length ?? 0;
  const pending = !!thread?.pending || thread?.state === 'working';
  const shown = chats.current;
  const live = pending ? thread?.live : undefined;
  // How far the turn that is out has got: the chat follows it down as it grows.
  const liveSize = live ? live.steps.length * 10000 + live.said.length : -1;
  React.useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [count, pending, shown]);
  React.useEffect(() => {
    const log = logRef.current;
    if (log && atEnd.current) log.scrollTop = log.scrollHeight;
  }, [liveSize]);
  // Read to the end, the chat stays at its end when its room changes: the keyboard coming up or going down, or the
  // composer growing as he types.
  const atEnd = React.useRef(true);
  React.useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    atEnd.current = true;
    const onScroll = () => { atEnd.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48; };
    log.addEventListener('scroll', onScroll, { passive: true });
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (atEnd.current) log.scrollTop = log.scrollHeight; });
    watch?.observe(log);
    return () => { log.removeEventListener('scroll', onScroll); watch?.disconnect(); };
  }, [shown]);
  const closer = onClose && <button type="button" className="srk-back" onClick={onClose} aria-label="Fold the chats away">Hide</button>;
  // What a new chat is given: a task's brief and the page he is on; anything else (a project) is told whole.
  const told = subject === 'task' ? 'gets the brief with your first message, and the page you are on' : `is told the whole ${subject} with your first message`;
  // With coding agents, New chat first asks which agent; OpenClaw's own new chat is one press from there.
  const coding = !!code?.enabled;
  const fresh = <button type="button" className="srp-chip" onClick={coding ? () => { chats.back(); code!.choose(true); } : chats.startNew}>+ New chat</button>;

  // ---- Managing the list: the row being renamed, and a coding session just taken off it.
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);
  const [codeRemoved, setCodeRemoved] = React.useState<{ id: string; title: string; agent: string } | null>(null);
  React.useEffect(() => {
    if (!codeRemoved) return;
    const timer = window.setTimeout(() => setCodeRemoved(null), DELETE_UNDO_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [codeRemoved]);
  const codeAct = (body: object, after?: () => void) => {
    if (!code) return;
    setListError(null);
    void postSessions({ ...body, taskId: code.taskId })
      .then(() => after?.())
      .catch((err) => setListError(err instanceof Error ? err.message : 'That did not work.'))
      .finally(() => code.refresh());
  };

  // ---- Rewinding: the right-click menu on one of his messages, and the cut kept in view.
  const rewinding = chats.rewind;
  const srkRef = React.useRef<HTMLDivElement>(null);
  const [menu, setMenu] = React.useState<MenuAt | null>(null);
  React.useEffect(() => { setMenu(null); }, [shown, rewinding]);
  const closeMenu = React.useCallback(() => setMenu(null), []);
  const onMenu = React.useCallback((e: React.MouseEvent<HTMLDivElement>, index: number) => {
    // Text he selected in the message keeps the browser's own menu (to copy or look it up).
    const picked = window.getSelection();
    if (picked && !picked.isCollapsed && picked.toString().trim() && (e.currentTarget.contains(picked.anchorNode) || e.currentTarget.contains(picked.focusNode))) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, index });
  }, []);
  React.useEffect(() => {
    const log = logRef.current;
    const cut = log?.querySelector<HTMLElement>('.srk-rwcut');
    if (!log || !cut) return;
    const top = cut.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop;
    log.scrollTop = Math.max(0, top - Math.min(40, log.clientHeight * 0.12));
  }, [rewinding?.index]);
  // One function for every message, so a message is not drawn again for each key typed.
  const startRewind = React.useRef(chats.startRewind);
  startRewind.current = chats.startRewind;
  const onRewind = React.useCallback((i: number) => startRewind.current(i), []);

  if (code?.choosing) return <NewChat code={code} taskId={code.taskId} phone={phone} closer={closer} onOpenClaw={() => { code.choose(false); chats.startNew(); }} />;
  if (code?.current) return <SessionPane code={code} phone={phone} autoFocus={autoFocus} closer={closer} />;

  if (chats.current === null) {
    // One list: OpenClaw's chats and the coding sessions, the most recent first, each with its agent's mark.
    const rows: ChatRow[] = coding ? mergeChatRows(chats.threads, code!.sessions) : chats.threads.map((thread) => ({ kind: 'openclaw', id: thread.id, at: thread.updatedAt, thread }));
    return (
      <div className="srk" role="region" aria-label={`Chats about this ${subject}`}>
        <div className="srk-head">
          <h3>Chats</h3>
          {rows.length > 0 && <span className="n">{rows.length}</span>}
          <span className="sp" />
          {(phone || rows.length > 0 || coding) && fresh}
          {closer}
        </div>
        <div className="srk-list">
          {coding && code!.error && <p className="srk-err" role="alert">{code!.error}</p>}
          {listError && <p className="srk-err" role="alert">{listError}</p>}
          {chats.removed && <DeletedLine title={chats.removed.title} agent="OpenClaw" onUndo={chats.undoRemove} />}
          {codeRemoved && <DeletedLine title={codeRemoved.title} agent={codeRemoved.agent} onUndo={() => { const was = codeRemoved; setCodeRemoved(null); codeAct({ action: 'restore', session: was.id }); }} />}
          {pickerGroups(rows.map((row) => ({ row, id: row.id, at: row.at, pinnedAt: row.kind === 'code' ? row.session.pinnedAt : row.thread.pinnedAt }))).map((group) => (
            <React.Fragment key={group.key}>
              <h4 className="srk-grp">{group.label}</h4>
              {group.rows.map(({ row }) => {
                if (row.kind === 'code') {
                  const cs = row.session;
                  return (
                    <CodeSessionRow key={row.id} session={cs} when={chatWhen(sessionActivityAt(cs))} places={code!.places} devices={code!.devices} onOpen={() => code!.open(cs.id)}
                      pinMark={cs.pinnedAt ? <PinMark /> : undefined}
                      renaming={renaming === row.id ? <RenameField title={cs.title} onCancel={() => setRenaming(null)} onSave={(title) => { setRenaming(null); codeAct({ action: 'rename', session: cs.id, title }); }} /> : undefined}
                      tools={<RowTools name={cs.title} pinned={!!cs.pinnedAt} working={cs.state === 'working'} onRename={() => setRenaming(row.id)}
                        onPin={() => codeAct({ action: 'pin', session: cs.id, pinned: !cs.pinnedAt })}
                        onDelete={() => codeAct({ action: 'remove', session: cs.id }, () => setCodeRemoved({ id: cs.id, title: cs.title, agent: AGENT_LABEL[cs.agent] }))} />} />
                  );
                }
                const t = row.thread;
                return (
                  <div key={t.id} className={`srk-row${coding ? ' srk-arow' : ''}`}>
                    {coding && <AgentMark agent="openclaw" />}
                    {renaming === t.id
                      ? <RenameField title={t.title} onCancel={() => setRenaming(null)} onSave={(title) => { setRenaming(null); void chats.rename(t.id, title); }} />
                      : (
                        <button type="button" className="srk-rowmain" onClick={() => chats.open(t.id)}>
                          <span className="t">{t.pinnedAt && <PinMark />}<b>{t.title}</b><i className={`srk-pill ${t.state}`} style={{ fontStyle: 'normal' }}>{STATE_WORDS[t.state]}</i></span>
                          {t.state === 'working' && t.doing
                            ? <span className="l doing"><i className="ocw-spin" aria-hidden="true" /><span>{t.doing}</span>{!!t.step && <em>step {t.step}</em>}</span>
                            : t.last && <span className="l">{t.lastRole === 'openclaw' ? 'OpenClaw: ' : 'You: '}{t.last}</span>}
                        </button>
                      )}
                    <span className="srk-meta">
                      {chatWhen(t.updatedAt)}{t.about && <AboutChip about={t.about} onShow={onShowSurface} />}
                      {t.mergedFrom && <span title={`This chat was in “${t.mergedFrom}” before that task was merged into this one`}>from “{t.mergedFrom.length > 44 ? `${t.mergedFrom.slice(0, 43)}…` : t.mergedFrom}”</span>}
                    </span>
                    {renaming !== t.id && (
                      <RowTools name={t.title} pinned={!!t.pinnedAt} working={t.state === 'working'} onRename={() => setRenaming(t.id)}
                        onPin={() => chats.pin(t.id, !t.pinnedAt)} onDelete={() => chats.remove(t.id, t.title)} />
                    )}
                  </div>
                );
              })}
            </React.Fragment>
          ))}
          {chats.loaded && (code?.loaded ?? true) && rows.length === 0 && (
            <div className="srk-empty">
              <p>No chats about this {subject} yet. Ask anything, or tell OpenClaw what to do: it {told}.{coding && ' New chat can start a Claude Code or Codex session instead.'}</p>
              <div className="srk-sugg">
                {suggestions.map((s) => <button key={s} type="button" disabled={chats.sending} onClick={() => void chats.send(s, about)}>{s}</button>)}
              </div>
            </div>
          )}
          {below}
        </div>
        <ChatComposer chats={chats} about={about} autoFocus={false} touch={phone} onShowSurface={onShowSurface} subject={subject} />
      </div>
    );
  }

  return (
    <div className="srk" role="region" aria-label={`A chat with OpenClaw about this ${subject}`} ref={srkRef}>
      <div className="srk-head">
        <button type="button" className="srk-back" onClick={chats.back}>‹ Chats</button>
        <span className="sp" />
        {thread && <i className={`srk-pill ${thread.state}`} style={{ fontStyle: 'normal' }} role="status">{STATE_WORDS[thread.state]}</i>}
        {phone && chats.current !== 'new' && fresh}
        {closer}
      </div>
      <div className="srk-thread">
        <b>{thread?.title ?? (chats.current === 'new' ? 'New chat' : ' ')}</b>
        {thread && (
          <span className="srk-meta">
            {chatWhen(thread.updatedAt)}
            {thread.about && <AboutChip about={thread.about} onShow={onShowSurface} />}
            <a href={openClawChatUrl(thread.sessionKey)} target="_blank" rel="noopener noreferrer">Continue in OpenClaw ↗</a>
          </span>
        )}
      </div>
      <div className={`srk-log${rewinding ? ' rw-busy' : ''}`} ref={logRef} aria-live="polite">
        {chats.current === 'new' && (
          <div className="srk-empty">
            <p>A new chat is its own OpenClaw session. It {told}.</p>
            <div className="srk-sugg">
              {suggestions.map((s) => <button key={s} type="button" disabled={chats.sending} onClick={() => void chats.send(s, about)}>{s}</button>)}
            </div>
          </div>
        )}
        {thread?.messages.map((m, i) => (
          <React.Fragment key={i}>
            {rewinding?.index === i && (
              <div className={`srk-rwcut${rewinding.choice === 'work' ? ' keep' : ''}`} role="note">
                <span>{rewinding.choice === 'work' ? 'The workspace goes back to here' : 'Rewinding to here'}</span>
              </div>
            )}
            <ChatMessage message={m} index={i} working={pending} menuOn={menu?.index === i} onRewind={m.role === 'you' && !rewinding ? onRewind : undefined}
              onMenu={m.role === 'you' && !rewinding ? onMenu : undefined} onShowSurface={onShowSurface} />
          </React.Fragment>
        ))}
        {thread?.rewound && !rewinding && <RewindDoneLine words={thread.rewound.words} undoing={chats.undoing} onUndo={chats.undoRewind} />}
        {live && <><span className="srk-who openclaw">OpenClaw</span><LiveWork live={live} /></>}
        {live?.said && <div className="srk-m openclaw"><Markdown math="guarded" live>{live.said}</Markdown></div>}
        {pending && !live && <div className="srk-dots" role="status" aria-label="OpenClaw is answering"><i /><i /><i /></div>}
        {thread?.error && (
          <p className="srk-err" role="alert">
            {thread.error}
            {thread.timedOut && <button type="button" disabled={chats.sending} onClick={() => void chats.send(CHAT_CONTINUE_TEXT, about)}>Continue</button>}
          </p>
        )}
        {thread?.outside === 'unreachable' && <p className="srk-note" role="status">Couldn’t reach OpenClaw for what was said in this chat outside the Journal.</p>}
      </div>
      {menu && srkRef.current && thread?.messages[menu.index] && (
        <MessageMenu at={menu} host={srkRef.current} text={thread.messages[menu.index].text} working={pending} onClose={closeMenu} onRewind={() => onRewind(menu.index)} />
      )}
      {rewinding && <RewindCard flow={rewinding} onChoose={chats.chooseRewind} onKeep={chats.keepRewind} onCancel={chats.cancelRewind} onRewind={chats.applyRewind} />}
      <ChatComposer chats={chats} about={about} autoFocus={autoFocus} touch={phone} onShowSurface={onShowSurface} subject={subject} />
    </div>
  );
}

/**
 * Under the surface while the chats are folded away: the same composer in one line, and what the current chat is
 * doing. The orb opens the chats.
 */
export function MiniChat({ chats, code, about, onOpen }: { chats: TaskChats; code?: CodeSessions; about: ChatSurfaceRef | null; onOpen: () => void }) {
  const { thread } = chats;
  const sessions = code?.enabled ? code.sessions : [];
  const count = chats.threads.length + sessions.length;
  // A coding session is the open one: the strip is about it, and its composer writes to it.
  if (code?.enabled && code.current) return <CodeMiniChat code={code} count={count} onOpen={onOpen} />;
  const last = thread?.messages[thread.messages.length - 1];
  const asking = sessions.find((s) => s.state === 'needs-you');
  const busy = sessions.find((s) => s.state === 'working');
  // While OpenClaw works, the strip names the step it is on: in the open chat, or else in whichever chat is working.
  const doing = thread?.live ? liveDoing(thread.live).doing : (!thread ? chats.threads.find((t) => t.state === 'working' && t.doing)?.doing : undefined);
  const problem = chats.error ?? chats.images.error;
  const status = problem ? problem
    : doing ? null
    : thread?.pending ? 'OpenClaw is answering…'
      : thread?.error ? thread.error
        : thread && last?.role === 'openclaw' ? `OpenClaw: ${last.text.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').slice(0, 160)}`
          : chats.waiting > 0 ? `OpenClaw answered in ${chats.waiting === 1 ? 'a chat' : `${chats.waiting} chats`}.`
            : asking ? `${AGENT_LABEL[asking.agent]} needs you: ${askingWords(asking.asking)}`
              : busy ? `${AGENT_LABEL[busy.agent]} is working on “${busy.title}”…` : null;
  const working = chats.working > 0 || !!thread?.pending || !!busy;
  const waiting = chats.waiting > 0 || !!code?.waiting;
  return (
    <div className={`srk-mini${chats.images.dragging ? ' cim-drop' : ''}`} {...chats.images.dropProps}>
      {!problem && doing && <div className="st" role="status"><span className="doing"><i className="ocw-spin" aria-hidden="true" /><span>{doing}</span></span><button type="button" onClick={onOpen}>Open</button></div>}
      {status && <div className="st" role="status"><span>{status}</span><button type="button" onClick={onOpen}>Open</button></div>}
      <DraftImages draft={chats.images} />
      <div className="srk-box">
        <button type="button" className={`srk-orb${working ? ' working' : waiting ? ' waiting' : ''}`} onClick={onOpen} aria-label={`Open the chats${count ? ` (${count})` : ''}`} title="Chats about this task">
          {count > 0 && <em>{count}</em>}
        </button>
        <ChatComposer chats={chats} about={about} oneLine />
      </div>
    </div>
  );
}
