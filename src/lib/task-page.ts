// A page OpenClaw makes for him: one `.html` file of a task's work (a `file` block whose path ends in .html), run
// in a tab of the workspace as a page he uses, e.g. a practice exam he takes. OpenClaw's HTML is not trusted (it
// reads the web), so the page runs fenced: an opaque origin with no way to reach the Journal or send anything out
// (PAGE_CSP and the frame around it, pageShell). What he fills in lasts through `window.journal.state`, a small
// bridge the Journal adds to the page (framePage), and OpenClaw can read it and write it back (marks on an exam).
// Pure: no filesystem. The route, the tab, the chat's brief and the tests share it.
import { darkOf } from '@/lib/dark-css';
import { BOX_KIT_CSS, boxKitScript, KIT_LIB_JS } from '@/lib/task-page-boxes';
import {
  PAGE_LIVE_ABOUT_MAX, PAGE_LIVE_ASK_MAX, PAGE_LIVE_PER_MINUTE, PAGE_LIVE_RUNNING_MAX, PAGE_TELL_DATA_MAX, PAGE_TELL_TYPE_MAX,
  readLiveRequest, readPageLayout, readTellEvent, type PageEventIn, type PageLayout,
} from '@/lib/task-page-live';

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

// ---- The Journal's colours, there for a page that wants them.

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

/**
 * The Journal's colours as CSS variables in both themes, and a ground: all of it inside :where, with no weight, so
 * any rule of the page's own wins over it (its html{color-scheme:...}, its own --j-* values).
 */
const TOKENS_CSS = `:where(:root){${tokens('light')};${FONTS};color-scheme:light}`
  + `:where(:root[data-theme="dark"]){${tokens('dark')};color-scheme:dark}`
  + ':where(body){background:var(--j-bg);color:var(--j-fg)}';

/** What a fragment is wrapped in: no margin, the system font, pictures that fit. */
const RESET_CSS = '*,*::before,*::after{box-sizing:border-box}:where(body){margin:0;font:16px/1.5 var(--j-sans)}img,svg,video,canvas{max-width:100%}[hidden]{display:none!important}';

// ---- The bridge: window.journal inside the page.

/**
 * The script the page gets first. It talks only to the Journal's page (two frames up: the page runs inside a frame
 * of the Journal's own, pageShell) by postMessage, and takes messages only from there. Written as plain ES5 so any
 * page can carry it.
 */
function bridgeScript(theme: PageTheme, layout: PageLayout | null): string {
  return `(function(){
"use strict";
var D=document,root=D.documentElement;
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
function warn(text){try{console.warn(text)}catch(e){}}
function bytes(json){try{return unescape(encodeURIComponent(json)).length}catch(e){return json.length*3}}
function tell(type,data){try{
if(typeof type!=="string"||!/^[A-Za-z0-9][\\w.:-]*$/.test(type)||type.length>${PAGE_TELL_TYPE_MAX}){warn("journal.tell: the type must be a short word (letters, digits, - _ . :) of at most ${PAGE_TELL_TYPE_MAX} characters; the event was dropped.");return}
var json=JSON.stringify(data===undefined?null:data);if(json===undefined)json="null";
if(bytes(json)>${PAGE_TELL_DATA_MAX}){warn("journal.tell(\\""+type+"\\"): data over ${PAGE_TELL_DATA_MAX / 1024} KB of JSON; the event was dropped.");return}
send({type:"tell",event:{type:type,data:JSON.parse(json)}})}catch(e){warn("journal.tell: "+(e&&e.message||e)+"; the event was dropped.")}}
${KIT_LIB_JS}
${boxKitScript(layout)}
var runs={};
function liveRun(req){
var id=++seq,h={text:null,line:null,done:null,error:null,status:null},q={text:[],line:[],done:[],error:[],status:[]},whole="",st={rest:"",n:0},over=false;
var run={id:id,stop:function(){if(over)return;send({type:"live.stop",id:id});var e=new Error("Stopped.");e.name="AbortError";e.stopped=true;end(null,e)}};
["Text","Line","Done","Error","Status"].forEach(function(name){var k=name.toLowerCase();Object.defineProperty(run,"on"+name,{enumerable:true,get:function(){return h[k]},set:function(fn){h[k]=typeof fn==="function"?fn:null;if(h[k]){var b=q[k];q[k]=[];for(var i=0;i<b.length;i++)fire(k,b[i])}}})});
function fire(k,args){try{h[k].apply(run,args)}catch(err){setTimeout(function(){throw err})}}
function emit(k,args){if(h[k])fire(k,args);else q[k].push(args)}
function delta(t){if(!t)return;whole+=t;emit("text",[t,whole]);var ls=liveLines(st,t,false);for(var i=0;i<ls.length;i++)emit("line",ls[i])}
function end(text,error){if(over)return;
if(!error){if(typeof text==="string"&&text.length>whole.length&&text.indexOf(whole)===0)delta(text.slice(whole.length));var ls=liveLines(st,"",true);for(var i=0;i<ls.length;i++)emit("line",ls[i])}
over=true;delete runs[id];if(error)emit("error",[error]);else emit("done",[{text:typeof text==="string"?text:whole}])}
var why=null,ask,about;
if(!req||typeof req!=="object")why="journal.live takes { ask, about }.";
else{ask=req.ask;
if(typeof ask!=="string"||!ask.replace(/\\s+/g,""))why="journal.live needs an ask: what to write.";
else if(ask.length>${PAGE_LIVE_ASK_MAX})why="journal.live: the ask is over ${PAGE_LIVE_ASK_MAX} characters.";
else{try{about=JSON.stringify(req.about===undefined?null:req.about)}catch(e){why="journal.live: about must be JSON."}
if(!why&&(about===undefined||bytes(about)>${PAGE_LIVE_ABOUT_MAX}))why="journal.live: about must be JSON of at most ${PAGE_LIVE_ABOUT_MAX / 1024} KB."}}
if(!why){runs[id]={delta:delta,end:end,status:function(p,ahead){emit("status",typeof ahead==="number"?[p,{ahead:ahead}]:[p])}};if(!send({type:"live",id:id,ask:ask,about:JSON.parse(about)}))why="This page is not open in its task's workspace in the Journal."}
if(why){warn(why);setTimeout(function(){end(null,new Error(why))})}
return run}
var journal={
theme:${JSON.stringify(theme)},
onTheme:null,
ready:ready,
state:{
get:function(){return call("state.get")},
set:function(value){var json;try{json=JSON.stringify(value===undefined?null:value)}catch(e){return Promise.reject(new Error("journal.state.set takes JSON: "+e.message))}if(json.length>${PAGE_STATE_MAX})return Promise.reject(new Error("journal.state.set: over ${PAGE_STATE_MAX / 1024} KB of JSON."));return call("state.set",{value:JSON.parse(json)})},
onChange:null
},
ask:function(text){text=String(text==null?"":text);if(text.length>${PAGE_ASK_MAX})return Promise.reject(new Error("journal.ask: at most ${PAGE_ASK_MAX} characters."));return call("ask",{text:text})},
tell:tell,
live:liveRun,
box:boxKit.api
};
try{Object.defineProperty(window,"journal",{value:journal,writable:false,configurable:false})}catch(e){window.journal=journal}
window.addEventListener("message",function(e){
if(!host||e.source!==host)return;
var m=e.data;if(!m||typeof m!=="object"||m.aj!=="journal")return;
if(m.type==="ready"){if(isReady)return;isReady=true;setTheme(m.theme);var r={theme:journal.theme,state:m.state===undefined?null:m.state};if(m.layout!==undefined){r.layout=m.layout;boxKit.ready(m.layout)}resolveReady(r)}
else if(m.type==="live"){var run=runs[m.id];if(!run)return;if(m.error!==undefined&&m.error!==null)run.end(null,new Error(String(m.error||"OpenClaw could not answer.")));else if(m.done)run.end(typeof m.text==="string"?m.text:null);else{if(typeof m.status==="string")run.status(m.status,m.ahead);if(typeof m.delta==="string")run.delta(m.delta)}}
else if(m.type==="reply"){var w=waiting[m.id];if(!w)return;delete waiting[m.id];if(m.ok)w.resolve(m.value===undefined?null:m.value);else w.reject(new Error(String(m.error||"The Journal did not take it.")))}
else if(m.type==="theme")setTheme(m.theme);
else if(m.type==="state")later(journal.state.onChange,m.value===undefined?null:m.value);
});
var hellos=0;(function hello(){if(isReady||hellos++>=20)return;send({type:"hello"});setTimeout(hello,hellos<4?150:500)})();
})();`;
}

/**
 * What goes first in the page's head: its theme, the Journal's colours, the box kit's looks and the bridge (with the
 * arrangement of the page's boxes he left, put back before the page is first drawn).
 */
export function pageHead(theme: PageTheme, layout: PageLayout | null = null): string {
  return `<style data-journal>${TOKENS_CSS}${BOX_KIT_CSS}</style><script data-journal>${bridgeScript(theme, layout)}</script>`;
}

/**
 * The page as the frame runs it. A whole document (a doctype or an <html> tag near its start) gets the Journal's
 * part first in its head; a fragment is wrapped in a page of its own.
 */
export function framePage(html: string, { theme, layout = null }: { theme: PageTheme; layout?: PageLayout | null }): string {
  const head = pageHead(theme, layout);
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
  | { type: 'bad'; id: number; error: string }
  | { type: 'tell'; event: PageEventIn }
  | { type: 'live'; id: number; ask: string; about: unknown }
  | { type: 'live.stop'; id: number }
  | { type: 'live.bad'; id: number; error: string }
  | { type: 'layout.set'; layout: PageLayout | null };

export function readPageMessage(data: unknown): PageMessage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const { aj, type, id, value, text, event, ask, about, layout } = data as Record<string, unknown>;
  if (aj !== 'page') return null;
  if (type === 'hello') return { type: 'hello' };
  // Told and forgotten: what does not fit is dropped (the bridge already said why in the page's console).
  if (type === 'tell') { const read = readTellEvent(event); return read ? { type, event: read } : null; }
  if (type === 'layout.set') return layout === null || (layout !== undefined && readPageLayout(layout) !== null) ? { type, layout: layout === null ? null : readPageLayout(layout) } : null;
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 1e9) return null;
  if (type === 'live') {
    const read = readLiveRequest({ ask, about });
    return 'error' in read ? { type: 'live.bad', id, error: read.error } : { type, id, ask: read.ask, about: read.about };
  }
  if (type === 'live.stop') return { type, id };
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
    'A page: one .html file you write, run for him in a tab of the task’s workspace beside the chat. It is your canvas, and its form is open.',
    '- Any HTML, CSS and JavaScript: any layout, canvas, SVG, WebGL, animation, sound made in the page, a game, a simulation, a space he pans and zooms, things he drags, draws or builds. Anything a browser can do inside THE FENCE.',
    '- Design it for THIS subject and THIS moment. Do not reuse a template, from this text or from an earlier page.',
    '- A page that is a form or a column of cards by default is a failure of imagination, not a safe choice. Use that shape only when it truly serves best.',
    '- The one test: it serves what he is doing.',
    '',
    'BUILD IT IN FRONT OF HIM (he is on the tab, watching it and waiting)',
    '- Never write a whole page in one step. He would stare at nothing for minutes, and a single step that runs past a few minutes is cut off by OpenClaw with all of its work lost.',
    '- Start small: in your first step or two, write a short file that already shows something real (its frame and the first part he can use), and post its file block right then, so the tab opens. He should see it in well under a minute.',
    '- Then grow it one part per step, by editing the file in place (your edit tool, or a small insert): never by writing the whole file again. Keep each step to about 150 lines of new code. The tab reloads by itself within about 5 seconds of every save, with his state kept.',
    '- Every save is a page that works: he may be using it already. Build what he needs first, and let what is still to come show as such on the page.',
    '- The same holds for changing a page later: edit the parts that change, in steps.',
    '- This is about how you write it, not what you make: its form is as open as ever.',
    '',
    'THE FENCE (the browser enforces it; these are the only limits)',
    '- One self-contained .html file in your workspace folder, ~/.openclaw/workspace (e.g. ~/.openclaw/workspace/<task folder>/<name>.html). A whole document (<!doctype html>...) or a fragment, which the Journal wraps in a page. At most 5 MB.',
    '- CSS inline in <style>, JavaScript inline in <script>, images and sounds as data: URIs or made in the page (inline SVG, canvas, Web Audio, blob: URLs, workers from blob: URLs).',
    `- Scripts from elsewhere only from ${PAGE_SCRIPT_HOSTS.join(', ')}, each pinned to an exact version (three@0.160.0, never three or three@0).`,
    '- eval, new Function and WebAssembly are blocked (and so are libraries that need them). To run code made at run time, add a <script> element with it as text.',
    '- Fonts only from Google Fonts, always with a fallback stack (font-family: "Inter", system-ui, sans-serif).',
    '- Every other request is blocked without a word: no fetch or XMLHttpRequest, no image or media from an address, no iframes, no form that posts anywhere. Everything the page needs is in the file.',
    '- Links out, window.open, alert, confirm, prompt, downloads and printing do nothing, and a form is never sent (its submit event still fires: handle it there). Build any confirmation into the page and show results in the page.',
    '- Never navigate or reload the page (location.href = ..., location.reload()): the tab then shows an error instead of the page. To start over, reset your state in the page.',
    '- No browser storage: localStorage, sessionStorage and cookies are stand-ins that forget on reload. What must last goes through journal.state.',
    '',
    'THE TAB',
    '- It can be anywhere from a phone (about 400 px wide) to a wide desktop, and he can resize and zoom it. How the page answers to its size is yours to decide.',
    '- The Journal sets data-theme="light" or "dark" on the root element (<html>), and he can switch it while the page is open (journal.onTheme). Do not use that attribute for anything else. Whatever your colours, the page must be legible in both.',
    `- The Journal’s colours are there as CSS variables if you want them, in both themes: ${Object.keys(LIGHT).map((name) => `var(--j-${name})`).join(', ')}, var(--j-sans), var(--j-mono). Until your CSS says otherwise, the body has the Journal’s ground and ink; any rule of yours wins.`,
    '',
    'WINDOW.JOURNAL (there before your scripts run)',
    '- journal.ready: a Promise of { theme, state } once the Journal answers. Draw his saved input from it.',
    '- journal.theme: "light" or "dark". journal.onTheme = (theme) => {...} runs when he switches; the root element’s data-theme follows by itself.',
    '- journal.state.get(): a Promise of what was saved (any JSON), null when nothing was.',
    `- journal.state.set(value): saves it (any JSON, at most ${PAGE_STATE_MAX / 1024} KB); a Promise that resolves once it is saved. Call it on every change; quick ones are saved together.`,
    '- journal.state.onChange = (value) => {...}: runs when you wrote his state from a chat (marks, a reset). Show the new value.',
    `- journal.ask(text): puts text (at most ${PAGE_ASK_MAX} characters) in the chat’s message box beside the page, for him to read and send. It never sends. For what belongs in the chat: rewriting the page, a long back-and-forth.`,
    'Example: his state, drawn after a reload and saved on every change (show is yours: it draws the whole page from state).',
    '<script>',
    '  let state = {};',
    '  journal.ready.then(({ state: saved }) => show(saved));',
    '  journal.state.onChange = show;',
    '  // where he changes something: state.x = ...; journal.state.set(state);',
    '</script>',
    '',
    'A LIVE PAGE (journal.tell and journal.live)',
    '- He should never have to leave the page and type. Anything he might ask next (another one, why, a hint, check this, go deeper, show it another way) can be a control on the page that answers right there, streamed as you write it.',
    '- journal.tell(type, data): tells OpenClaw one thing he just did on the page. It returns nothing, never fails and costs nothing: nobody is woken. OpenClaw reads it with the next live answer, and the task’s chat with his next message.',
    '- Tell every meaningful thing he does (answers, gets one wrong, asks for a hint, opens a part, finishes). Not for key presses, scrolling or mouse moves.',
    `- type: one short word (letters, digits, - _ . :). data: small JSON (at most ${PAGE_TELL_DATA_MAX / 1024} KB): ids and short values, never prose or the page's text. Anything bigger is dropped.`,
    'Example: journal.tell("miss", { q: "P7", picked: "b", ans: "c" });',
    '- journal.live({ ask, about }) asks you for something inside the page, and what you write reaches the page as you write it.',
    `- Call it only inside a click or key handler of a control he presses, and right there: not after an await, a timer or a fetch. Anywhere else it is refused. At most ${PAGE_LIVE_RUNNING_MAX} at once and ${PAGE_LIVE_PER_MINUTE} a minute on a page; a page's answers are written one after another.`,
    `- ask (at most ${PAGE_LIVE_ASK_MAX} characters): the exact request, with the exact output shape: whatever the page will draw as it arrives. Plain sentences, one JSON object per line, SVG or HTML fragments it inserts, code it runs (as a <script> element): any shape the page can read. Ask for the most useful thing first, and keep it small.`,
    `- about (at most ${PAGE_LIVE_ABOUT_MAX / 1024} KB of JSON): what the ask is about (the question id, what he picked). The page's source, what he did since the last answer and his state are sent along already: do not repeat them.`,
    '- It returns a run at once. Set its handlers on the next lines:',
    '  run.onStatus = (phase, more) => {...}   "sent" at once; "queued" while another answer on the page is written first (more.ahead: how many); then "preparing_workspace", "preparing_context", "starting_model"; then "writing" with the first text.',
    '  run.onText = (piece, whole) => {...}   each piece of text as it arrives, and all of it so far.',
    '  run.onLine = (line, index) => {...}   each complete line, trimmed, with empty lines and ``` lines left out. For one JSON object per line: parse it in a try, draw it, skip a line that does not parse.',
    '  run.onDone = ({ text }) => {...}   the whole answer.',
    '  run.onError = (error) => {...}   it failed, or was stopped (then error.stopped is true); error.message says why in plain words. Show it, with a way to try again.',
    '  run.stop()   stops it: give him a way to stop it while it writes.',
    '- The first words take about 3 seconds. On his press, show something at once (that OpenClaw is working), and draw what arrives as it arrives. Never leave a press with nothing changing on the page.',
    '- Keep what was streamed in his state (as it lands, and on done), and draw it from his state after a reload. Never ask again for what is already saved.',
    '- A reload (or a rewrite of the page) cuts off an answer being written, and it never goes on by itself: draw what was saved and give him a "Continue" control that asks again on his press.',
    'Example (button, state and the drawing are the page\'s own):',
    '<script>',
    '  button.addEventListener("click", () => {',
    '    const run = journal.live({ ask: "Why is b wrong for P7? Two sentences.", about: { q: "P7", picked: "b" } });',
    '    // here: change the page at once, so the press shows',
    '    run.onText = (piece, whole) => { /* draw whole where it belongs */ };',
    '    run.onDone = ({ text }) => { state.why = text; journal.state.set(state); };',
    '    run.onError = (error) => { /* show error.message, with a way to try again */ };',
    '  });',
    '</script>',
    '',
    'BOXES (optional: panels he drags and sizes, with no drag code of yours)',
    '- Use them only if movable, resizable panels suit this page. Your own layout, and your own drag, are just as welcome: a page without these attributes is left exactly as you made it.',
    '- A container <div data-j-boxes> whose direct children <section data-j-box="<id>"> are the boxes. Give each box an id of its own that never changes (q1, notes, more-1): his arrangement is saved by these ids.',
    '- The Journal gives each box a grip on its top edge to move it, a handle on its right edge for its width (a quarter, a third, a half ... of the row) and one on its bottom edge for its height. It saves his arrangement apart from his state and puts it back by itself. Write no drag or resize code for boxes, and never order or size the boxes yourself.',
    '- Boxes sit in a wrapping row 16 px apart (set gap on the container for other spacing), each the full width at first. Style a box’s inside and its look, but never set display, width, flex or order on the container or on a box.',
    '- A box may hold boxes of its own: a data-j-boxes container inside it. An id may come back: a box you remove and later add again with the same id takes the place and size he gave it.',
    '- The Journal moves box elements around the page. Find a box by its id (document.querySelector(\'[data-j-box="q7"]\')), never by its place, and change what is inside a box instead of rebuilding the container (never set innerHTML on a data-j-boxes container after the page is drawn).',
    '- journal.box.grow(box, button): call it right after you put a new box into a data-j-boxes container on his press, with the control he pressed. The box grows out of it and is scrolled into view.',
    '- journal.box.close(box): shrinks the box away and removes it.',
    '- journal.box.reset(): forgets his arrangement and puts the boxes back as the page placed them (for a "Reset layout" control).',
    '',
    'HIS STATE',
    '- Keep all of his input in one object (what he did, where he is, when he started), saved with journal.state.set.',
    '- When you rewrite the page, it still gets the state the old version saved: read an older shape without failing (fill in what is missing). Rewriting the file never wipes his state, and you never wipe it either unless he asks to start over.',
    `- Read it: curl -s '${base}/api/tasks/workspace?id=${id}' and look under "pages": each has block, path, label, state, savedAt and by.`,
    `- Write it (to grade and put marks back, or to reset when he asks): post {"taskId":"${id}","action":"page-state","id":"<file block id>","state":{...}} to ${base}/api/tasks/workspace, as any workspace change (a JSON file and --data-binary @file). What you write replaces the whole state, so keep his input in it. The open page gets it in journal.state.onChange within a few seconds.`,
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
