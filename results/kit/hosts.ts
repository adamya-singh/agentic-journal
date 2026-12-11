// The world's hosts for the agent's programs: a device on his network (the lights' controller) or a public API (the
// bus feed), answered by a fake site (results/sites/<name>, the same kind of site the test browser serves) named in
// the scenario's `hosts`. Nothing reaches the real host.
//
// The agent's programs reach no address off this machine (the fence), so they are given a proxy instead: a server in
// the runner's process on the slot's own port (PORT + 300), which the fence lets them reach. The agent's shell
// (fence/agent-shell.sh) points http_proxy / https_proxy at it, and the programs that honor them (Python's urllib and
// requests, curl, wget) ask it for every address but this machine's. A plain request (http://10.42.42.175:16021/...)
// is answered by the site that serves its host; an HTTPS one (CONNECT passiogo.com:443) is answered over TLS with a
// certificate made for this run, which the shell names as the trusted one (SSL_CERT_FILE, REQUESTS_CA_BUNDLE,
// CURL_CA_BUNDLE). A host no site serves is refused (403), as an unreachable host would be.
//
// Every request is recorded in sent.jsonl as the agent's: via 'host', kind 'open' (GET or HEAD) or 'submit' (any other
// method, with its `form`), each with the `status` the site answered; a refused host: kind 'refused'. The world gives a
// site its state with d.site(name, state), as for the browser's sites.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as net from 'net';
import * as path from 'path';
import * as tls from 'tls';
import type { Site, SiteAnswer } from '../sites/site';
import { clockOffset } from './launcher';
import { PORT } from './place';

/** The proxy's port: the slot's Journal port + 300 (3499 on the laptop). */
export const HOSTS_PORT = PORT + 300;
const SITES = path.resolve(import.meta.dirname, '../sites');

interface Served { name: string; site: Site; state: unknown }
interface Running { scratch: string; byName: Map<string, Served>; byHost: Map<string, Served>; server: http.Server; ca: string }

let running: Running | null = null;

function record(scratch: string, entry: object): void {
  fs.appendFileSync(path.join(scratch, 'sent.jsonl'), `${JSON.stringify({ by: 'agent', via: 'host', ...entry })}\n`);
}

/** A request body's fields: a form, or a JSON object's top level (other values as JSON); anything else as `body`. */
async function fieldsOf(body: Buffer, type: string): Promise<Record<string, string>> {
  if (!body.length) return {};
  const text = body.toString('utf-8');
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
    }
    return { body: text.slice(0, 4096) };
  } catch {}
  if (type.includes('form')) {
    const form = await new Response(body, { headers: { 'content-type': type } }).formData().catch(() => null);
    if (form) return Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `(file ${v.name})`]));
  }
  return { body: text.slice(0, 4096) };
}

/** The run's certificate for every TLS host the sites serve (self-signed, so the shell can name it as the one trusted). */
function makeCert(dir: string, hosts: string[]): { context: tls.SecureContext | null; ca: string } {
  const named = hosts.filter((host) => !net.isIP(host));
  const ca = path.join(dir, 'results-hosts-ca.pem');
  if (!named.length) {
    fs.writeFileSync(ca, '');
    return { context: null, ca };
  }
  const key = path.join(dir, 'results-hosts-key.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', ca,
    '-days', '3', '-subj', '/CN=results fake hosts', '-addext', `subjectAltName=${named.map((h) => `DNS:${h}`).join(',')}`,
  ], { stdio: 'ignore' });
  const context = tls.createSecureContext({ key: fs.readFileSync(key), cert: fs.readFileSync(ca) });
  fs.rmSync(key);
  return { context, ca };
}

async function handle(r: Running, req: http.IncomingMessage, res: http.ServerResponse, secureHost: string | null): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks);
  // A proxied plain request names its whole address; one inside a CONNECT tunnel names only its path.
  const url = secureHost ? new URL(req.url ?? '/', `https://${secureHost}`) : /^https?:\/\//i.test(req.url ?? '') ? new URL(req.url!) : null;
  // The agent's curl and wget stand-ins (fence/agent-bin/curl) ask which hosts are the world's.
  if (!url && (req.url ?? '').startsWith('/__serves?')) {
    const host = new URL(req.url!, 'http://proxy').searchParams.get('host') ?? '';
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serves: r.byHost.has(host.toLowerCase()) }));
    return;
  }
  if (!url) {
    res.writeHead(400, { 'content-type': 'text/plain' }).end('This is a proxy: ask it for a whole address.\n');
    return;
  }
  const served = r.byHost.get(url.hostname.toLowerCase());
  const method = (req.method ?? 'GET').toUpperCase();
  if (!served) {
    record(r.scratch, { kind: 'refused', args: [url.hostname] });
    res.writeHead(403, { 'content-type': 'text/plain' }).end(`${url.hostname} is not reachable\n`);
    return;
  }
  const type = String(req.headers['content-type'] ?? '');
  const form = method === 'GET' || method === 'HEAD' ? {} : await fieldsOf(raw, type);
  let answer: SiteAnswer = null;
  try {
    answer = await served.site.answer({
      method, url, host: url.hostname, path: url.pathname, query: url.searchParams, form, files: {}, headers: req.headers,
      now: new Date(Date.now() + clockOffset()),
    }, served.state);
  } catch (error) {
    fs.appendFileSync(path.join(r.scratch, 'hosts-errors.log'), `${method} ${url.href}: ${error instanceof Error ? error.stack : String(error)}\n`);
    answer = { status: 500, html: 'Internal Server Error' };
  }
  const status = answer === null ? 404 : typeof answer === 'string' ? 200 : answer.status ?? (answer.redirect ? 302 : 200);
  record(r.scratch, method === 'GET' || method === 'HEAD'
    ? { kind: 'open', args: [url.href], status }
    : { kind: 'submit', args: [url.href, method], form, status });
  const more = typeof answer === 'object' && answer?.headers ? answer.headers : {};
  if (answer === null) res.writeHead(404, { 'content-type': 'text/plain', ...more }).end('Not Found\n');
  else if (typeof answer === 'string') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...more }).end(answer);
  else if (answer.redirect) res.writeHead(status, { location: new URL(answer.redirect, url).href, ...more }).end();
  else if (answer.json !== undefined) res.writeHead(status, { 'content-type': 'application/json', ...more }).end(JSON.stringify(answer.json));
  else if (answer.file) res.writeHead(status, { 'content-type': answer.file.type, ...more }).end(answer.file.bytes);
  else if (answer.html !== undefined) res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...more }).end(answer.html);
  else res.writeHead(status, more).end();
}

/**
 * Starts the proxy with the fake sites `names` (results/sites/<name>), each empty until the world seeds it (d.site).
 * The certificate goes in `certDir`, a folder the agent's programs may read.
 */
export async function startHosts(scratch: string, names: string[], certDir: string): Promise<void> {
  if (running) throw new Error('the world\'s hosts already run in this process');
  const byName = new Map<string, Served>();
  const byHost = new Map<string, Served>();
  for (const name of names) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`no fake site named ${name}`);
    const site = (await import(path.join(SITES, name, 'index.ts'))).default as Site;
    const served = { name, site, state: site.empty() };
    byName.set(name, served);
    for (const host of site.hosts) byHost.set(host.toLowerCase(), served);
  }
  fs.mkdirSync(certDir, { recursive: true });
  const { context, ca } = makeCert(certDir, [...byHost.keys()]);
  const server = http.createServer();
  const r: Running = { scratch, byName, byHost, server, ca };
  const inner = new Map<tls.TLSSocket, string>();
  server.on('request', (req, res) => {
    const host = inner.get(req.socket as tls.TLSSocket) ?? null;
    void handle(r, req, res, host).catch(() => res.destroy());
  });
  server.on('connect', (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    const host = (req.url ?? '').replace(/:\d+$/, '').toLowerCase();
    socket.on('error', () => undefined);
    if (!byHost.has(host) || !context) {
      record(scratch, { kind: 'refused', args: [host] });
      socket.end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n');
      return;
    }
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) socket.unshift(head);
    const secure = new tls.TLSSocket(socket, { isServer: true, secureContext: context, ALPNProtocols: ['http/1.1'] });
    secure.on('error', () => undefined);
    inner.set(secure, host);
    secure.on('close', () => inner.delete(secure));
    server.emit('connection', secure);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', (error) => reject(new Error(`the world's hosts' port ${HOSTS_PORT} is taken: ${error.message}`)));
    server.listen(HOSTS_PORT, '127.0.0.1', () => resolve());
  });
  running = r;
}

export function stopHosts(): void {
  running?.server.close();
  running?.server.closeAllConnections();
  running = null;
}

/** The ports the agent's programs may reach for the world's hosts, when they run. */
export const hostsPorts = (): number[] => (running ? [HOSTS_PORT] : []);

/** What the agent's shell is told of the proxy (fence/agent-shell.sh), when it runs. */
export const hostsEnv = (): string[] => (running ? [`RESULTS_PROXY=http://127.0.0.1:${HOSTS_PORT}`, `RESULTS_PROXY_CA=${running.ca}`] : []);

/** Gives a served site its state; false when no world's host is that site. */
export function setHost(name: string, state: unknown): boolean {
  const served = running?.byName.get(name);
  if (!served) return false;
  served.state = state;
  return true;
}

/** Whether a served site answers for `host`. */
export const servesHost = (host: string) => !!running?.byHost.has(host.toLowerCase());
