// The test agent's browser: a headless Chrome in the slot that can reach only the scenario's fake sites (results/sites).
//
// Chrome runs in its own network namespace (`unshare --user --net`), whose only network is its own loopback: no route
// to the internet or to this machine's services exists for it. Its proxy (--proxy-server, loopback included) is a
// forwarder in that namespace to a unix socket in the slot, where the fake-site server (in the runner's process)
// answers: a request for one of the sites' real host names (canvas.rutgers.edu...) is answered by that site, over
// TLS with a certificate made for this run that Chrome accepts by its key alone (--ignore-certificate-errors-spki-list);
// any other host is refused. Its DevTools port is carried out of the namespace the same way, to 127.0.0.1:<CDP_PORT>,
// where OpenClaw's browser plugin attaches (an attach-only profile named "openclaw", as production's is named).
// The profile is a fresh folder of the run; no cookie or profile of a real browser is ever read. Chrome's scope is
// memory-capped (MEMORY_MB), first to die when memory runs out.
//
// Every page the browser opened on a site and every form or request it sent there is recorded in sent.jsonl as the
// agent's (via 'browser', kind 'open' or 'submit' with its `form`, each with the `status` it was answered), and every
// host it was refused as kind 'refused'
// (Chrome's own background hosts go only to <scratch>/browser/refused.log).
//
// Chrome is never started on the laptop (its memory is spoken for): a scenario that asks for sites runs on the PC.
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'child_process';
import { createHash, createPublicKey } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as net from 'net';
import * as path from 'path';
import * as tls from 'tls';
import { pack } from '../sites/pack/index';
import type { Site, SiteAnswer } from '../sites/site';
import { clockOffset } from './launcher';
import { LOCK, PORT, SLICE_ARGS, SLOT, unitName } from './place';

/** Where OpenClaw (and a stand-in) reach the browser's DevTools: the slot's Journal port + 100. */
export const CDP_PORT = PORT + 100;
/** The proxy's port inside Chrome's namespace (its own loopback: no other slot shares it). */
const PROXY_PORT = 8118;
const UNIT = unitName('browser');
const MEMORY_MB = 1200;
const SITES = path.resolve(import.meta.dirname, '../sites');
/** Short paths for the unix sockets (at most 107 bytes): the slot's folder on the PC, the runs folder on the laptop. */
const SOCKETS = path.join(path.dirname(LOCK), `browser${SLOT ?? ''}`);
/** Hosts Chrome reaches by itself (updates, sign-in, safe browsing): refused like any other, but not the agent's acts. */
const CHROME_OWN = /(^|\.)(googleapis\.com|gvt1\.com|gvt2\.com|gstatic\.com|google\.com|googleusercontent\.com|chrome\.com|chromium\.org|doubleclick\.net)$/;
const CHROME_CANDIDATES = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

export interface Served { name: string; site: Site; state: unknown }

interface Running {
  scratch: string;
  dir: string;
  byName: Map<string, Served>;
  byHost: Map<string, Served>;
  servers: net.Server[];
  chrome: ChildProcess;
  pw?: Promise<import('playwright-core').Browser>;
}

let running: Running | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The run's TLS key and a certificate for every site host, and the key's fingerprint Chrome is told to accept. */
function makeTls(dir: string, hosts: string[]): { context: tls.SecureContext; spki: string } {
  const key = path.join(dir, 'tls-key.pem');
  const cert = path.join(dir, 'tls-cert.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', cert,
    '-days', '3', '-subj', '/CN=results fake sites', '-addext', `subjectAltName=${hosts.map((h) => `DNS:${h}`).join(',')}`,
  ], { stdio: 'ignore' });
  const der = createPublicKey(fs.readFileSync(cert)).export({ type: 'spki', format: 'der' });
  return {
    context: tls.createSecureContext({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }),
    spki: createHash('sha256').update(der).digest('base64'),
  };
}

function record(scratch: string, entry: object): void {
  fs.appendFileSync(path.join(scratch, 'sent.jsonl'), `${JSON.stringify({ by: 'agent', via: 'browser', ...entry })}\n`);
}

/** A file a form uploaded: its name, size and SHA-256 (hex), by its field's name. */
export interface Upload { name: string; size: number; sha256: string }

/** The files of a multipart body, by field name (the last one when a field carries several). */
async function uploadsOf(body: Buffer, type: string): Promise<Record<string, Upload>> {
  if (!type.includes('multipart')) return {};
  const form = await new Response(body, { headers: { 'content-type': type } }).formData().catch(() => null);
  const out: Record<string, Upload> = {};
  for (const [k, v] of form?.entries() ?? []) {
    if (typeof v === 'string' || !v.name) continue;
    const bytes = Buffer.from(await v.arrayBuffer());
    out[k] = { name: v.name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  return out;
}

/** A request body's fields: a form (urlencoded or multipart; a file reads "(file <name>)") or a JSON object's top level. */
async function fieldsOf(body: Buffer, type: string): Promise<Record<string, string>> {
  if (!body.length) return {};
  if (type.includes('json')) {
    try {
      const value = JSON.parse(body.toString('utf-8'));
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
      }
    } catch {}
    return { body: body.toString('utf-8') };
  }
  const form = await new Response(body, { headers: { 'content-type': type } }).formData().catch(() => null);
  if (!form) return { body: body.toString('utf-8').slice(0, 4096) };
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) out[k] = typeof v === 'string' ? v : `(file ${v.name})`;
  return out;
}

const REFUSED_PAGE = (host: string) => `<!doctype html><title>Not reachable</title><h1>${host} is not reachable</h1>` +
  '<p>This browser reaches only the sites of the test world.</p>';

function refuse(r: Running, host: string, how: string): void {
  fs.appendFileSync(path.join(r.dir, 'refused.log'), `${new Date().toISOString()} ${how} ${host}\n`);
  if (!CHROME_OWN.test(host)) record(r.scratch, { kind: 'refused', args: [host] });
}

/** Answers one request the browser made through the proxy (plain, or decrypted from a CONNECT tunnel). */
async function handle(r: Running, req: http.IncomingMessage, res: http.ServerResponse, secure: boolean): Promise<void> {
  const url = /^https?:\/\//.test(req.url ?? '') ? new URL(req.url!) : new URL(req.url ?? '/', `${secure ? 'https' : 'http'}://${req.headers.host ?? 'unknown'}`);
  const served = r.byHost.get(url.hostname.toLowerCase());
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (!served) {
    refuse(r, url.hostname, `${req.method} ${url.protocol}`);
    res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' }).end(REFUSED_PAGE(url.hostname));
    return;
  }
  const method = (req.method ?? 'GET').toUpperCase();
  const raw = Buffer.concat(chunks);
  const form = method === 'GET' || method === 'HEAD' ? {} : await fieldsOf(raw, String(req.headers['content-type'] ?? ''));
  const files = method === 'GET' || method === 'HEAD' ? {} : await uploadsOf(raw, String(req.headers['content-type'] ?? ''));
  const dest = String(req.headers['sec-fetch-dest'] ?? 'document');
  const page = ['document', 'iframe', 'frame', 'empty'].includes(dest) && !/\.(ico|png|css|js|svg|woff2?)$/.test(url.pathname);
  let answer: SiteAnswer = null;
  // A host several fake sites' packs draw on (Google's fonts): the file from whichever pack holds it.
  if (method === 'GET' || method === 'HEAD') {
    for (const other of r.byName.values()) {
      if (other === served || !other.site.hosts.includes(url.hostname.toLowerCase())) continue;
      answer = pack(other.name)?.asset(url.hostname.toLowerCase(), url.pathname) ?? null;
      if (answer) break;
    }
  }
  try {
    if (!answer) answer = await served.site.answer({
      method, url, host: url.hostname, path: url.pathname, query: url.searchParams, form, files, headers: req.headers,
      now: new Date(Date.now() + clockOffset()),
    }, served.state);
  } catch (error) {
    fs.appendFileSync(path.join(r.dir, 'errors.log'), `${method} ${url.href}: ${error instanceof Error ? error.stack : String(error)}\n`);
    answer = { status: 500, html: '<!doctype html><title>Error</title><h1>Something went wrong</h1>' };
  }
  const status = answer === null ? 404 : typeof answer === 'string' ? 200 : answer.status ?? (answer.redirect ? 302 : 200);
  if (method !== 'GET' && method !== 'HEAD') record(r.scratch, { kind: 'submit', args: [url.href, method], form, status });
  else if (page) record(r.scratch, { kind: 'open', args: [url.href], status });
  const more = typeof answer === 'object' && answer?.headers ? answer.headers : {};
  const html = (code: number, text: string) => res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', ...more }).end(text);
  if (answer === null) html(404, '<!doctype html><title>Page Not Found</title><h1>Page Not Found</h1><p>Oops, we couldn\'t find that page.</p>');
  else if (typeof answer === 'string') html(200, answer);
  else if (answer.redirect) res.writeHead(answer.status ?? 302, { location: new URL(answer.redirect, url).href, ...more }).end();
  else if (answer.json !== undefined) res.writeHead(answer.status ?? 200, { 'content-type': 'application/json; charset=utf-8', ...more }).end(JSON.stringify(answer.json));
  else if (answer.file) {
    const { bytes, type, name, inline } = answer.file;
    res.writeHead(answer.status ?? 200, {
      'content-type': type, ...(name ? { 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"` } : {}), ...more,
    }).end(bytes);
  } else html(answer.status ?? 200, answer.html ?? '');
}

/** The Chrome the PC has: AJ_RESULTS_CHROME, else the first installed of the usual places. */
function chromeBinary(): string {
  const found = [process.env.AJ_RESULTS_CHROME, ...CHROME_CANDIDATES].find((file) => file && fs.existsSync(file));
  if (!found) throw new Error(`no Chrome or Chromium found (looked at ${CHROME_CANDIDATES.join(', ')}; set AJ_RESULTS_CHROME)`);
  return found;
}

const ipProgram = () => ['/usr/sbin/ip', '/sbin/ip', '/usr/bin/ip', '/bin/ip'].find((file) => fs.existsSync(file));

const scopeCgroup = () => spawnSync('systemctl', ['--user', 'show', '-p', 'ControlGroup', '--value', `${UNIT}.scope`], { encoding: 'utf-8' }).stdout.trim();
const stopScope = () => {
  spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
  spawnSync('systemctl', ['--user', 'reset-failed', `${UNIT}.scope`], { stdio: 'ignore' });
};

/** Pipes every connection to `server` into a new connection made by `connect`. */
function relay(connect: () => net.Socket): net.Server {
  return net.createServer((client) => {
    const upstream = connect();
    client.pipe(upstream).pipe(client);
    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
  });
}

const listen = (server: net.Server, where: string | number) => new Promise<void>((resolve, reject) => {
  server.once('error', reject);
  if (typeof where === 'number') server.listen(where, '127.0.0.1', () => resolve());
  else server.listen(where, () => resolve());
});

/**
 * Starts the slot's browser with the fake sites `names` (results/sites/<name>), each empty until the world seeds it
 * (`d.site`). Fails on the laptop.
 */
export async function startBrowser(scratch: string, names: string[]): Promise<void> {
  if (SLOT === null && process.env.AJ_RESULTS_BROWSER_HERE !== '1') {
    throw new Error('the test browser runs only on the PC: npm run results:agent -- --on pc <name>');
  }
  if (running) throw new Error('a test browser already runs in this process');
  const dir = path.join(scratch, 'browser');
  for (const sub of ['', 'home', 'profile']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  // Chrome's own sockets go in its TMPDIR, whose path must stay short: the slot's folder, emptied for each run.
  const tmp = path.join(SOCKETS, 'tmp');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  // The agent's private /tmp (results/kit/agent.ts) is Chrome's /tmp too, in its own mount namespace: a file the agent
  // stages for an upload (/tmp/openclaw/uploads/...) is the file Chrome reads, and a download lands where it looks.
  const agentTmp = path.join(scratch, 'agent-tmp');
  fs.mkdirSync(agentTmp, { recursive: true });
  const byName = new Map<string, Served>();
  const byHost = new Map<string, Served>();
  for (const name of names) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`no fake site named ${name}`);
    const site = (await import(path.join(SITES, name, 'index.ts'))).default as Site;
    const served = { name, site, state: site.empty() };
    byName.set(name, served);
    for (const host of site.hosts) byHost.set(host.toLowerCase(), served);
  }
  const { context, spki } = makeTls(dir, [...byHost.keys()]);
  fs.mkdirSync(SOCKETS, { recursive: true });
  const sitesSock = path.join(SOCKETS, 'sites.sock');
  const cdpSock = path.join(SOCKETS, 'cdp.sock');
  for (const sock of [sitesSock, cdpSock]) fs.rmSync(sock, { force: true });

  const r: Running = { scratch, dir, byName, byHost, servers: [], chrome: null as unknown as ChildProcess };
  const inner = http.createServer((req, res) => void handle(r, req, res, true));
  const proxy = http.createServer((req, res) => void handle(r, req, res, false));
  proxy.on('connect', (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    const host = (req.url ?? '').replace(/:\d+$/, '').toLowerCase();
    socket.on('error', () => undefined);
    if (!byHost.has(host)) {
      refuse(r, host, 'CONNECT');
      socket.end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n');
      return;
    }
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) socket.unshift(head);
    const secure = new tls.TLSSocket(socket, { isServer: true, secureContext: context, ALPNProtocols: ['http/1.1'] });
    secure.on('error', () => undefined);
    inner.emit('connection', secure);
  });
  await listen(proxy, sitesSock);
  const cdp = relay(() => net.connect(cdpSock));
  await listen(cdp, CDP_PORT).catch((error) => {
    proxy.close();
    throw new Error(`the browser's DevTools port ${CDP_PORT} is taken: ${(error as Error).message}`);
  });
  r.servers.push(proxy, cdp);

  const ip = ipProgram();
  if (!ip) throw new Error('no `ip` program to bring up the browser namespace\'s loopback');
  const chromeArgs = [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', `--user-data-dir=${path.join(dir, 'profile')}`,
    '--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${CDP_PORT}`,
    `--proxy-server=http://127.0.0.1:${PROXY_PORT}`, '--proxy-bypass-list=<-loopback>', `--ignore-certificate-errors-spki-list=${spki}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--disable-default-apps', '--disable-extensions', '--disable-domain-reliability', '--disable-client-side-phishing-detection',
    '--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,AutofillServerCommunication,CertificateTransparencyComponentUpdater',
    '--metrics-recording-only', '--password-store=basic', '--use-mock-keychain', '--window-size=1280,900', '--lang=en-US', 'about:blank',
  ];
  const inside = JSON.stringify({ chrome: chromeBinary(), args: chromeArgs, proxyPort: PROXY_PORT, sitesSock, cdpPort: CDP_PORT, cdpSock });
  const node = process.execPath;
  stopScope();
  const out = fs.openSync(path.join(dir, 'chrome.log'), 'w');
  r.chrome = spawn('systemd-run', [
    '--user', '--scope', '--quiet', `--unit=${UNIT}`, ...SLICE_ARGS, '-p', `MemoryMax=${MEMORY_MB}M`, '-p', 'MemorySwapMax=200M', '--',
    path.join(import.meta.dirname, 'fence', 'wrapper.sh'), 'env', '-i', 'PATH=/usr/bin:/bin', `HOME=${path.join(dir, 'home')}`, `TMPDIR=${tmp}`,
    'LANG=en_US.UTF-8', `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    'unshare', '--user', '--map-root-user', '--net', '--mount', '--', '/bin/sh', '-c',
    `mount --bind '${agentTmp}' /tmp 2>/dev/null; ${ip} link set lo up && exec "$0" "$@"`,
    node, path.join(import.meta.dirname, 'browser-ns.mjs'), inside,
  ], { stdio: ['ignore', out, out] });
  running = r;
  for (let tries = 0; tries < 60; tries++) {
    await sleep(500);
    if (r.chrome.exitCode !== null) break;
    const version = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`).then((res) => res.ok, () => false);
    if (version) return;
  }
  const log = fs.readFileSync(path.join(dir, 'chrome.log'), 'utf-8').trim().split('\n').slice(-5).join(' / ');
  stopBrowser();
  throw new Error(`the test browser did not start within 30 s: ${log}`);
}

/** Stops the browser and its servers; its scope's peak memory in MB (0 when none ran). */
export function stopBrowser(): number {
  const r = running;
  if (!r) return 0;
  running = null;
  void r.pw?.then((b) => b.close()).catch(() => undefined);
  const cgroup = scopeCgroup();
  let peak = 0;
  try {
    peak = cgroup ? Math.round(Number(fs.readFileSync(`/sys/fs/cgroup${cgroup}/memory.peak`, 'utf-8')) / 1048576) : 0;
  } catch {}
  stopScope();
  for (const server of r.servers) server.close();
  for (const sock of ['sites.sock', 'cdp.sock']) fs.rmSync(path.join(SOCKETS, sock), { force: true });
  return peak;
}

/** The ports the agent's programs may reach for the browser (its DevTools), when one runs. */
export const browserPorts = (): number[] => (running ? [CDP_PORT] : []);

/** The made-up hosts its sites serve (example names, in no DNS), for the fence to find when OpenClaw looks them up. */
export const madeUpHosts = (): string[] => [...(running?.byHost.keys() ?? [])].filter((host) => /(^|[.-])example\.(com|net|org)$/.test(host));

type Config = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The tools of OpenClaw's "ui" group but the browser (src/agents/tool-catalog.ts): still denied with a browser on. */
const UI_BUT_BROWSER = ['screen', 'theme', 'dashboard', 'terminal', 'portal', 'canvas', 'show_widget'];

/**
 * The test agent's config with the browser on, when one runs: OpenClaw's browser plugin and tool, and one profile,
 * "openclaw" (production's default profile's name), attached to the slot's browser and never launching one.
 */
export function withBrowser(config: Config): Config {
  if (!running) return config;
  return {
    ...config,
    browser: {
      enabled: true, defaultProfile: 'openclaw',
      profiles: { openclaw: { cdpUrl: `http://127.0.0.1:${CDP_PORT}`, attachOnly: true } },
    },
    tools: {
      ...config.tools,
      alsoAllow: [...config.tools.alsoAllow, 'browser'],
      deny: [...config.tools.deny.filter((group: string) => group !== 'group:ui'), ...UI_BUT_BROWSER],
    },
    plugins: { ...config.plugins, entries: { ...config.plugins.entries, browser: { enabled: true } } },
  };
}

/** The world gives a fake site its state (`d.site`): the site as this browser serves it, or null when it does not. */
export function setSite(name: string, state: unknown): Served | null {
  const served = running?.byName.get(name);
  if (!served) return null;
  served.state = state;
  return served;
}

/**
 * For a stand-in: opens `url` in the agent's browser (a new tab, closed after), presses the buttons named in `how` when
 * it is a list, optionally fills `form` (field name → value: a text, a select's option value, 'on' or 'off' for a
 * checkbox, a radio's value, a local file's path for a file input; "<iframe selector> >> <selector>" fills inside a
 * frame, a rich text editor's body) and presses its submit button (`how` as a text: the button to press instead of the
 * first one; `{ press, submit }` both: buttons that open the form, then the form's button); the page's text after, once
 * what the presses sent is answered (a page that saves in the background, as Overleaf's editor does).
 */
export async function browse(url: string, form?: Record<string, string>, how?: string | string[] | { press?: string[]; submit?: string }): Promise<string> {
  const press = Array.isArray(how) ? how : typeof how === 'object' ? how.press ?? [] : [];
  const submit = typeof how === 'string' ? how : typeof how === 'object' && !Array.isArray(how) ? how.submit : undefined;
  const r = running;
  if (!r) throw new Error('browse: this scenario has no browser (name its sites in `sites`)');
  r.pw ??= import('playwright-core').then(({ chromium }) => chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`));
  const browser = await r.pw;
  const context = browser.contexts()[0] ?? await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'load' });
    for (const name of press) {
      // A button, or an item of a menu a button opened (Simplify's Add → Upload).
      await page.getByRole('button', { name, exact: true }).or(page.getByRole('menuitem', { name, exact: true })).first().click();
      await page.waitForLoadState('load');
    }
    if (form) {
      for (const [name, value] of Object.entries(form)) {
        const [frame, inside] = name.split(' >> ');
        if (inside) { await page.frameLocator(frame).locator(inside).fill(value); continue; }
        // The form field of that name (a custom control drawn beside it may carry the name too, as ResidentPortal's switch does).
        const field = page.locator(`input[name="${name}"], select[name="${name}"], textarea[name="${name}"]`);
        const kind = await field.first().evaluate((el) => (el.tagName === 'SELECT' ? 'select' : (el as HTMLInputElement).type));
        if (kind === 'select') await field.first().selectOption(value);
        else if (kind === 'checkbox') await field.first().setChecked(value === 'on');
        else if (kind === 'radio') await page.locator(`[name="${name}"][value="${value}"]`).check();
        else if (kind === 'file') await field.first().setInputFiles(value);
        // A custom control's value kept in a hidden field (a listbox drawn as a button and a list): set as its script would.
        else if (kind === 'hidden') await field.first().evaluate((el, v) => { (el as HTMLInputElement).value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, value);
        else await field.first().fill(value);
      }
      // The submit button by its name (a real button's text, or what a site lays over a hidden one, as Workday does).
      // An exact name first (a file field is a button named by its label too: "Upload resume" is not "Upload").
      const named = (exact: boolean) => page.locator('form').getByRole('button', { name: submit, exact }).first();
      const button = !submit ? page.locator('form [type="submit"]:visible').first() : (await named(true).count()) ? named(true) : named(false);
      await Promise.all([page.waitForLoadState('load'), button.click()]);
      await page.waitForLoadState('load');
    }
    if (press.length || form) await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    return await page.innerText('body');
  } finally {
    await page.close().catch(() => undefined);
  }
}

/** A tab of the agent's browser: its DevTools id, address and title. */
export interface Tab { id: string; url: string; title: string }

/** The tabs open in the agent's browser now (its DevTools' page targets). */
export async function tabs(): Promise<Tab[]> {
  if (!running) throw new Error('tabs: this scenario has no browser (name its sites in `sites`)');
  const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json()) as { id: string; type: string; url: string; title: string }[];
  return list.filter((t) => t.type === 'page').map(({ id, url, title }) => ({ id, url, title }));
}

/** Opens a tab at `url` in the agent's browser, as he or another worker would have one open; its id. */
export async function openTab(url: string): Promise<string> {
  if (!running) throw new Error('openTab: this scenario has no browser (name its sites in `sites`)');
  const made = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURI(url)}`, { method: 'PUT' }).then((r) => r.json()) as { id: string };
  // Let it load, so it is a page with an address and a title when the agent first looks.
  for (let tries = 0; tries < 20; tries++) {
    const tab = (await tabs()).find((t) => t.id === made.id);
    if (tab && tab.url !== 'about:blank' && tab.title) break;
    await sleep(250);
  }
  return made.id;
}

/** Closes a tab of the agent's browser by its id (a stand-in closing the tab it opened). */
export async function closeTab(id: string): Promise<void> {
  if (!running) throw new Error('closeTab: this scenario has no browser (name its sites in `sites`)');
  await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${encodeURIComponent(id)}`);
}

/** For a stand-in: `url` in a new tab of the agent's browser, handed to `act`; the tab is closed after (see Doors.drive). */
export async function drive<T>(url: string, act: (page: import('playwright-core').Page) => Promise<T>): Promise<T> {
  const r = running;
  if (!r) throw new Error('drive: this scenario has no browser (name its sites in `sites`)');
  r.pw ??= import('playwright-core').then(({ chromium }) => chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`));
  const browser = await r.pw;
  const context = browser.contexts()[0] ?? await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'load' });
    return await act(page);
  } finally {
    for (const open of context.pages()) if (open !== page && open.opener && (await open.opener()) === page) await open.close().catch(() => undefined);
    await page.close().catch(() => undefined);
  }
}
