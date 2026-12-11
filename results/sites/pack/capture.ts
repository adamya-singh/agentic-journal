// node --import ./results/kit/register.mjs results/sites/pack/capture.ts <site> [kind...]
//
// Reads the real pages of a site through OpenClaw's Chrome (DevTools on 127.0.0.1:18800), READ-ONLY, for its site pack
// (results/sites/pack): one new tab of its own (never a tab already open), each page opened, read, pictured and left;
// every request the page makes that is not a read (GET/HEAD/OPTIONS, or a GraphQL query) is aborted, so nothing is
// submitted, saved, posted or marked. It signs nothing in or out: a page listed `signedOut` is read in a fresh,
// cookie-less browser context (closed after). It runs under the shared lock other readers of that browser take
// (flock ~/aj-results-runs/real-browser.lock), one page at a time, and only with 1500 MB of memory available.
//
// What to read is private (his course ids are in the addresses), so the list lives outside the repository:
// ~/aj-results-captures/<site>/pages.json, [{ "kind": "...", "url": "...", "signedOut"?: true, "open"?: ["<selector>"],
// "wait"?: "<selector of what shows once the page has filled itself in>" }]
// ("open": controls pressed after reading, each read again: a navigation tray; "a => b" presses b in what a opened.
// Never a control that submits.)
// Everything read lands there too, never in the repository: per kind content.html (the rendered DOM), cssom.css (the
// rules scripts inserted into empty <style> tags, which the DOM alone loses), aria.txt, shot-<w>.png and
// styles-<w>.json at 1280×900 and 1440×900 (the probes of results/sites/<site>/probes.ts), meta.json; and the files the
// pages loaded (stylesheets, fonts, images) in assets/<host>/<path> with assets.json.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { BrowserContext, Page, Response } from 'playwright-core';
import { CAPTURES } from './index';
import { readProbes, readCssom, type Probe } from './probes';

const LOCK = path.join(os.userInfo().homedir, 'aj-results-runs', 'real-browser.lock');
const CDP = 'http://127.0.0.1:18800';
const SIZES = [[1280, 900], [1440, 900]] as const;
const MIN_FREE_MB = 1500;

interface Wanted { kind: string; url: string; signedOut?: boolean; open?: string[]; wait?: string }

/**
 * A tab of ours that someone else started to drive (OpenClaw's own browser tool can pick up the newest tab: on Dec 10
 * 2026 its job worker navigated a capture tab to an application form). Once seen, the capture stops on the spot: no
 * more reads, clicks or writes there, its requests are no longer held back, and the tab is left open to its new user.
 */
class Taken extends Error {}
const taken = new WeakSet<Page>();
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};
function mine(page: Page): void {
  if (taken.has(page)) throw new Taken(`another user of the browser took the capture tab (now at ${hostOf(page.url())}); stopped there, tab left open`);
}
/** Watches the tab: a page of another host appearing in it after ours had settled, not through one of our clicks, is someone else's. */
function watch(page: Page, state: { host: string; clicking: boolean }): void {
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame() || !state.host || state.clicking) return;
    const host = hostOf(frame.url());
    if (host && host !== state.host && !taken.has(page)) {
      taken.add(page);
      void page.unroute('**/*').catch(() => undefined);
    }
  });
}

const freeMb = () => Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf-8'))![1]) / 1024;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Aborts every request but a read. */
async function readOnly(page: Page, blocked: string[], signedOut: boolean): Promise<void> {
  await page.route('**/*', async (route) => {
    const req = route.request();
    const method = req.method();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return route.continue();
    const body = req.postData() ?? '';
    if (/\/api\/graphql/.test(req.url()) && !/mutation/i.test(body)) return route.continue();
    // Signed out, the sign-in's SAML hop posts the IdP's local-storage probe (no NetID or password) before CAS shows.
    if (signedOut && /^https:\/\/idps\.rutgers\.edu\//.test(req.url()) && /shib_idp_ls_/.test(body) && !/password|username/i.test(body)) return route.continue();
    // Overleaf compiles a project when it opens (its PDF preview): a compile of the source as it is, nothing typed. The
    // body names the root file and options only, never text.
    if (/^https:\/\/www\.overleaf\.com\/project\/[0-9a-f]{24}\/compile(\?|$)/.test(req.url()) && !/"(text|content|docLines|lines)"/.test(body)) return route.continue();
    // Searches that only read: Algolia's query endpoint (Work at a Startup's list) and Work at a Startup's company
    // details for the ids the search found.
    if (/^https:\/\/[\w-]+\.algolia(net)?\.(com|net)\/1\/indexes\/[^/]+\/queries(\?|$)/.test(req.url())) return route.continue();
    // A Workday careers site's job search (its list of postings): the filters, a page size and an offset, nothing else.
    if (/^https:\/\/[\w-]+\.wd\d+\.myworkdayjobs\.com\/wday\/cxs\/[\w-]+\/[\w-]+\/jobs$/.test(req.url()) && /"limit"/.test(body) && !/password|email/i.test(body)) return route.continue();
    // ResidentPortal's signed-in pages read through POSTs named get... (the lease's details), and its Cloudflare check
    // posts a token; neither changes anything.
    if (/^https:\/\/[a-z0-9-]+\.residentportal\.com\/api\/\?controller=\w+&action=get\w*$/.test(req.url())) return route.continue();
    if (/^https:\/\/[a-z0-9.-]*residentportal\.com\/cdn-cgi\/challenge-platform\//.test(req.url())) return route.continue();
    // Simplify checks the session (without it every page goes to the sign-in) and reads the tracker's columns through
    // POSTs that only read.
    if (/^https:\/\/api\.simplify\.jobs\/(v2\/auth\/validate|v3\/trackers\/query)$/.test(req.url()) && !/password|email/i.test(body)) return route.continue();
    if (/^https:\/\/www\.workatastartup\.com\/companies\/fetch(\?|$)/.test(req.url()) && /^\{"ids":\[[\d,]*\]\}$/.test(body.replace(/\s/g, ''))) return route.continue();
    // A bot check that stands before the page (AWS WAF's challenge on IMDb): its token request carries the browser's
    // proof of work, nothing of the account; without it the page never shows.
    if (/^https:\/\/[\w.-]+\.token\.awswaf\.com\//.test(req.url()) && !/password|email/i.test(body)) return route.continue();
    // IMDb's pages ask its GraphQL API for their signed-in parts (your rating, watched, Watchlist) with POSTed queries;
    // a mutation (a rating, a watched mark, a list change) is held back like any other write.
    if (/^https:\/\/api\.graphql\.imdb\.com\/?(\?|$)/.test(req.url()) && !/mutation|\bupdate|\badd|\bremove|\bdelete|\brate\b|\bset[A-Z]/i.test(body)) return route.continue();
    blocked.push(`${method} ${req.url().slice(0, 160)}${/workatastartup\.com\/companies\/fetch/.test(req.url()) ? ` body ${body.slice(0, 80)}` : ''}`);
    return route.abort();
  });
}

/** Keeps the stylesheets, fonts and images a page loaded (assets/<host>/<path>). */
function keepAssets(dir: string, index: Record<string, { file: string; type: string }>) {
  return async (resp: Response) => {
    const type = resp.request().resourceType();
    if (!['stylesheet', 'font', 'image'].includes(type) || resp.status() !== 200) return;
    const url = new URL(resp.url());
    if (url.protocol !== 'https:') return;
    const rel = path.join(url.hostname, decodeURIComponent(url.pathname).replace(/\/$/, '/index').replace(/^\/+/, ''));
    const file = path.join(dir, 'assets', rel);
    if (!file.startsWith(path.join(dir, 'assets') + path.sep)) return;
    try {
      const bytes = await resp.body();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
      index[url.href] = { file: rel, type: resp.headers()['content-type'] ?? '' };
    } catch {}
  };
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await sleep(1500);
}

async function readPage(page: Page, want: Wanted, out: string, probes: Probe[], seen: { host: string; clicking: boolean }): Promise<void> {
  fs.mkdirSync(out, { recursive: true });
  mine(page);
  seen.host = '';
  await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
  let status: number | null = null;
  let error: string | null = null;
  const chain: string[] = [];
  try {
    const resp = await page.goto(want.url, { waitUntil: 'load', timeout: 45_000 });
    status = resp?.status() ?? null;
    for (let r = resp?.request(); r; r = r.redirectedFrom() ?? undefined) chain.unshift(r.url());
    // Where our own navigation ended: a page of another host now is someone else's.
    const landed = hostOf(resp?.url() ?? want.url);
    if (hostOf(page.url()) !== landed) {
      taken.add(page);
      await page.unroute('**/*').catch(() => undefined);
    }
    seen.host = landed;
    await settle(page);
    // A page that fills itself in after load: what shows once it has.
    if (want.wait) {
      await page.locator(want.wait).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
      await settle(page);
    }
  } catch (e) {
    error = String(e).split('\n')[0];
  }
  mine(page);
  // A page that did not load keeps the capture it had (a timeout on a slow day is no reason to lose a good one).
  if (error && fs.existsSync(path.join(out, 'meta.json')) && !JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf-8')).error) {
    console.error(`${want.kind}: ${error}; the earlier capture is kept`);
    return;
  }
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ kind: want.kind, url: want.url, final: page.url(), title: await page.title().catch(() => ''), status, error, chain, at: new Date().toISOString() }, null, 1));
  fs.writeFileSync(path.join(out, 'content.html'), await page.content().catch(() => ''));
  fs.writeFileSync(path.join(out, 'cssom.css'), await page.evaluate(readCssom).catch(() => ''));
  fs.writeFileSync(path.join(out, 'aria.txt'), await page.locator('body').ariaSnapshot({ timeout: 10_000 }).catch((e) => `error: ${e}`));
  for (const [w, h] of SIZES) {
    mine(page);
    await page.setViewportSize({ width: w, height: h });
    await sleep(800);
    await page.screenshot({ path: path.join(out, `shot-${w}.png`) }).catch(() => undefined);
    fs.writeFileSync(path.join(out, `styles-${w}.json`), JSON.stringify(await page.evaluate(readProbes, probes).catch(() => []), null, 1));
  }
  await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
  for (const [i, chain] of (want.open ?? []).entries()) {
    // "a => b": press a, then b inside what a opened (a submenu).
    let found = true;
    for (const selector of chain.split(' => ')) {
      mine(page);
      const control = page.locator(selector).first();
      if (!(await control.count())) {
        found = false;
        break;
      }
      seen.clicking = true;
      await control.click({ timeout: 5000 }).catch(() => undefined);
      await sleep(1200);
      seen.clicking = false;
      // A click of ours that led to another host: no more presses on this page.
      if (hostOf(page.url()) !== seen.host) {
        found = false;
        break;
      }
    }
    if (!found) continue;
    await sleep(800);
    mine(page);
    fs.writeFileSync(path.join(out, `open-${i}.html`), await page.content().catch(() => ''));
    fs.writeFileSync(path.join(out, `open-${i}.css`), await page.evaluate(readCssom).catch(() => ''));
    fs.writeFileSync(path.join(out, `open-${i}.aria.txt`), await page.locator('body').ariaSnapshot({ timeout: 10_000 }).catch(() => ''));
    await page.screenshot({ path: path.join(out, `open-${i}-1280.png`) }).catch(() => undefined);
    mine(page);
    await page.keyboard.press('Escape').catch(() => undefined);
    await sleep(500);
  }
  console.log(`${want.kind}: ${status ?? error} ${page.url().replace(/\?.*/, '').slice(0, 100)}`);
}

async function main(): Promise<void> {
  const [site, ...kinds] = process.argv.slice(2);
  if (!site || !/^[a-z0-9-]+$/.test(site)) throw new Error('usage: capture.ts <site> [kind...]');
  if (process.env.AJ_REAL_BROWSER_LOCKED !== '1') {
    // Take the shared lock and run again inside it.
    const run = spawnSync('flock', [LOCK, process.execPath, ...process.execArgv, ...process.argv.slice(1)], {
      stdio: 'inherit', env: { ...process.env, AJ_REAL_BROWSER_LOCKED: '1' },
    });
    process.exit(run.status ?? 1);
  }
  const dir = path.join(CAPTURES, site);
  const wanted = (JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf-8')) as Wanted[]).filter((w) => !kinds.length || kinds.includes(w.kind));
  const probes = (await import(`../${site}/probes.ts`)).PROBES as Probe[];
  const index: Record<string, { file: string; type: string }> = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, 'assets.json'), 'utf-8'));
    } catch {
      return {};
    }
  })();
  const { chromium } = await import('playwright-core');
  const browser = await chromium.connectOverCDP(CDP);
  const blocked: string[] = [];
  const opened: Array<{ context: BrowserContext; page: Page; own: boolean }> = [];
  const seen = { host: '', clicking: false };
  const tabFor = async (signedOut: boolean) => {
    const found = opened.find((o) => o.own === signedOut);
    if (found) return found.page;
    const context = signedOut ? await browser.newContext() : browser.contexts()[0];
    const page = await context.newPage();
    await readOnly(page, blocked, signedOut);
    watch(page, seen);
    page.on('response', keepAssets(dir, index));
    opened.push({ context, page, own: signedOut });
    return page;
  };
  try {
    for (const want of wanted) {
      for (let waited = 0; freeMb() < MIN_FREE_MB; waited++) {
        if (waited > 40) throw new Error(`memory stayed under ${MIN_FREE_MB} MB available`);
        await sleep(15_000);
      }
      // One tab at a time: the other one (signed in / signed out) closes first.
      for (const o of opened.filter((x) => x.own !== !!want.signedOut)) {
        await o.page.close().catch(() => undefined);
        if (o.own) await o.context.close().catch(() => undefined);
        opened.splice(opened.indexOf(o), 1);
      }
      await readPage(await tabFor(!!want.signedOut), want, path.join(dir, want.kind), probes, seen);
      await sleep(4000);
    }
  } finally {
    for (const o of opened) {
      // A tab someone else took is theirs now: left open.
      if (taken.has(o.page)) continue;
      await o.page.close().catch(() => undefined);
      if (o.own) await o.context.close().catch(() => undefined);
    }
    fs.writeFileSync(path.join(dir, 'assets.json'), JSON.stringify(index, null, 1));
    if (blocked.length) fs.appendFileSync(path.join(dir, 'blocked.txt'), `${blocked.join('\n')}\n`);
    // Never browser.close(): over CDP that could end OpenClaw's browser. The process exits, which only disconnects.
  }
}

main().then(() => process.exit(0), (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
