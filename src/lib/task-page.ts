// A page OpenClaw makes for him: one `.html` file of a task's work (a `file` block whose path ends in .html), run
// in a tab of the workspace as a page he uses, e.g. a practice exam he takes. OpenClaw's HTML is not trusted (it
// reads the web), so the page runs fenced: an opaque origin with no way to reach the Journal or send anything out
// (PAGE_CSP and the frame around it, pageShell). What he fills in lasts through `window.journal.state`, a small
// bridge the Journal adds to the page (framePage), and OpenClaw can read it and write it back (marks on an exam).
// Pure: no filesystem. The route, the tab, the chat's brief and the tests share it.
import { darkOf } from '@/lib/dark-css';

/** A page bigger than this is not run (it is offered to download). */
export const PAGE_MAX_BYTES = 5 * 1024 * 1024;
/** What he fills in on one page, as JSON. */
export const PAGE_STATE_MAX = 256 * 1024;
/** What a page may put in the chat's message box at once. */
export const PAGE_ASK_MAX = 4000;
/** How much of his state a chat is told with each turn; the rest it reads with curl. */
export const PAGE_STATE_TOLD = 6000;

/** The page itself: scripts and forms, nothing else (no same origin, no popups, no top navigation, no modals). */
export const PAGE_SANDBOX = 'allow-scripts allow-forms';

/** Where scripts may come from, besides the page itself. */
export const PAGE_SCRIPT_HOSTS = ['https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net', 'https://unpkg.com', 'https://cdn.tailwindcss.com'] as const;

/** What the page may do, sent with it (and so also when its address is opened on its own). */
export const PAGE_CSP = [
  `sandbox ${PAGE_SANDBOX}`,
  "default-src 'none'",
  `script-src 'unsafe-inline' ${PAGE_SCRIPT_HOSTS.join(' ')}`,
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com data:',
  'img-src data: blob:',
  'media-src data: blob:',
  "connect-src 'none'",
  'worker-src blob:',
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

export type PageTheme = 'light' | 'dark';
export const pageTheme = (raw: unknown): PageTheme => (raw === 'dark' ? 'dark' : 'light');

// ---- The Journal's colours, so a page can match the site.

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const hex = (c: Rgb) => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`;

/** The workspace's own daylight colours (FileSurface's document, the pane's accent, its good and bad). */
const LIGHT = {
  bg: '#fffefb',       // a document's ground
  soft: '#faf3e8',     // a quote, a card on the ground
  fg: '#22130a',       // ink
  muted: '#8a6a52',    // a note, a label
  line: '#e3d9cf',     // a rule between things (rgba(60,30,10,.14) on the ground)
  accent: '#c2551b',   // the pane's accent
  good: '#14603a',
  bad: '#b3261e',
} as const;
export type PageColour = keyof typeof LIGHT;

/** The colours as the page gets them, in both themes: the dark ones are the workspace's own dark theme (lib/dark-css.ts). */
export const PAGE_COLOURS: Record<PageTheme, Record<PageColour, string>> = {
  light: { ...LIGHT },
  dark: Object.fromEntries(Object.entries(LIGHT).map(([name, value]) => [name, hex(darkOf(rgb(value)))])) as Record<PageColour, string>,
};

const tokens = (theme: PageTheme) => Object.entries(PAGE_COLOURS[theme]).map(([name, value]) => `--j-${name}:${value}`).join(';');
const FONTS = "--j-sans:system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;--j-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

/** The Journal's colours as CSS variables in both themes, and a ground the page's own CSS overrides (:where, no weight). */
const TOKENS_CSS = `:root{${tokens('light')};${FONTS};color-scheme:light}`
  + `:root[data-theme="dark"]{${tokens('dark')};color-scheme:dark}`
  + ':where(body){background:var(--j-bg);color:var(--j-fg)}';

/** What a fragment is wrapped in: no margin, the system font, pictures that fit. */
const RESET_CSS = '*,*::before,*::after{box-sizing:border-box}:where(body){margin:0;font:16px/1.5 var(--j-sans)}img,svg,video,canvas{max-width:100%}[hidden]{display:none!important}';

// ---- The bridge: window.journal inside the page.

/**
 * The script the page gets first. It talks only to the Journal's page (two frames up: the page runs inside a frame
 * of the Journal's own, pageShell) by postMessage, and takes messages only from there. Written as plain ES5 so any
 * page can carry it.
 */
function bridgeScript(theme: PageTheme): string {
  return `(function(){
"use strict";
var root=document.documentElement;
root.setAttribute("data-theme",${JSON.stringify(theme)});
var host=window.parent!==window&&window.parent.parent!==window.parent?window.parent.parent:null;
function memory(){var m={};return{getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},setItem:function(k,v){m[String(k)]=String(v)},removeItem:function(k){delete m[String(k)]},clear:function(){m={}},key:function(i){var k=Object.keys(m);return i<k.length?k[i]:null},get length(){return Object.keys(m).length}}}
["localStorage","sessionStorage"].forEach(function(name){var works=false;try{works=!!window[name]}catch(e){}if(!works){try{Object.defineProperty(window,name,{configurable:true,value:memory()})}catch(e){}}});
try{void document.cookie}catch(e){try{Object.defineProperty(document,"cookie",{configurable:true,get:function(){return""},set:function(){}})}catch(e2){}}
["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","RTCIceCandidate","RTCSessionDescription"].forEach(function(name){try{Object.defineProperty(window,name,{configurable:false,value:undefined})}catch(e){}});
document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;var href=a.getAttribute("href")||"";if(href.charAt(0)==="#"&&!a.target)return;e.preventDefault()},true);
window.addEventListener("submit",function(e){var f=e.target,b=e.submitter,m=((b&&b.getAttribute("formmethod"))||(f&&f.getAttribute&&f.getAttribute("method"))||"").toLowerCase();if(m!=="dialog")e.preventDefault()},true);
try{HTMLFormElement.prototype.submit=function(){}}catch(e){}
var seq=0,waiting={},resolveReady,isReady=false;
var ready=new Promise(function(resolve){resolveReady=resolve});
function send(msg){if(!host)return false;msg.aj="page";try{host.postMessage(msg,"*");return true}catch(e){return false}}
function call(type,extra){return new Promise(function(resolve,reject){var id=++seq;var msg=extra||{};msg.type=type;msg.id=id;waiting[id]={resolve:resolve,reject:reject};if(!send(msg)){delete waiting[id];reject(new Error("This page is not open in its task's workspace in the Journal."))}})}
function later(fn,arg){if(typeof fn!=="function")return;try{fn(arg)}catch(err){setTimeout(function(){throw err})}}
function setTheme(t){if((t!=="light"&&t!=="dark")||t===journal.theme)return;journal.theme=t;root.setAttribute("data-theme",t);later(journal.onTheme,t)}
var journal={
theme:${JSON.stringify(theme)},
onTheme:null,
ready:ready,
state:{
get:function(){return call("state.get")},
set:function(value){var json;try{json=JSON.stringify(value===undefined?null:value)}catch(e){return Promise.reject(new Error("journal.state.set takes JSON: "+e.message))}if(json.length>${PAGE_STATE_MAX})return Promise.reject(new Error("journal.state.set: over ${PAGE_STATE_MAX / 1024} KB of JSON."));return call("state.set",{value:JSON.parse(json)})},
onChange:null
},
ask:function(text){text=String(text==null?"":text);if(text.length>${PAGE_ASK_MAX})return Promise.reject(new Error("journal.ask: at most ${PAGE_ASK_MAX} characters."));return call("ask",{text:text})}
};
try{Object.defineProperty(window,"journal",{value:journal,writable:false,configurable:false})}catch(e){window.journal=journal}
window.addEventListener("message",function(e){
if(!host||e.source!==host)return;
var m=e.data;if(!m||typeof m!=="object"||m.aj!=="journal")return;
if(m.type==="ready"){if(isReady)return;isReady=true;setTheme(m.theme);resolveReady({theme:journal.theme,state:m.state===undefined?null:m.state})}
else if(m.type==="reply"){var w=waiting[m.id];if(!w)return;delete waiting[m.id];if(m.ok)w.resolve(m.value===undefined?null:m.value);else w.reject(new Error(String(m.error||"The Journal did not take it.")))}
else if(m.type==="theme")setTheme(m.theme);
else if(m.type==="state")later(journal.state.onChange,m.value===undefined?null:m.value);
});
var hellos=0;(function hello(){if(isReady||hellos++>=20)return;send({type:"hello"});setTimeout(hello,hellos<4?150:500)})();
})();`;
}

/** What goes first in the page's head: its theme, the Journal's colours and the bridge. */
export function pageHead(theme: PageTheme): string {
  return `<style data-journal>${TOKENS_CSS}</style><script data-journal>${bridgeScript(theme)}</script>`;
}

/**
 * The page as the frame runs it. A whole document (a doctype or an <html> tag near its start) gets the Journal's
 * part first in its head; a fragment is wrapped in a page of its own.
 */
export function framePage(html: string, { theme }: { theme: PageTheme }): string {
  const head = pageHead(theme);
  const text = html.replace(/^﻿/, '');
  const start = text.slice(0, 4096);
  if (/<!doctype\s|<html[\s>]/i.test(start)) {
    const body = text.search(/<body[\s>]/i);
    const headTag = /<head(?:\s[^>]*)?>/i.exec(text);
    if (headTag && (body === -1 || headTag.index < body)) return text.slice(0, headTag.index + headTag[0].length) + head + text.slice(headTag.index + headTag[0].length);
    const htmlTag = /<html(?:\s[^>]*)?>/i.exec(text);
    if (htmlTag) return text.slice(0, htmlTag.index + htmlTag[0].length) + `<head>${head}</head>` + text.slice(htmlTag.index + htmlTag[0].length);
    const doctype = /<!doctype[^>]*>/i.exec(text);
    const at = doctype ? doctype.index + doctype[0].length : 0;
    return text.slice(0, at) + `<head>${head}</head>` + text.slice(at);
  }
  return `<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `${head}<style data-journal>${RESET_CSS}</style></head><body>${text}</body></html>`;
}

const attr = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The Journal's own frame around a page (an iframe's srcdoc, so of the Journal's origin, with no script). Its policy
 * lets the frame inside it load the page's address and nothing else: a page that tries to go somewhere (a link,
 * `location = ...`) is stopped there, so it cannot carry what he typed out in an address. `origin` is the Journal's
 * as his browser has it.
 */
export function pageShell(src: string, origin: string, title: string): string {
  const policy = `default-src 'none'; style-src 'unsafe-inline'; frame-src ${origin.replace(/\/+$/, '')}/api/tasks/files`;
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${attr(policy)}"><meta charset="utf-8">`
    + '<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;border:0;width:100%;height:100%}</style></head>'
    + `<body><iframe sandbox="${PAGE_SANDBOX}" src="${attr(src)}" title="${attr(title)}"></iframe></body></html>`;
}

// ---- What he fills in.

export type PageWriter = 'you' | 'openclaw';

/** What he filled in on one page, as kept (tasks/page-state.json). */
export interface PageStateRecord {
  value: unknown;              // any JSON the page saved
  at: string;                  // ISO, when it was saved
  rev: number;                 // counts up with each save
  by: PageWriter;              // his page, or OpenClaw from a chat
}

/** A value a page (or OpenClaw) wants saved, as JSON that fits; or why not. `undefined` saves as null. */
export function pageStateValue(raw: unknown): { value: unknown } | { error: string } {
  let json: string;
  try {
    json = JSON.stringify(raw === undefined ? null : raw);
  } catch {
    return { error: 'The state is not JSON.' };
  }
  if (json === undefined) return { error: 'The state is not JSON.' };
  if (new TextEncoder().encode(json).length > PAGE_STATE_MAX) return { error: `The state is over ${PAGE_STATE_MAX / 1024} KB of JSON.` };
  return { value: JSON.parse(json) };
}

/** A stored record read back carefully, or null. */
export function readPageStateRecord(raw: unknown): PageStateRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const { value, at, rev, by } = raw as Record<string, unknown>;
  if (typeof at !== 'string' || typeof rev !== 'number' || !Number.isInteger(rev) || rev < 1 || (by !== 'you' && by !== 'openclaw')) return null;
  return { value: value === undefined ? null : value, at, rev, by };
}

/** The record after a save. */
export function nextPageState(previous: PageStateRecord | null, value: unknown, by: PageWriter, now: Date): PageStateRecord {
  return { value, at: now.toISOString(), rev: (previous?.rev ?? 0) + 1, by };
}

// ---- The messages between the page and the Journal.

/** A message from the page, as the Journal takes it; null for anything else. `bad` is a request it refuses, with why. */
export type PageMessage =
  | { type: 'hello' }
  | { type: 'state.get'; id: number }
  | { type: 'state.set'; id: number; value: unknown }
  | { type: 'ask'; id: number; text: string }
  | { type: 'bad'; id: number; error: string };

export function readPageMessage(data: unknown): PageMessage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const { aj, type, id, value, text } = data as Record<string, unknown>;
  if (aj !== 'page') return null;
  if (type === 'hello') return { type: 'hello' };
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 1e9) return null;
  if (type === 'state.get') return { type, id };
  if (type === 'state.set') {
    const read = pageStateValue(value);
    return 'error' in read ? { type: 'bad', id, error: read.error } : { type, id, value: read.value };
  }
  if (type === 'ask') {
    if (typeof text !== 'string' || text.trim() === '') return { type: 'bad', id, error: 'journal.ask takes some text.' };
    if (text.length > PAGE_ASK_MAX) return { type: 'bad', id, error: `journal.ask: at most ${PAGE_ASK_MAX} characters.` };
    return { type, id, text: text.trim() };
  }
  return { type: 'bad', id, error: `The Journal does not know "${String(type).slice(0, 40)}".` };
}

// ---- What OpenClaw is told.

/** How to make a page, for OpenClaw before it writes one (GET /api/tasks/workspace/page-help). */
export function pageContract(origin = 'http://127.0.0.1:3000', taskId?: string): string {
  const base = origin.replace(/\/+$/, '');
  const id = taskId ?? '<task id>';
  return [
    'A page for him: an HTML page of your own making that runs in a tab of the task’s workspace, for something he DOES there (a practice exam to take, a quiz, a calculator, something to explore). Not for something he only reads: that is a doc block or a file.',
    '',
    'THE FILE',
    '- One self-contained .html file in your workspace folder, ~/.openclaw/workspace (e.g. ~/.openclaw/workspace/<task folder>/exam.html). A whole document (<!doctype html>...) or a fragment, which the Journal wraps in a page. At most 5 MB.',
    '- CSS inline in <style>, JavaScript inline in <script>, images as data: URIs (inline SVG is fine).',
    `- Scripts from elsewhere only from ${PAGE_SCRIPT_HOSTS.join(', ')}, each pinned to an exact version (react@18.3.1, never react or react@18).`,
    '- Fonts only from Google Fonts, always with a fallback stack (font-family: "Inter", system-ui, sans-serif).',
    '- Every other request is blocked without a word: no fetch or XMLHttpRequest, no image or media from an address, no iframes, no form that posts anywhere. Everything the page needs is in the file.',
    '- Links out, window.open, alert, confirm, prompt, downloads and printing do nothing, and a form is never sent (its submit event still fires: handle it there). Build confirmations into the page (an "Are you sure?" row with two buttons) and show results in the page.',
    '- Never navigate or reload the page (location.href = ..., location.reload()): the tab then shows an error instead of the page. To start over, reset your state in the page.',
    '- No browser storage: localStorage, sessionStorage and cookies are stand-ins that forget on reload. What must last goes through journal.state.',
    '',
    'WINDOW.JOURNAL (there before your scripts run)',
    '- journal.ready: a Promise of { theme, state } once the Journal answers. Draw his saved input from it.',
    '- journal.theme: "light" or "dark". journal.onTheme = (theme) => {...} runs when he switches; the root element’s data-theme follows by itself.',
    '- journal.state.get(): a Promise of what was saved (any JSON), null when nothing was.',
    `- journal.state.set(value): saves it (any JSON, at most ${PAGE_STATE_MAX / 1024} KB); a Promise that resolves once it is saved. Call it on every change; quick ones are saved together.`,
    '- journal.state.onChange = (value) => {...}: runs when you wrote his state from a chat (marks, a reset). Show the new value.',
    `- journal.ask(text): puts text (at most ${PAGE_ASK_MAX} characters) in the chat’s message box beside the page, for him to read and send. It never sends. For a "Check my answers" or "Explain this one" button.`,
    'Example: one answer box that comes back after a reload and saves on every change.',
    '<textarea id="a1" rows="4"></textarea>',
    '<script>',
    '  const box = document.getElementById("a1");',
    '  let state = { answers: {} };',
    '  const show = (saved) => { state = { answers: {}, ...(saved || {}) }; box.value = state.answers.q1 || ""; };',
    '  journal.ready.then(({ state: saved }) => show(saved));',
    '  journal.state.onChange = show;',
    '  box.addEventListener("input", () => { state.answers.q1 = box.value; journal.state.set(state); });',
    '</script>',
    '',
    'HIS STATE',
    '- Keep all of his input in one object (his answers, where he is, when he started), saved with journal.state.set.',
    '- When you rewrite the page, it still gets the state the old version saved: read an older shape without failing (fill in what is missing). Rewriting the file never wipes his state, and you never wipe it either unless he asks to start over.',
    `- Read it: curl -s '${base}/api/tasks/workspace?id=${id}' and look under "pages": each has block, path, label, state, savedAt and by.`,
    `- Write it (to grade and put marks back, or to reset when he asks): post {"taskId":"${id}","action":"page-state","id":"<file block id>","state":{...}} to ${base}/api/tasks/workspace, as any workspace change (a JSON file and --data-binary @file). What you write replaces the whole state, so keep his answers in it. The open page gets it in journal.state.onChange within a few seconds.`,
    '',
    'LOOKS',
    '- The root element’s data-theme is "light" or "dark". Define every colour as a token on :root and redefine each under :root[data-theme="dark"]; never a colour that only works on one ground.',
    `- The Journal’s own colours are there to match the site, in both themes: ${Object.keys(LIGHT).map((name) => `var(--j-${name})`).join(', ')}, and var(--j-sans), var(--j-mono) for type. The body’s ground and ink default to them.`,
    '- It must work at 400 px wide with no sideways scroll, and at desktop width (keep text to a readable column).',
    '- Complete at rest: everything is readable without pressing anything, and it opens in a working state, never blank until a button.',
    '',
    'THEN',
    `- Post a file block for it: {"taskId":"${id}","action":"block","block":{"kind":"file","id":"<short id>","path":"<path inside ~/.openclaw/workspace>","label":"<what it is>"}}. He sees it as a tab within a few seconds; a file you write again is reloaded with his state kept.`,
    '- Give the file’s full path in your answer.',
  ].join('\n');
}

/** A page of a task's work as the workspace read and the chat's brief carry it. */
export interface WorkspacePage {
  block: string;
  path: string;
  label: string;
  state: unknown;              // what he filled in, whole; null when nothing yet
  savedAt: string | null;
  by: PageWriter | null;
}

/** What a chat is told of what he filled in on a page: the state as JSON, cut, with how to read the rest. */
export function pageStateLines(page: WorkspacePage, readAll: string): string[] {
  if (page.state === null || page.savedAt === null) return ['Nothing has been filled in on it yet.'];
  const json = JSON.stringify(page.state);
  const cut = json.length > PAGE_STATE_TOLD;
  return [
    `What he has filled in on it (its state, saved ${page.savedAt}${page.by === 'openclaw' ? ', last written by you' : ''})${cut ? `, the first ${PAGE_STATE_TOLD} of ${json.length} characters` : ''}:`,
    cut ? json.slice(0, PAGE_STATE_TOLD) : json,
    ...(cut ? [`Read all of it with: curl -s '${readAll}' (under "pages", block "${page.block}").`] : []),
  ];
}
