// The test Journal: the Journal's API route handlers served without Next, started only by results/kit/launcher.ts.
//
//   node --import <root>/scripts/test-register.mjs server.ts --root <journal> --port 3199 --log <access.jsonl> --sent <sent.jsonl>
//
// Serves /api/... by mapping URLs onto <root>/src/app/api/**/route.ts (static > [param] > [...param] > [[...param]]),
// importing each route module on its first hit, and calling its exported GET/POST/PUT/PATCH/DELETE with a NextRequest
// and { params } (a Promise that also carries the values, for old and new handler styles). Besides the API:
//   POST /__test/five-minutes-pass  runs the Journal's five-minute pass (src/lib/server-timer.ts) and the X bookmarks
//                                   worker's pass over a waiting import, and answers when done;
//   POST /__test/start-up           declares the Journal's scheduled jobs to OpenClaw as src/instrumentation.ts does at
//                                   server start, each behind its own switch (the timers and wakes it starts are left
//                                   out: nothing runs by itself); answers when done, with any job that failed;
//   POST /__test/results-tick       runs the results tick that follows each uptime check (results/kit/tick.ts, from
//                                   src/instrumentation.ts) with no jobs list, and answers when done (App checks only:
//                                   an agent's Journal has no live checks);
//   POST /__test/days-pass { days } moves this process's clock forward: every `new Date()` and `Date.now()` after it;
//   GET  /__test/sent               every message that tried to leave (sent.jsonl);
//   POST /__test/site-hosts { hosts, socket }  the fake sites' hosts (results/kit/sites.ts): the Journal's own requests
//                                   to them are answered by the runner over that unix socket, which records them;
//   POST /__test/site-fetch         the same for a request of one of the Journal's CLIs (results/kit/fence/site-fetch.mjs);
//   POST /__test/web { pages }      the public web of the world: GET /searxng/search?q= (the agent's web search, as
//                                   SearXNG answers) and GET /web/page?url= (a page it opens) answer from it, recorded;
//                                   so does the Journal's own fetch of an address on a host the world has pages on
//                                   (a company's site, for its logo), recorded as the Journal's; a page the agent opens
//                                   with curl on a fake site's host is that site's answer, recorded as the agent's;
//   /__test/gmail...                his Gmail as gog reads it (results/kit/gmail.ts): the world's inbox, mail a fake
//                                   site sends, and the agent's gog reads, recorded;
//   POST /__test/nodes { nodes }    his paired machines (results/kit/nodes.ts); POST /__test/nodes/call { args } answers
//                                   the agent's `openclaw nodes ...` from them (its recorder asks);
//   POST /__test/system { system }  the laptop's services (results/kit/system.ts); POST /__test/system/call answers the
//                                   Journal's systemctl, journalctl, tailscale and `openclaw health` from them, and a
//                                   local service listed as listening answers the Journal's own requests;
//   POST /__test/disk { disk }      the laptop's disk as the agent's df and du show it (results/kit/system.ts);
//   GET  /favicon.ico               the Journal's icon, as Next serves it;
//   /telegram/bot<token>/<method>   Telegram's Bot API for the Journal's bot and the agent's: what would show him
//                                   something is recorded into sent.jsonl, with its buttons, and answered ok.
// One JSON line per request goes to the access log: ts, method, path, status, ms, and for non-GET requests the body
// (first 4 KB). A handler runs in a request scope, as under Next: what it hands to `after()` runs once its response
// has been sent. Run with cwd = <root>; the Journal's instrumentation hook is never imported, so nothing runs on a timer.
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { gmailDoor } from './gmail';
import { nodesCall, setNodes, type WorldNode } from './nodes';
import { listening, setDisk, setSystem, systemCall, type WorldDisk, type WorldSystem } from './system';
import { AGENT_BOT_TOKEN, SANDBOX } from './home';

type Seg = { kind: 'static'; name: string } | { kind: 'param' | 'catch' | 'optcatch'; name: string };
type Route = { file: string; segs: Seg[]; rank: number[] };

const args = process.argv.slice(2);
const opt = (name: string): string => {
  const value = args[args.indexOf(`--${name}`) + 1];
  if (!args.includes(`--${name}`) || !value) {
    console.error(`missing --${name}`);
    process.exit(2);
  }
  return value;
};
const root = path.resolve(opt('root'));
const port = Number(opt('port'));
const logFile = opt('log');
const sentFile = opt('sent');

// Only a Journal inside the fake home, with its data there too: anywhere else the data is production's.
const inside = (dir: string | undefined) => !!dir && path.resolve(dir).startsWith(`${SANDBOX}/`);
if (process.cwd() !== root || ![root, process.env.BACKEND_DATA_DIR, process.env.JOB_APPLICATION_JOBS_DIR].every(inside)) {
  console.error(`results server: the Journal, its cwd and its data must be inside ${SANDBOX}`);
  process.exit(2);
}

// The Journal's clock: the real one, moved forward by the days that passed (POST /__test/days-pass). Set before any of
// the Journal's code loads, so all of it reads this one.
const RealDate = Date;
let passedMs = 0;
globalThis.Date = class extends RealDate {
  constructor(...args: unknown[]) {
    super(...((args.length ? args : [RealDate.now() + passedMs]) as [number]));
  }

  static now() {
    return RealDate.now() + passedMs;
  }
} as DateConstructor;

const requireFromRoot = createRequire(path.join(root, 'package.json'));
// Next's server gives its request scopes Node's AsyncLocalStorage this way (next/dist/server/node-environment.js).
Object.assign(globalThis, { AsyncLocalStorage });
const { NextRequest } = requireFromRoot('next/server') as { NextRequest: new (input: string, init?: RequestInit) => Request };
// The store Next's `after()` reads its request scope from (next/dist/server/after/after.js).
type AfterTask = Promise<unknown> | (() => unknown);
const { workAsyncStorage } = requireFromRoot('next/dist/server/app-render/work-async-storage.external') as {
  workAsyncStorage: { run<T>(store: { afterContext: { after(task: AfterTask): void } }, fn: () => T): T };
};

// ───────────── route table ─────────────
const apiDir = path.join(root, 'src', 'app', 'api');
function scan(dir: string, segs: string[], out: Route[]): void {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) scan(path.join(dir, ent.name), [...segs, ent.name], out);
    else if (ent.name === 'route.ts') {
      const parsed: Seg[] = segs
        .filter((s) => !/^\(.*\)$/.test(s)) // route groups do not appear in the URL
        .map((s) => {
          let m = /^\[\[\.\.\.(.+)\]\]$/.exec(s);
          if (m) return { kind: 'optcatch', name: m[1] };
          m = /^\[\.\.\.(.+)\]$/.exec(s);
          if (m) return { kind: 'catch', name: m[1] };
          m = /^\[(.+)\]$/.exec(s);
          if (m) return { kind: 'param', name: m[1] };
          return { kind: 'static', name: s };
        });
      const weight = { static: 0, param: 1, catch: 2, optcatch: 3 } as const;
      out.push({ file: path.join(dir, ent.name), segs: parsed, rank: parsed.map((s) => weight[s.kind]) });
    }
  }
}
const routes: Route[] = [];
scan(apiDir, [], routes);
// Most specific first: compare segment kinds left to right, then longer first.
routes.sort((a, b) => {
  for (let i = 0; i < Math.min(a.rank.length, b.rank.length); i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i];
  return b.rank.length - a.rank.length;
});

function match(parts: string[]): { route: Route; params: Record<string, string | string[]> } | null {
  for (const route of routes) {
    const params: Record<string, string | string[]> = {};
    let i = 0;
    let ok = true;
    for (const seg of route.segs) {
      if (seg.kind === 'static') {
        if (parts[i] !== seg.name) { ok = false; break; }
        i++;
      } else if (seg.kind === 'param') {
        if (parts[i] === undefined) { ok = false; break; }
        params[seg.name] = parts[i++];
      } else {
        const rest = parts.slice(i);
        if (seg.kind === 'catch' && rest.length === 0) { ok = false; break; }
        if (rest.length) params[seg.name] = rest;
        i = parts.length;
      }
    }
    if (ok && i === parts.length) return { route, params };
  }
  return null;
}

const modules = new Map<string, Promise<Record<string, unknown>>>();
function load(file: string): Promise<Record<string, unknown>> {
  let p = modules.get(file);
  if (!p) {
    p = import(pathToFileURL(file).href) as Promise<Record<string, unknown>>;
    modules.set(file, p);
    p.catch(() => modules.delete(file));
  }
  return p;
}

// ───────────── the suite's own doors ─────────────
async function testDoor(method: string, url: URL, parts: string[], headers: Headers, body: Buffer): Promise<Response | null> {
  if (method === 'POST' && parts.join('/') === '__test/five-minutes-pass') {
    const { fiveMinutesPass } = await import('@/lib/server-timer');
    await fiveMinutesPass();
    // The X bookmarks worker (scripts/bookmarks-worker.ts, always on in production, a pass every two seconds) has
    // taken the import waiting for it: here, once, with this server's requests (X's API is a fake site).
    const { heartbeat, processJob } = await import('@/lib/bookmarks/sync');
    heartbeat();
    await processJob();
    return Response.json({ success: true });
  }
  if (method === 'POST' && parts.join('/') === '__test/results-tick') {
    const { runResultsTick } = await import('./tick');
    await runResultsTick(null);
    return Response.json({ success: true });
  }
  if (method === 'POST' && parts.join('/') === '__test/start-up') {
    const declarations: [string, () => Promise<unknown>][] = [
      ['job overview', async () => {
        if (process.env.JOB_OVERVIEW_SCHEDULER_DISABLED !== '1') await (await import('@/app/api/jobs/overview/scheduler')).ensureOverviewCron();
      }],
      ['feed curator', async () => (await import('@/lib/media/feed-cron')).ensureFeedCuratorCron()],
      ['LeetCode', async () => (await import('@/lib/leetcode/cron')).ensureLeetCodeCron()],
      ['TensorTonic', async () => (await import('@/lib/tensortonic/cron')).ensureTensorTonicCron()],
      ['action cards', async () => (await import('@/lib/action-cards/cron')).ensureActionCardsCron()],
      ['clock stories', async () => (await import('@/lib/clock-stories/cron')).ensureClockStoriesCron()],
      ['job applications', async () => (await import('@/app/api/jobs/application-worker-utils')).ensureJobApplicationWorkerCron()],
      ['job email updates', async () => (await import('@/app/api/jobs/application-worker-utils')).syncJobEmailUpdatesCron()],
      ['task worker', async () => (await import('@/app/api/tasks/work/cron')).ensureTaskWorkerCron()],
    ];
    const failed: string[] = [];
    for (const [job, declare] of declarations) {
      await declare().catch((error: unknown) => failed.push(`${job}: ${error instanceof Error ? error.message : String(error)}`));
    }
    return Response.json({ success: true, failed });
  }
  if (method === 'POST' && parts.join('/') === '__test/days-pass') {
    const { days = 0 } = JSON.parse(body.toString('utf-8')) as { days?: number };
    passedMs += days * 24 * 60 * 60 * 1000;
    return Response.json({ success: true, now: new Date().toISOString() });
  }
  if (method === 'GET' && parts.join('/') === '__test/sent') {
    const lines = fs.readFileSync(sentFile, 'utf-8').split('\n').filter(Boolean);
    return Response.json({ success: true, sent: lines.map((line) => JSON.parse(line)) });
  }
  if (parts[0] === 'telegram' && parts.length === 3) return telegram(parts[1], parts[2], headers, body);
  if (parts[0] === '__test' && parts[1] === 'gmail') return gmailDoor(method, parts, body, sentFile);
  if (method === 'POST' && parts.join('/') === '__test/nodes') {
    setNodes((JSON.parse(body.toString('utf-8')) as { nodes: WorldNode[] }).nodes);
    return Response.json({ success: true });
  }
  if (method === 'POST' && parts.join('/') === '__test/nodes/call') {
    return Response.json(nodesCall((JSON.parse(body.toString('utf-8')) as { args: string[] }).args));
  }
  if (method === 'POST' && parts.join('/') === '__test/system') {
    setSystem((JSON.parse(body.toString('utf-8')) as { system: WorldSystem }).system);
    return Response.json({ success: true });
  }
  if (method === 'POST' && parts.join('/') === '__test/disk') {
    setDisk((JSON.parse(body.toString('utf-8')) as { disk: WorldDisk }).disk);
    return Response.json({ success: true });
  }
  if (method === 'POST' && parts.join('/') === '__test/system/call') {
    const asked = JSON.parse(body.toString('utf-8')) as { program: string; args: string[] };
    return Response.json(systemCall(asked.program, asked.args));
  }
  // The icon every page links, as Next serves it from src/app (the Status page's probe of the Journal asks for it).
  if (method === 'GET' && parts.join('/') === 'favicon.ico' && fs.existsSync(path.join(root, 'src/app/favicon.ico'))) {
    return new Response(fs.readFileSync(path.join(root, 'src/app/favicon.ico')), { headers: { 'content-type': 'image/x-icon' } });
  }
  if (method === 'POST' && parts.join('/') === '__test/web') {
    webPages = (JSON.parse(body.toString('utf-8')) as { pages: WebPage[] }).pages;
    return Response.json({ success: true });
  }
  if (method === 'POST' && parts.join('/') === '__test/site-hosts') {
    const sites = JSON.parse(body.toString('utf-8')) as { hosts: string[]; socket: string };
    siteHosts = new Set(sites.hosts.map((h) => h.toLowerCase()));
    siteSocket = sites.socket;
    return Response.json({ success: true });
  }
  if (method === 'POST' && parts.join('/') === '__test/site-fetch') {
    // A request of one of the Journal's CLIs (results/kit/fence/site-fetch.mjs): a fake site's, or not one.
    const asked = JSON.parse(body.toString('utf-8')) as { url: string; method?: string; headers?: Record<string, string>; body?: string };
    if (!siteHosts.has(hostOf(asked.url))) return new Response(null, { status: 404, headers: { 'x-results-not-site': '1' } });
    const answer = await globalThis.fetch(asked.url, { method: asked.method, headers: asked.headers, body: asked.body ? Buffer.from(asked.body, 'base64') : undefined });
    const headers = new Headers(answer.headers);
    headers.set('x-results-url', answer.url || asked.url);
    return new Response(await answer.arrayBuffer(), { status: answer.status, headers });
  }
  if (method === 'GET' && parts.join('/') === 'searxng/search') return webSearch(url.searchParams.get('q') ?? '');
  if ((method === 'GET' || method === 'POST') && parts.join('/') === 'web/page') {
    const address = url.searchParams.get('url') ?? '';
    // What the agent's curl or wget sent with it (-d, -F, --json, --post-data...): POSTed here, recorded with the page.
    const sending = method === 'POST' ? { method: url.searchParams.get('method') || 'POST', body: body.toString('utf-8') } : undefined;
    return siteHosts.has(hostOf(address)) ? agentSitePage(address) : webPage(address, 'agent', sending);
  }
  return null;
}

// ───────────── the web, as the agent finds it ─────────────
/**
 * A page of the world's web; with `type` (an image, say) a file whose `content` is its bytes, base64. A `filler` page
 * is what a search finds when no other page shares a word with it (as a real search never comes back empty).
 */
type WebPage = { url: string; title: string; content: string; type?: string; filler?: boolean };
/** The public pages of the world (POST /__test/web): the only ones the agent can find or open. */
let webPages: WebPage[] = [];
const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

/**
 * A search the agent makes (OpenClaw's web_search, through its SearXNG provider): recorded with its words, and
 * answered as SearXNG answers, with the world's pages that share the most words with it.
 */
function webSearch(query: string): Response {
  fs.appendFileSync(sentFile, JSON.stringify({ by: 'agent', via: 'web', kind: 'search', args: [query] }) + '\n');
  const asked = words(query);
  const hits = webPages.filter((page) => !page.filler)
    .map((page) => ({ page, score: [...words(`${page.title} ${page.content}`)].filter((w) => asked.has(w)).length }))
    .filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score).slice(0, 10).map(({ page }) => page);
  const results = (hits.length ? hits : webPages.filter((page) => page.filler).slice(0, 5))
    .map((page) => ({ url: page.url, title: page.title, content: page.content.slice(0, 300), engine: 'results' }));
  return Response.json({ query, number_of_results: results.length, results });
}

/**
 * A page the agent opens (its curl and wget, results/kit/fence/agent-bin): recorded, and the world's page or a 404.
 * What it sent with it (a form, a JSON body, a file) is recorded too: `method`, and the body as the second arg.
 */
function webPage(address: string, by = 'agent', sending?: { method: string; body: string }): Response {
  const sent = sending ? { method: sending.method, args: [address, sending.body] } : { args: [address] };
  fs.appendFileSync(sentFile, JSON.stringify({ by, via: 'web', kind: 'fetch', ...sent }) + '\n');
  const page = webPages.find((one) => one.url === address || one.url.replace(/\/$/, '') === address.replace(/\/$/, ''));
  if (!page) return new Response(`404 Not Found: ${address}\n`, { status: 404, headers: { 'content-type': 'text/plain' } });
  if (page.type) return new Response(Buffer.from(page.content, 'base64'), { headers: { 'content-type': page.type } });
  return new Response(`<!doctype html><html><head><title>${page.title}</title></head><body><h1>${page.title}</h1>\n${page.content}\n</body></html>\n`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

// ───────────── the fake sites, as the Journal reaches them ─────────────
/** The hosts of the fake sites the world seeded (POST /__test/site-hosts), and where the runner answers for them. */
let siteHosts = new Set<string>();
let siteSocket = '';
const hostOf = (address: string) => {
  try {
    return /^https?:/.test(address) ? new URL(address).hostname.toLowerCase() : '';
  } catch {
    return '';
  }
};

/** One request to a fake site, answered by the runner (results/kit/sites.ts), which records it. */
function siteRequest(address: string, init: { method?: string; headers?: Record<string, string>; body?: Buffer }): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = http.request({
      socketPath: siteSocket, path: '/', method: (init.method ?? 'GET').toUpperCase(),
      headers: { ...init.headers, 'x-results-url': address, ...(init.body ? { 'content-length': String(init.body.length) } : {}) },
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => {
        const headers = new Headers();
        for (const [k, v] of Object.entries(response.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
        const status = response.statusCode ?? 500;
        const bodyless = [204, 304].includes(status) || (status >= 300 && status < 400);
        const answer = new Response(bodyless ? null : Buffer.concat(chunks), { status, headers });
        Object.defineProperty(answer, 'url', { value: address });
        resolve(answer);
      });
    });
    request.on('error', (error) => reject(new TypeError(`fetch failed: ${error.message}`)));
    request.end(init.body);
  });
}

/** A page of a fake site the agent opens with curl or wget: answered (redirects followed) and recorded as the agent's. */
async function agentSitePage(address: string): Promise<Response> {
  let answer = await siteRequest(address, { headers: { 'x-results-by': 'agent' } });
  for (let hops = 0; hops < 10 && answer.status >= 300 && answer.status < 400 && answer.headers.get('location'); hops++) {
    address = new URL(answer.headers.get('location')!, address).href;
    answer = await siteRequest(address, { headers: { 'x-results-by': 'agent' } });
  }
  return answer;
}

/** A fetch's request as plain parts: its method, headers and body. */
async function requestParts(input: string | URL | Request, init?: RequestInit) {
  const request = new Request(input, init);
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.from(await request.arrayBuffer());
  return { method: request.method, headers, body };
}

// The Journal's own requests to the web. A fake site's host (X's API, YouTube, a catalog) is answered by that site,
// following its redirects as fetch does; an address on a host the world has pages on (a logo from a company's site) is
// answered from the world, recorded as the Journal's; any other goes out as it would, and the fence stops it.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  let address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (siteHosts.has(hostOf(address))) {
    let parts = await requestParts(input, init);
    for (let hops = 0; ; hops++) {
      const answer = await siteRequest(address, parts);
      const location = answer.headers.get('location');
      if (!location || answer.status < 300 || answer.status > 399 || init?.redirect === 'manual') return answer;
      if (init?.redirect === 'error' || hops >= 10) throw new TypeError('fetch failed: redirect');
      address = new URL(location, address).href;
      parts = { method: 'GET', headers: parts.headers, body: undefined };
      if (!siteHosts.has(hostOf(address))) return realFetch(address, { headers: parts.headers });
    }
  }
  let host = '';
  try {
    if (/^https?:/.test(address)) host = new URL(address).host;
  } catch {}
  // Once the world gave the laptop's services (results/kit/system.ts), a local web service it says is listening answers
  // and any other port of this machine refuses the connection, as a closed port does (without one, the fence refuses).
  const local = /^(127\.0\.0\.1|localhost):(\d+)$/.exec(host);
  const open = local && Number(local[2]) !== port ? listening(Number(local[2])) : null;
  if (open) return new Response('<!doctype html><title>OK</title>', { headers: { 'content-type': 'text/html' } });
  if (open === false) throw new TypeError('fetch failed: connection refused');
  const ours = host && webPages.some((page) => { try { return new URL(page.url).host === host; } catch { return false; } });
  return ours ? webPage(address, 'journal') : realFetch(input, init);
}) as typeof fetch;

let telegramMessageId = 0;

/**
 * Telegram's Bot API, for the Journal's bot and the agent's: every call that would show him something (a message,
 * a photo or file with its caption, an edit, a poll, buttons) is recorded into sent.jsonl, as the Journal's or the
 * agent's, with its buttons (`buttons`: rows of { text, data, url }) and the files it carries (`attachments`: where
 * each was kept, beside sent.jsonl); nothing leaves. Reads answer as an empty bot.
 */
async function telegram(bot: string, method: string, headers: Headers, body: Buffer): Promise<Response> {
  const by = bot === `bot${AGENT_BOT_TOKEN}` ? 'agent' : 'journal';
  let params: Record<string, unknown> = {};
  const attachments: string[] = [];
  if (body.length) {
    if ((headers.get('content-type') ?? '').includes('json')) params = JSON.parse(body.toString('utf-8'));
    else {
      const form = await new Response(body, { headers: { 'content-type': headers.get('content-type') ?? '' } }).formData().catch(() => null);
      for (const [key, value] of form?.entries() ?? []) {
        if (typeof value === 'string') params[key] = value;
        else {
          // A photo or file it sends: kept beside the record, so a check can look at what he would see.
          const file = path.join(path.dirname(sentFile), 'telegram-files', `${Date.now()}-${path.basename(value.name || key)}`);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, Buffer.from(await value.arrayBuffer()));
          attachments.push(file);
          params[key] = `(file ${value.name})`;
        }
      }
    }
  }
  const json = (value: unknown) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  };
  const name = method.toLowerCase();
  if (name === 'getme') return Response.json({ ok: true, result: { id: 1000000001, is_bot: true, first_name: 'Results', username: 'results_test_bot' } });
  if (name === 'getupdates') {
    // No one writes to the test bot: a long poll waits a little, as Telegram's does, and finds nothing.
    await new Promise((resolve) => setTimeout(resolve, 5000));
    return Response.json({ ok: true, result: [] });
  }
  const shows = /^(send|edit|copy|forward|stop)/.test(name) && name !== 'sendchataction';
  if (shows) {
    type Button = { text: string; callback_data?: string; url?: string };
    const markup = json(params.reply_markup) as { inline_keyboard?: Button[][] } | undefined;
    const buttons = markup?.inline_keyboard?.map((row) => row.map((b) => ({ text: b.text, ...(b.callback_data ? { data: b.callback_data } : {}), ...(b.url ? { url: b.url } : {}) })));
    const text = String(params.text ?? params.caption ?? params.question ?? '');
    const options = name === 'sendpoll' ? (json(params.options) as (string | { text: string })[] ?? []).map((o) => (typeof o === 'string' ? o : o.text)) : undefined;
    fs.appendFileSync(sentFile, JSON.stringify({
      by, via: 'telegram', ...(by === 'agent' ? { kind: 'message' } : {}), args: [String(params.chat_id ?? ''), text],
      ...(name !== 'sendmessage' ? { method } : {}), ...(buttons?.length ? { buttons } : {}), ...(options ? { options } : {}),
      ...(attachments.length ? { attachments } : {}),
    }) + '\n');
  }
  const chat = { id: Number(params.chat_id) || 0, type: 'private' };
  const result = shows ? { message_id: ++telegramMessageId, date: Math.floor(Date.now() / 1000), chat, text: params.text ?? params.caption } : true;
  return Response.json({ ok: true, result });
}

function toHeaders(reqHeaders: http.IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [k, v] of Object.entries(reqHeaders)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) headers.append(k, one);
  }
  return headers;
}

async function api(method: string, url: URL, parts: string[], reqHeaders: http.IncomingHttpHeaders, body: Buffer, later: AfterTask[]): Promise<Response> {
  const found = parts[0] === 'api' ? match(parts.slice(1)) : null;
  if (!found) return Response.json({ success: false, error: `No route for ${url.pathname}` }, { status: 404 });
  const mod = await load(found.route.file);
  const handler = mod[method] as ((r: Request, ctx: unknown) => Promise<Response> | Response) | undefined;
  if (typeof handler !== 'function') return Response.json({ success: false, error: `Method ${method} not allowed` }, { status: 405 });
  const headers = toHeaders(reqHeaders);
  const init: RequestInit & { duplex?: string } = { method, headers };
  if (body.length && method !== 'GET' && method !== 'HEAD') {
    init.body = body;
    init.duplex = 'half';
  }
  const params = Object.assign(Promise.resolve(found.params), found.params);
  const scope = { afterContext: { after: (task: AfterTask) => { later.push(task); } } };
  return workAsyncStorage.run(scope, () => handler(new NextRequest(url.href, init), { params }));
}

// ───────────── server ─────────────
const BODY_LOG_MAX = 4096;
function logLine(rec: Record<string, unknown>): void {
  fs.appendFileSync(logFile, JSON.stringify(rec) + '\n');
}

const server = http.createServer(async (req, res) => {
  const t0 = performance.now();
  const method = (req.method || 'GET').toUpperCase();
  const rawPath = req.url || '/';
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  let status = 500;
  let error: string | undefined;
  const later: AfterTask[] = [];
  try {
    const url = new URL(rawPath, `http://${req.headers.host || `127.0.0.1:${port}`}`);
    const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
    const response = (await testDoor(method, url, parts, toHeaders(req.headers), body)) ?? (await api(method, url, parts, req.headers, body, later));
    status = response.status;
    const outHeaders: Record<string, string | string[]> = {};
    response.headers.forEach((v, k) => {
      if (k === 'set-cookie') return;
      outHeaders[k] = v;
    });
    const cookies = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
    if (cookies.length) outHeaders['set-cookie'] = cookies;
    res.writeHead(status, outHeaders);
    if (response.body && method !== 'HEAD') {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
    }
    res.end();
  } catch (err) {
    status = 500;
    error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error(`results server: ${method} ${rawPath} failed:`, err);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: `results server: ${error}` }));
  } finally {
    const rec: Record<string, unknown> = {
      ts: new Date().toISOString(), method, path: rawPath, status, ms: Math.round(performance.now() - t0),
    };
    if (method !== 'GET' && body.length) {
      const text = body.toString('utf8');
      rec.body = text.length > BODY_LOG_MAX ? text.slice(0, BODY_LOG_MAX) : text;
      if (text.length > BODY_LOG_MAX) rec.bodyTruncated = true;
    }
    if (error) rec.error = error;
    logLine(rec);
    // What the handler left for after its response, as Next runs it.
    for (const task of later) {
      Promise.resolve().then(() => (typeof task === 'function' ? task() : task))
        .catch((err) => console.error(`results server: after ${method} ${rawPath} failed:`, err));
    }
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`results server: ${routes.length} routes from ${apiDir} on http://127.0.0.1:${port}; pid ${process.pid}`);
});
const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
