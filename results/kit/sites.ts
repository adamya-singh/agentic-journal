// The fake sites (results/sites) as the test Journal itself reaches them. The agent's browser reaches them through
// results/kit/browser.ts; the Journal's own requests to a site's real host (its server's fetch of X's API, a YouTube
// page, a catalog) and those of the Journal's CLIs are answered here too, in the runner's process, from the same state:
// the test Journal's server forwards each to this process over a unix socket (results/kit/server.ts), and the CLIs
// through the server (results/kit/fence/site-fetch.mjs). Every request is recorded in sent.jsonl as the Journal's
// (via 'site', kind 'open' for a read, 'submit' for anything else, with its `form` and the `status` it was answered).
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import type { Site, SiteAnswer } from '../sites/site';
import { clockOffset } from './launcher';
import { LOCK, SLOT } from './place';

export interface Served { name: string; site: Site; state: unknown }

const SITES = path.resolve(import.meta.dirname, '../sites');
/** Where the test Journal's server reaches this process for the sites (short: a unix socket path is 107 bytes at most). */
export const JOURNAL_SITES_SOCK = path.join(path.dirname(LOCK), `journal-sites${SLOT ?? ''}.sock`);

/** A site's module, loaded once per process. */
export async function loadSite(name: string): Promise<Site> {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`no fake site named ${name}`);
  return (await import(path.join(SITES, name, 'index.ts'))).default as Site;
}

/** A request body's fields: a form (urlencoded or multipart; a file reads "(file <name>)") or a JSON object's top level. */
export async function fieldsOf(body: Buffer, type: string): Promise<Record<string, string>> {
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

/** Writes a site's answer to `res` (a page's HTML, JSON, a file, a redirect, or the 404 page). Its status. */
export function writeAnswer(res: http.ServerResponse, url: URL, answer: SiteAnswer): number {
  const more = typeof answer === 'object' && answer?.headers ? answer.headers : {};
  const html = (code: number, text: string) => res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', ...more }).end(text);
  if (answer === null) {
    html(404, '<!doctype html><title>Page Not Found</title><h1>Page Not Found</h1><p>Oops, we couldn\'t find that page.</p>');
    return 404;
  }
  if (typeof answer === 'string') {
    html(200, answer);
    return 200;
  }
  const status = answer.status ?? (answer.redirect ? 302 : 200);
  if (answer.redirect) res.writeHead(status, { location: new URL(answer.redirect, url).href, ...more }).end();
  else if (answer.json !== undefined) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...more }).end(JSON.stringify(answer.json));
  else if (answer.file) {
    const { bytes, type, name, inline } = answer.file;
    res.writeHead(status, { 'content-type': type, ...(name ? { 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"` } : {}), ...more }).end(bytes);
  } else html(status, answer.html ?? '');
  return status;
}

interface JournalSites { scratch: string; byName: Map<string, Served>; byHost: Map<string, Served>; server?: http.Server }
let current: JournalSites | null = null;

/** A new test Journal: no site answers it until its world seeds one (`d.site`). */
export function resetJournalSites(scratch: string): void {
  if (current) current.server?.close();
  current = { scratch, byName: new Map(), byHost: new Map() };
}

/** The hosts the test Journal's requests are answered for. */
export const journalSiteHosts = (): string[] => [...(current?.byHost.keys() ?? [])];

async function handle(j: JournalSites, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks);
  const url = new URL(String(req.headers['x-results-url'] ?? ''));
  const served = j.byHost.get(url.hostname.toLowerCase());
  const method = (req.method ?? 'GET').toUpperCase();
  const type = String(req.headers['content-type'] ?? '');
  const form = method === 'GET' || method === 'HEAD' ? {} : await fieldsOf(raw, type);
  let answer: SiteAnswer = null;
  if (served) {
    try {
      answer = await served.site.answer({
        method, url, host: url.hostname, path: url.pathname, query: url.searchParams, form, files: {}, headers: req.headers,
        now: new Date(Date.now() + clockOffset()),
      }, served.state);
    } catch (error) {
      fs.appendFileSync(path.join(j.scratch, 'site-errors.log'), `${method} ${url.href}: ${error instanceof Error ? error.stack : String(error)}\n`);
      answer = { status: 500, html: '<!doctype html><title>Error</title><h1>Something went wrong</h1>' };
    }
  }
  const status = writeAnswer(res, url, answer);
  const read = method === 'GET' || method === 'HEAD';
  fs.appendFileSync(path.join(j.scratch, 'sent.jsonl'), `${JSON.stringify({
    by: req.headers['x-results-by'] === 'agent' ? 'agent' : 'journal', via: 'site', kind: read ? 'open' : 'submit', args: [url.href, method], ...(read ? {} : { form }), status,
  })}\n`);
}

/**
 * The world seeds site `name` with `state` for the Journal's own requests; `browser`: the same site as the agent's
 * browser serves it, whose state is then shared. Starts this process's end of the socket on first use.
 */
export async function setJournalSite(name: string, state: unknown, browser?: Served | null): Promise<void> {
  const j = current;
  if (!j) throw new Error(`site ${name}: no test Journal runs`);
  const served = browser ?? j.byName.get(name) ?? { name, site: await loadSite(name), state };
  served.state = state;
  j.byName.set(name, served);
  for (const host of served.site.hosts) j.byHost.set(host.toLowerCase(), served);
  if (!j.server) {
    fs.rmSync(JOURNAL_SITES_SOCK, { force: true });
    const server = http.createServer((req, res) => void handle(j, req, res).catch(() => res.writeHead(500).end()));
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(JOURNAL_SITES_SOCK, () => resolve());
    });
    server.unref();
    j.server = server;
  }
}
