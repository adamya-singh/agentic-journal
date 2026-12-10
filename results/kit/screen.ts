// The screen door: a page of the test Journal as he sees it. The page is the real one (src/app/<path>/page.tsx inside
// the real root layout), bundled with esbuild and drawn by a headless Chrome at desktop or phone size, in the light or
// dark theme; it talks to the test Journal's API as it talks to production's. Nothing runs Next: the test Journal
// serves only the API, and the few Next modules a page imports in the browser (link, navigation, dynamic, fonts) are
// stand-ins in results/kit/screen-parts/.
//
// The door costs nothing until a check opens a page: then the page is bundled (once: bundles are kept in
// /home/openclaw/aj-results-runs/screen-cache, rebuilt only when a file they were built from changed) and the one
// browser starts, in its own memory-capped scope. `closeScreen()` closes it after every way.
//
// Fences: the browser reaches only the test Journal (127.0.0.1:3199); every other address, production's port 3000
// and OpenClaw's browser on 18800 included, is refused before it leaves, and fonts are local stand-ins. A logo or
// image the page asks the Journal for is the Journal's business (see the world's web in results/kit/server.ts).
import { execFileSync, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';
import * as zlib from 'zlib';
import type { Browser, BrowserContext, Page, Route } from 'playwright-core';
import { SetupFailed } from './checks';
import { JOURNAL_URL, NODE_MODULES, RUNS } from './launcher';

const CHECKOUT = path.resolve(import.meta.dirname, '../..');
const STANDS = path.join(import.meta.dirname, 'screen-parts');
// One cache per checkout: a page built from one worktree's code must never be served to another's check.
const CACHE = path.join(RUNS, 'screen-cache', createHash('sha1').update(CHECKOUT).digest('hex').slice(0, 10));
const UNIT = 'aj-results-screen';
// The browser starts only with this much memory available (MemAvailable; it waits up to a minute for it, else the
// way is not checked), so a check never pushes the machine, and the OpenClaw gateway on it, into the kernel's OOM
// killer. Its scope (screen-parts/chrome.sh) is capped at 900 MB with no swap: short of memory, the browser dies.
const MIN_FREE_MB = 2500;

export type Size = 'desktop' | 'phone';
export type Theme = 'light' | 'dark';

export interface ScreenOptions {
  /** desktop: a 1440 × 900 window. phone: an iPhone 15 (393 × 659, touch), as Chrome emulates one. Default desktop. */
  size?: Size;
  /** The theme his system asks for; the Journal follows it. Default light. */
  theme?: Theme;
}

/** An element on the screen: where it is (CSS pixels, from the page's top left), and what it says. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its visible text, or its label (aria-label, title, alt) when it has none; at most 80 characters. */
  text: string;
}

/** Text he may not be able to read: its words, its colour on its background, and their contrast ratio. */
export interface Faint {
  text: string;
  color: string;
  background: string;
  ratio: number;
  /** Where it is: its nearest ids and classes. */
  where: string;
}

export interface Screen {
  /** The page as Playwright drives it, for a press, a drag or a read the helpers do not have. */
  readonly page: Page;
  /** Errors the page threw (uncaught, or logged as console errors), in order. */
  readonly errors: string[];
  /** What he reads: the visible text of the page, or of the first element matching `selector`. */
  text(selector?: string): Promise<string>;
  /** Waits up to `ms` (default 10 s) until `what` (text, or a CSS selector starting with css=) is visible; throws when not. */
  see(what: string | RegExp, ms?: number): Promise<void>;
  /** The visible elements matching a CSS selector, with their boxes. */
  boxes(selector: string): Promise<Box[]>;
  /**
   * Every pair of visible elements matching `selector` that cover each other by more than `slack` px each way (one
   * inside the other is not a pair).
   */
  overlaps(selector: string, slack?: number): Promise<[Box, Box][]>;
  /**
   * Pieces of text drawn over other text: each pair of visible words from different elements whose boxes cover each
   * other by more than `slack` px each way (an element inside the other is not counted), within `selector`.
   */
  textOverlaps(selector?: string, slack?: number): Promise<[Box, Box][]>;
  /**
   * Why he cannot press the first visible element matching `selector` where it is: it is not there, it is (partly)
   * off the screen, or something else covers its middle. null when he can.
   */
  unpressable(selector: string): Promise<string | null>;
  /** How many px the page is wider than the screen (0: it fits), and the elements that reach past its right edge. */
  sideways(): Promise<{ by: number; past: Box[] }>;
  /**
   * Visible text under the contrast `floor` (WCAG ratio, e.g. 3), within `selector` (default the whole page). The
   * colours of the page's styles find the candidates; the pixels drawn on the screen decide: text whose drawn pixels
   * stand out from what is drawn around them by `floor` or more (a background a layer beside it paints) is not faint.
   */
  faint(floor: number, selector?: string): Promise<Faint[]>;
  /** Presses what he sees: a button, link or element by its text (exact first, then partial), or css=<selector>. */
  press(what: string | RegExp): Promise<void>;
  /** Turns the mouse wheel (or a trackpad) by `dy` over `at` (a CSS selector; default the middle of the screen). */
  wheel(dy: number, options?: { shift?: boolean; ctrl?: boolean; at?: string }): Promise<void>;
  /** Presses keys, as Playwright names them: 'Escape', 'Control+=', 'Shift+ArrowUp'. */
  key(keys: string): Promise<void>;
  /** Opens another page of the Journal in the same window. */
  open(path: string): Promise<void>;
  /**
   * Waits until the page's requests to the Journal have been quiet for half a second (at most 15 s). A request still
   * open after 5 s (one the test world has no answer for) is named on stderr and not waited for.
   */
  settle(): Promise<void>;
  /** Saves a picture of the screen in the way's scratch folder; its path. */
  shot(name: string): Promise<string>;
}

// ───────────── bundling ─────────────

/** The part of esbuild's API the door uses (its types are not installed where tsc looks). */
type EsbuildPlugin = { name: string; setup(build: EsbuildHooks): void };
type EsbuildHooks = {
  onResolve(options: { filter: RegExp }, resolve: (args: { path: string }) => { path: string; namespace?: string }): void;
  onLoad(options: { filter: RegExp; namespace?: string }, load: () => { contents: string; loader: string }): void;
};
type Esbuild = { build(options: Record<string, unknown> & { plugins: EsbuildPlugin[] }): Promise<{ metafile?: { inputs: Record<string, unknown> } }> };

/**
 * esbuild: the root node_modules' copy when there is one, else the one the Mastra backend's install already has
 * (src/backend/node_modules/.pnpm/esbuild@<version>, in the main checkout). Nothing is installed for the door.
 */
function esbuild(): Esbuild {
  const root = path.join(NODE_MODULES, 'esbuild', 'package.json');
  const store = path.join(path.dirname(NODE_MODULES), 'src', 'backend', 'node_modules', '.pnpm');
  const pnpm = fs.existsSync(store) ? fs.readdirSync(store).filter((name) => /^esbuild@[\d.]+$/.test(name)).sort().reverse() : [];
  const found = [root, ...pnpm.map((name) => path.join(store, name, 'node_modules', 'esbuild', 'package.json'))].find((file) => fs.existsSync(file));
  if (!found) throw new SetupFailed('setup failed at the screen: no esbuild in node_modules or in src/backend/node_modules/.pnpm');
  return createRequire(found)('esbuild') as Esbuild;
}

const sha1 = (data: string | Buffer) => createHash('sha1').update(data).digest('hex');

/** The page file for a path of the Journal ('/jobs/interviews' → src/app/jobs/interviews/page.tsx). */
function pageFile(pathname: string): string {
  const file = path.join(CHECKOUT, 'src', 'app', ...pathname.split('/').filter(Boolean), 'page.tsx');
  if (!fs.existsSync(file)) throw new Error(`the screen has no page at ${pathname} (no ${path.relative(CHECKOUT, file)})`);
  return file;
}

/** Fingerprints of the files a cached build was made from; the build is fresh while each still matches. */
type Made = { inputs: Record<string, string> };

function fresh(dir: string): boolean {
  try {
    const made = JSON.parse(fs.readFileSync(path.join(dir, 'made.json'), 'utf-8')) as Made;
    return Object.entries(made.inputs).every(([file, print]) => fs.existsSync(file) && sha1(fs.readFileSync(file)) === print);
  } catch {
    return false;
  }
}

function remember(dir: string, files: string[]): void {
  const inputs = Object.fromEntries(files.map((file) => [file, sha1(fs.readFileSync(file))]));
  fs.writeFileSync(path.join(dir, 'made.json'), JSON.stringify({ inputs } satisfies Made));
}

/** Every file Tailwind scans for class names (globals.css's @source folders), and the stylesheet itself. */
function tailwindInputs(): string[] {
  const src = path.join(CHECKOUT, 'src');
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === 'data' ? [] : walk(at);
    return /\.(tsx?|jsx?|mdx|mjs|css)$/.test(entry.name) ? [at] : [];
  });
  return [path.join(src, 'app', 'globals.css'), ...['app', 'components', 'cedar', 'lib'].flatMap((part) => walk(path.join(src, part)))];
}

/** The app's Tailwind stylesheet (src/app/globals.css through @tailwindcss/postcss), built once and kept. */
export async function tailwind(): Promise<string> {
  const dir = path.join(CACHE, 'tailwind');
  const out = path.join(dir, 'tailwind.css');
  if (fs.existsSync(out) && fresh(dir)) return out;
  fs.mkdirSync(dir, { recursive: true });
  const require = createRequire(path.join(NODE_MODULES, 'x.js'));
  const postcss = require('postcss') as typeof import('postcss').default;
  const plugin = require('@tailwindcss/postcss') as () => import('postcss').AcceptedPlugin;
  const from = path.join(CHECKOUT, 'src', 'app', 'globals.css');
  const result = await postcss([plugin()]).process(fs.readFileSync(from, 'utf-8'), { from });
  fs.writeFileSync(out, result.css);
  remember(dir, tailwindInputs());
  return out;
}

const NODE_BUILTINS = /^(node:)?(fs|path|crypto|child_process|os|util|stream|events|url|zlib|http|https|net|tls|dns|worker_threads|async_hooks|module|readline|perf_hooks|process|buffer|assert|v8|vm|querystring|string_decoder|timers)(\/.*)?$/;
const NEXT_STANDS: Record<string, string> = {
  'next/link': 'next-link.tsx',
  'next/navigation': 'next-navigation.ts',
  'next/dynamic': 'next-dynamic.tsx',
  'next/font/google': 'next-font.ts',
};

/** The page at `pathname` inside the root layout, bundled into one script and one stylesheet (besides Tailwind's). */
export async function bundle(pathname: string): Promise<{ js: string; css: string }> {
  const page = pageFile(pathname);
  const dir = path.join(CACHE, `page-${sha1(pathname).slice(0, 12)}`);
  const js = path.join(dir, 'page.js');
  const css = path.join(dir, 'page.css');
  if (fs.existsSync(js) && fresh(dir)) return { js, css };
  fs.mkdirSync(dir, { recursive: true });
  const at = (file: string) => JSON.stringify(path.relative(CHECKOUT, file).split(path.sep).join('/').replace(/^/, './'));
  const entry = [
    `import * as React from 'react';`,
    `import { createRoot } from 'react-dom/client';`,
    `import RootLayout from ${at(path.join(CHECKOUT, 'src', 'app', 'layout.tsx'))};`,
    `import Page from ${at(page)};`,
    `const searchParams = Promise.resolve(Object.fromEntries(new URLSearchParams(window.location.search)));`,
    `const props = { params: Promise.resolve({}), searchParams };`,
    `const root = createRoot(document);`,
    // A page that is an async server component (it only awaits its params) is awaited here, as Next does on the server.
    `if (Page.constructor.name === 'AsyncFunction') Page(props).then((page) => root.render(React.createElement(RootLayout, null, page)));`,
    `else root.render(React.createElement(RootLayout, null, React.createElement(Page, props)));`,
  ].join('\n');
  const result = await esbuild().build({
    stdin: { contents: entry, loader: 'tsx', resolveDir: CHECKOUT, sourcefile: 'screen-entry.tsx' },
    absWorkingDir: CHECKOUT,
    bundle: true,
    outdir: dir,
    entryNames: 'page',
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    minify: false,
    sourcemap: false,
    metafile: true,
    logLevel: 'silent',
    nodePaths: [NODE_MODULES],
    // Web fonts (KaTeX's) are left out, as every font is: the page draws with local ones.
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.otf': 'empty', '.eot': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.browser': 'true' },
    banner: { js: 'var process = globalThis.process || { env: {} };' },
    plugins: [{
      name: 'screen',
      setup(build) {
        build.onResolve({ filter: /^next\/(link|navigation|dynamic|font\/google)$/ }, (args) => ({ path: path.join(STANDS, NEXT_STANDS[args.path]) }));
        build.onResolve({ filter: NODE_BUILTINS }, (args) => ({ path: args.path, namespace: 'node-builtin' }));
        build.onLoad({ filter: /.*/, namespace: 'node-builtin' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
        // The app's Tailwind stylesheet is served on its own (tailwind()).
        build.onLoad({ filter: /[\\/]src[\\/]app[\\/]globals\.css$/ }, () => ({ contents: '', loader: 'css' }));
      },
    }],
  }).catch((error: { errors?: { text: string; location?: { file: string; line: number } }[] }) => {
    const first = error.errors?.slice(0, 3).map((e) => `${e.text}${e.location ? ` (${e.location.file}:${e.location.line})` : ''}`).join('; ');
    throw new Error(`the screen could not bundle the page at ${pathname}: ${first ?? String(error)}`);
  });
  if (!fs.existsSync(css)) fs.writeFileSync(css, '');
  const inputs = Object.keys(result.metafile!.inputs)
    .filter((input) => !input.includes(':') && !input.includes('node_modules'))
    .map((input) => path.resolve(CHECKOUT, input)).filter((file) => fs.existsSync(file));
  // The door itself writes the bundle's entry: a change to it makes every page again.
  remember(dir, [...inputs, import.meta.filename]);
  return { js, css };
}

// ───────────── the browser ─────────────

let browser: Browser | null = null;
let starting: Promise<Browser> | null = null;
const contexts = new Set<BrowserContext>();
const built = new Map<string, Promise<{ js: string; css: string }>>();

function freeMb(): number {
  const line = fs.readFileSync('/proc/meminfo', 'utf-8').split('\n').find((l) => l.startsWith('MemAvailable:'));
  return Math.round(Number(line?.split(/\s+/)[1] ?? 0) / 1024);
}

const stopScope = () => {
  spawnSync('systemctl', ['--user', 'stop', `${UNIT}.scope`], { stdio: 'ignore' });
  spawnSync('systemctl', ['--user', 'reset-failed', `${UNIT}.scope`], { stdio: 'ignore' });
};

function scopePeakMb(): number {
  try {
    const cgroup = execFileSync('systemctl', ['--user', 'show', '-p', 'ControlGroup', '--value', `${UNIT}.scope`], { encoding: 'utf-8' }).trim();
    return cgroup ? Math.round(Number(fs.readFileSync(`/sys/fs/cgroup${cgroup}/memory.peak`, 'utf-8')) / 1048576) : 0;
  } catch {
    return 0;
  }
}

async function theBrowser(): Promise<Browser> {
  if (browser) return browser;
  starting ??= (async () => {
    // Memory on this machine comes and goes with what else runs: wait up to a minute for room.
    let free = freeMb();
    for (let waited = 0; free < MIN_FREE_MB && waited < 60_000; waited += 2000) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      free = freeMb();
    }
    if (free < MIN_FREE_MB) throw new SetupFailed(`setup failed at the screen: only ${free} MB of memory free, the browser needs ${MIN_FREE_MB}`);
    stopScope();
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({
      executablePath: path.join(STANDS, 'chrome.sh'),
      headless: true,
      args: [
        // No name resolves but the test Journal's address: nothing the page asks for leaves this machine.
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--disable-gpu', '--disable-extensions', '--disable-sync', '--no-default-browser-check', '--mute-audio',
        '--js-flags=--max-old-space-size=512',
      ],
    }).catch((error: unknown) => {
      stopScope();
      throw new SetupFailed(`setup failed at the screen: Chrome did not start (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`);
    });
    return browser;
  })().finally(() => { starting = null; });
  return starting;
}

/**
 * Closes every page and the browser. With `keepShots` (a folder), a picture of each open page is saved there first,
 * for the evidence of a way that failed. The browser's peak memory in MB (0 when none ran).
 */
export async function closeScreen(keepShots?: string): Promise<number> {
  if (!browser && !starting) return 0;
  const open = await (starting ?? Promise.resolve(browser)).catch(() => null);
  if (keepShots) {
    let n = 0;
    for (const context of contexts) {
      for (const page of context.pages()) {
        await page.screenshot({ path: path.join(keepShots, `screen-last-${++n}.png`), fullPage: false, timeout: 5000 }).catch(() => undefined);
      }
    }
  }
  contexts.clear();
  const peak = scopePeakMb();
  await open?.close().catch(() => undefined);
  browser = null;
  stopScope();
  return peak;
}

process.once('exit', () => stopScope());

const PHONE = {
  viewport: { width: 393, height: 659 }, screen: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
};
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };

/** What the page's request to `url` gets: the Journal's API, the page's own bundle, a public file, or nothing. */
/** Answers one request of the page; a request it cannot answer fails, never the run. */
async function serve(route: Route): Promise<void> {
  try {
    await answer(route);
  } catch (error) {
    await route.fulfill({ status: 500, contentType: 'text/plain', body: `the screen could not serve this: ${error instanceof Error ? error.message : String(error)}` })
      .catch(() => undefined);
  }
}

async function answer(route: Route): Promise<void> {
  const url = new URL(route.request().url());
  if (url.origin !== JOURNAL_URL) return route.abort('blockedbyclient');
  const file = url.pathname;
  if (file.startsWith('/api/')) return route.continue();
  const asset = /^\/__screen\/(tailwind|page-[0-9a-f]+)\.(js|css)$/.exec(file);
  if (asset) {
    const at = asset[1] === 'tailwind' ? await tailwind() : path.join(CACHE, asset[1], `page.${asset[2]}`);
    return route.fulfill({ path: at, contentType: asset[2] === 'js' ? 'text/javascript' : 'text/css' });
  }
  const pub = path.join(CHECKOUT, 'public', ...file.split('/').filter(Boolean));
  if (pub.startsWith(path.join(CHECKOUT, 'public') + path.sep) && fs.statSync(pub, { throwIfNoEntry: false })?.isFile()) {
    return route.fulfill({ path: pub });
  }
  if (route.request().resourceType() !== 'document') return route.fulfill({ status: 404, body: '' });
  let pagePath: string;
  try {
    pageFile(file);
    pagePath = file;
  } catch (error) {
    return route.fulfill({ status: 404, contentType: 'text/plain', body: error instanceof Error ? error.message : String(error) });
  }
  if (!built.has(pagePath)) built.set(pagePath, bundle(pagePath));
  const made = await built.get(pagePath)!.catch((error: unknown) => error as Error);
  if (made instanceof Error) return route.fulfill({ status: 500, contentType: 'text/plain', body: made.message });
  const key = path.basename(path.dirname(made.js));
  return route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
      `<link rel="stylesheet" href="/__screen/tailwind.css"><link rel="stylesheet" href="/__screen/${key}.css">` +
      `</head><body><script src="/__screen/${key}.js"></script></body></html>`,
  });
}

/**
 * Opens `pathname` (with its ?query) of the test Journal at a size and in a theme, once its first requests have
 * settled. `scratch` holds its pictures; `now` is the world's clock, which the page reads as its own.
 */
export async function openScreen(pathname: string, options: ScreenOptions, scratch: string, now: Date): Promise<Screen> {
  const target = new URL(pathname, JOURNAL_URL);
  pageFile(target.pathname);
  if (!built.has(target.pathname)) built.set(target.pathname, bundle(target.pathname));
  await built.get(target.pathname);
  await tailwind();
  const chrome = await theBrowser();
  // One page at a time: the one opened before is closed first.
  for (const context of contexts) await context.close().catch(() => undefined);
  contexts.clear();
  const context = await chrome.newContext({
    ...(options.size === 'phone' ? PHONE : DESKTOP),
    colorScheme: options.theme ?? 'light',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  contexts.add(context);
  await context.route('**/*', serve);
  if (Math.abs(now.getTime() - Date.now()) > 60_000) await context.clock.setSystemTime(now);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text());
  });
  // The Journal's own requests in flight, by when each started: a page has settled when none has been for 500 ms.
  const inFlight = new Map<object, { url: string; at: number }>();
  const named = new Set<object>();
  let lastChange = Date.now();
  const counts = (request: { url(): string }) => request.url().startsWith(`${JOURNAL_URL}/api/`);
  page.on('request', (request) => { if (counts(request)) { inFlight.set(request, { url: request.url(), at: Date.now() }); lastChange = Date.now(); } });
  const done = (request: object) => { if (inFlight.delete(request)) lastChange = Date.now(); };
  page.on('requestfinished', done);
  page.on('requestfailed', done);

  const settle = async () => {
    const until = Date.now() + 15_000;
    await page.waitForLoadState('load');
    // A request still open after five seconds is one the page waits on in the background (a source the test world
    // has no answer for): it is named once, and the screen stops waiting for it.
    const young = () => [...inFlight.values()].some((r) => Date.now() - r.at < 5000);
    while (Date.now() < until && (young() || Date.now() - lastChange < 500)) await page.waitForTimeout(100);
    for (const r of inFlight.values()) {
      if (Date.now() - r.at < 5000 || named.has(r)) continue;
      named.add(r);
      console.error(`results: the screen does not wait for ${new URL(r.url).pathname}, still open after ${Math.round((Date.now() - r.at) / 1000)} s`);
    }
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const open = async (where: string) => {
    await page.goto(new URL(where, JOURNAL_URL).href, { waitUntil: 'load' });
    await settle();
    const drawn = await page.evaluate(() => document.body?.innerText.trim().length ?? 0);
    if (!drawn) throw new Error(`the page at ${where} drew nothing${errors.length ? `: ${errors[0]}` : ''}`);
  };
  const locate = (what: string | RegExp) => {
    if (typeof what === 'string' && what.startsWith('css=')) return page.locator(what.slice(4)).filter({ visible: true }).first();
    return page.getByText(what, { exact: typeof what === 'string' }).filter({ visible: true }).first();
  };

  const screen: Screen = {
    page,
    errors,
    async text(selector) {
      return selector ? page.locator(selector).first().innerText() : page.evaluate(() => document.body.innerText);
    },
    async see(what, ms = 10_000) {
      await locate(what).waitFor({ state: 'visible', timeout: ms }).catch(() => {
        throw new Error(`"${String(what)}" is not on the screen at ${new URL(page.url()).pathname}`);
      });
    },
    boxes: (selector) => page.evaluate(readBoxes, selector),
    overlaps: (selector, slack = 1) => page.evaluate(readOverlaps, { selector, slack }),
    textOverlaps: (selector, slack = 2) => page.evaluate(readTextOverlaps, { selector: selector ?? 'body', slack }),
    unpressable: (selector) => page.evaluate(readUnpressable, selector),
    sideways: () => page.evaluate(readSideways),
    faint: (floor, selector) => faintOnScreen(page, floor, selector ?? 'body'),
    async press(what) {
      let target = locate(what);
      if (typeof what === 'string' && !what.startsWith('css=') && !(await target.count())) {
        target = page.getByText(what).filter({ visible: true }).first();
      }
      if (!(await target.count())) throw new Error(`there is no "${String(what)}" to press at ${new URL(page.url()).pathname}`);
      await target.click({ timeout: 5000 }).catch((error: Error) => {
        throw new Error(`"${String(what)}" could not be pressed at ${new URL(page.url()).pathname}: ${error.message.split('\n')[0]}`);
      });
      await settle();
    },
    async wheel(dy, { shift = false, ctrl = false, at } = {}) {
      const box = at ? await page.locator(at).first().boundingBox() : null;
      const size = page.viewportSize()!;
      await page.mouse.move(box ? box.x + box.width / 2 : size.width / 2, box ? box.y + box.height / 2 : size.height / 2);
      const held = [...(shift ? ['Shift'] : []), ...(ctrl ? ['Control'] : [])];
      for (const key of held) await page.keyboard.down(key);
      await page.mouse.wheel(0, dy);
      for (const key of held.reverse()) await page.keyboard.up(key);
      await page.waitForTimeout(150);
      await settle();
    },
    async key(keys) {
      await page.keyboard.press(keys);
      await settle();
    },
    open,
    settle,
    async shot(name) {
      const file = path.join(scratch, `screen-${name.replace(/[^a-z0-9.-]+/gi, '-')}.png`);
      await page.screenshot({ path: file });
      return file;
    },
  };
  await open(target.pathname + target.search);
  return screen;
}

// ───────────── reads, run in the page ─────────────
// Each is self-contained: Playwright sends its source to the page.

function readBoxes(selector: string): Box[] {
  const shown = (el: Element) => {
    const style = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05;
  };
  return [...document.querySelectorAll(selector)].filter(shown).map((el) => {
    const r = el.getBoundingClientRect();
    const words = ((el as HTMLElement).innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || '')
      .replace(/\s+/g, ' ').trim().slice(0, 80);
    return { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), width: Math.round(r.width), height: Math.round(r.height), text: words };
  });
}

function readOverlaps({ selector, slack }: { selector: string; slack: number }): [Box, Box][] {
  // Drawn: it has a size, it is not hidden, and it and everything around it is not (nearly) see-through.
  const shown = [...document.querySelectorAll(selector)].filter((el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || getComputedStyle(el).visibility === 'hidden') return false;
    let opacity = 1;
    for (let p: Element | null = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    return opacity > 0.05;
  });
  const box = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    const text = ((el as HTMLElement).innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), width: Math.round(r.width), height: Math.round(r.height), text };
  };
  const pairs: [Box, Box][] = [];
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const [a, b] = [shown[i], shown[j]];
      if (a.contains(b) || b.contains(a)) continue;
      const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w > slack && h > slack) pairs.push([box(a), box(b)]);
    }
  }
  return pairs;
}

function readTextOverlaps({ selector, slack }: { selector: string; slack: number }): [Box, Box][] {
  type Piece = Box & { el: Element };
  const pieces: Piece[] = [];
  const root = document.querySelector(selector) ?? document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const words = node.textContent?.replace(/\s+/g, ' ').trim();
    // Not drawn as text of the page: pictures, scripts, a list's options (drawn only when it opens), a field's own text.
    if (!el || !words || el.closest('svg, script, style, noscript, template, select, option, datalist, textarea, [aria-hidden="true"]')) continue;
    const style = getComputedStyle(el);
    if (style.visibility !== 'visible') continue;
    let opacity = 1;
    for (let p: Element | null = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    if (opacity < 0.05) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // What a box that clips its content (overflow other than visible) cuts off is not drawn: screen-reader-only text
    // clipped to a pixel, a line cut off with an ellipsis, rows scrolled out of a list.
    const clips: DOMRect[] = [];
    for (let p: Element | null = el; p && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (o.overflowX !== 'visible' || o.overflowY !== 'visible' || o.clipPath !== 'none' || o.clip !== 'auto') clips.push(p.getBoundingClientRect());
    }
    for (const full of range.getClientRects()) {
      let [left, top, right, bottom] = [full.left, full.top, full.right, full.bottom];
      for (const c of clips) [left, top, right, bottom] = [Math.max(left, c.left), Math.max(top, c.top), Math.min(right, c.right), Math.min(bottom, c.bottom)];
      if (right - left <= 1 || bottom - top <= 1) continue;
      pieces.push({ el, x: Math.round(left + scrollX), y: Math.round(top + scrollY), width: Math.round(right - left), height: Math.round(bottom - top), text: words.slice(0, 80) });
    }
  }
  const pairs: [Box, Box][] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i];
      const b = pieces[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w > slack && h > slack) {
        const plain = ({ x, y, width, height, text }: Piece): Box => ({ x, y, width, height, text });
        pairs.push([plain(a), plain(b)]);
      }
    }
  }
  return pairs;
}

function readUnpressable(selector: string): string | null {
  const el = [...document.querySelectorAll(selector)].find((one) => {
    const r = one.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(one).visibility !== 'hidden';
  });
  if (!el) return 'it is not on the screen';
  const r = el.getBoundingClientRect();
  const W = document.documentElement.clientWidth;
  const H = window.innerHeight;
  if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) {
    return `it is ${r.right > W + 1 || r.left < -1 ? 'past the side' : 'past the top or bottom'} of the screen (at ${Math.round(r.left)},${Math.round(r.top)}, ${Math.round(r.width)}×${Math.round(r.height)})`;
  }
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (top && top !== el && !el.contains(top)) {
    const name = ((top as HTMLElement).innerText || top.getAttribute('aria-label') || top.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 60);
    return `it is covered by “${name}”`;
  }
  return null;
}

function readSideways(): { by: number; past: Box[] } {
  const width = document.documentElement.clientWidth;
  const by = Math.max(0, document.documentElement.scrollWidth - width, document.body.scrollWidth - width);
  const past: Box[] = [];
  if (by > 0) {
    // The outermost elements that reach past the right edge, not inside a box that scrolls on its own.
    const scrollsItself = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
      }
      return false;
    };
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.right <= width + 1 || r.width === 0 || scrollsItself(el)) continue;
      if (el.parentElement && el.parentElement.getBoundingClientRect().right > width + 1 && !scrollsItself(el.parentElement)) continue;
      const text = ((el as HTMLElement).innerText || el.getAttribute('aria-label') || el.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 80);
      past.push({ x: Math.round(r.x), y: Math.round(r.y + scrollY), width: Math.round(r.width), height: Math.round(r.height), text });
      if (past.length >= 10) break;
    }
  }
  return { by, past };
}

/** The pixels of a PNG as Chrome writes a screenshot (8 bits per channel, RGB or RGBA, not interlaced). */
function pngPixels(png: Buffer): { width: number; height: number; at: (x: number, y: number) => [number, number, number] } {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), type = png[25];
  const channels = type === 6 ? 4 : type === 2 ? 3 : 0;
  if (png[24] !== 8 || !channels || png[28] !== 0) throw new Error('a screenshot in a PNG form the screen door does not read');
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at), kind = png.toString('ascii', at + 4, at + 8);
    if (kind === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels, out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[y * stride + i - channels] : 0, b = y > 0 ? out[(y - 1) * stride + i] : 0;
      const c = i >= channels && y > 0 ? out[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predict = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter] ?? 0;
      out[y * stride + i] = (row[i] + predict) & 255;
    }
  }
  return { width, height, at: (x, y) => { const i = y * stride + x * channels; return [out[i], out[i + 1], out[i + 2]]; } };
}

/** The WCAG contrast of two sRGB colours. */
function contrast(a: [number, number, number], b: [number, number, number]): number {
  const lum = ([r, g, bl]: [number, number, number]) => {
    const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The faint text on the page: the candidates its styles give (readFaint), each kept only when, on the screen, its
 * drawn pixels do not stand out from the colour drawn most around them by `floor`. Its colours are then the drawn ones.
 */
async function faintOnScreen(page: Page, floor: number, selector: string): Promise<Faint[]> {
  const candidates = await page.evaluate(readFaint, { floor, selector });
  const faint: Faint[] = [];
  for (const [i, candidate] of candidates.slice(0, 40).entries()) {
    const box = await page.evaluate((n) => {
      const el = document.querySelector(`[data-screen-faint="${n}"]`);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      // Only what is drawn: the part inside the window and inside every box that clips it.
      const whole = el.getBoundingClientRect();
      // Under something else (a window opened over the page): not in front of him, so not faint. Text that lets the
      // pointer through is looked at whatever is under it.
      const hit = document.elementFromPoint(whole.left + whole.width / 2, whole.top + whole.height / 2);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) return null;
      let { left, top, right, bottom } = whole;
      [left, top, right, bottom] = [Math.max(0, left), Math.max(0, top), Math.min(innerWidth, right), Math.min(innerHeight, bottom)];
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        const o = getComputedStyle(p);
        if (o.overflowX === 'visible' && o.overflowY === 'visible' && o.clipPath === 'none') continue;
        const c = p.getBoundingClientRect();
        [left, top, right, bottom] = [Math.max(left, c.left), Math.max(top, c.top), Math.min(right, c.right), Math.min(bottom, c.bottom)];
      }
      const x = left, y = top, width = right - left, height = bottom - top;
      // Less than half of it (or of a line) drawn: nothing to read.
      return width >= 4 && height >= Math.min(8, whole.height / 2) ? { x, y, width, height } : null;
    }, i);
    if (!box) continue;
    const shot = pngPixels(await page.screenshot({ clip: box, scale: 'css', animations: 'disabled' }));
    const counts = new Map<string, number>();
    for (let y = 0; y < shot.height; y++) for (let x = 0; x < shot.width; x++) {
      const key = shot.at(x, y).join(',');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const ground = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number) as [number, number, number];
    let ink = ground, most = 1;
    for (const key of counts.keys()) {
      const colour = key.split(',').map(Number) as [number, number, number];
      const ratio = contrast(colour, ground);
      if (ratio > most) { most = ratio; ink = colour; }
    }
    if (most >= floor) continue;
    faint.push({ ...candidate, ratio: Math.round(most * 100) / 100, color: `rgb(${ink.join(', ')})`, background: `rgb(${ground.join(', ')})` });
  }
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-screen-faint]')) el.removeAttribute('data-screen-faint');
    scrollTo(0, 0);
  });
  return faint;
}

function readFaint({ floor, selector }: { floor: number; selector: string }): Faint[] {
  type RGBA = [number, number, number, number];
  const parse = (value: string): RGBA | null => {
    const m = /rgba?\(([^)]+)\)/.exec(value);
    if (!m) {
      // Modern colour syntaxes (oklch, lab, color()): let the canvas turn them into sRGB.
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.fillStyle = '#000';
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return value === 'transparent' ? [0, 0, 0, 0] : [r, g, b, a / 255];
    }
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  };
  const over = (top: RGBA, under: RGBA): RGBA => {
    const a = top[3] + under[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    const mix = (i: number) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a;
    return [mix(0), mix(1), mix(2), a];
  };
  const luminance = ([r, g, b]: RGBA) => {
    const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const where = (el: Element) => {
    const parts: string[] = [];
    for (let p: Element | null = el; p && parts.length < 3; p = p.parentElement) {
      const cls = typeof p.className === 'string' ? p.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
      parts.push(`${p.tagName.toLowerCase()}${p.id ? `#${p.id}` : ''}${cls ? `.${cls}` : ''}`);
    }
    return parts.join(' < ');
  };
  /** The colour behind `el`: its own background and its ancestors', laid over each other; null under an image. */
  const behind = (el: Element): RGBA | null => {
    const layers: RGBA[] = [];
    for (let p: Element | null = el; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.backgroundImage !== 'none') return null;
      const bg = parse(style.backgroundColor);
      if (bg && bg[3] > 0) layers.push(bg);
      if (bg && bg[3] >= 1) break;
    }
    return layers.reverse().reduce<RGBA>((under, top) => over(top, under), [255, 255, 255, 1]);
  };
  const root = document.querySelector(selector) ?? document.body;
  const found: Faint[] = [];
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    // Words and numbers are read; a separator dot or an arrow alone is not.
    if (!el || seen.has(el) || !/[\p{L}\p{N}]/u.test(node.textContent ?? '')) continue;
    seen.add(el);
    const style = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue;
    if (el.closest('[aria-hidden="true"], button:disabled, input:disabled, select:disabled, textarea:disabled, svg, script, style, noscript')) continue;
    let opacity = 1;
    for (let p: Element | null = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    if (opacity < 0.05) continue;
    const bg = behind(el);
    const fg = parse(style.color);
    if (!bg || !fg) continue;
    const text = over([fg[0], fg[1], fg[2], fg[3] * opacity], bg);
    const [hi, lo] = [luminance(text), luminance(bg)].sort((a, b) => b - a);
    const ratio = Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
    if (ratio < floor) {
      const rgb = (c: RGBA) => `rgb(${c.slice(0, 3).map(Math.round).join(', ')})`;
      el.setAttribute('data-screen-faint', String(found.length));
      found.push({ text: (node.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60), color: rgb(text), background: rgb(bg), ratio, where: where(el) });
    }
  }
  return found;
}
