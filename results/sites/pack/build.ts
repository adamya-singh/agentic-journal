// node --import ./results/kit/register.mjs results/sites/pack/build.ts <site>
//
// Builds a site's pack (./index.ts) from what ./capture.ts read of the real site (~/aj-results-captures/<site>):
//   1. its templates: each captured page's DOM, loaded in a capped headless Chrome that reaches nothing (every request
//      answered here), cut by the site's recipes (results/sites/<site>/recipes.ts: which parts are slots, which repeat,
//      which go) and written to templates/<kind>.html;
//   2. its files: the stylesheets, fonts and images the pages loaded, from the hosts the site's recipes keep, and any
//      file those stylesheets or the finished templates name that was not loaded (an icon sprite a <use> points at:
//      fetched from that public host, no cookie), in assets/;
//   3. a privacy check: every name, title and id of his that the captures show (results/sites/<site>/recipes.ts says
//      where to find them) is looked for in the finished pack; the build fails on any hit.
//
// Refresh a pack: capture.ts (with the browser up), then this. The pack is replaced whole.
import * as fs from 'fs';
import * as path from 'path';
import type { Browser } from 'playwright-core';
import { CAPTURES, packsRoot, type Manifest } from './index';

export interface Recipes {
  /** Hosts whose files the pack serves; a path test per host may narrow it. */
  assetHosts: Record<string, RegExp | null>;
  /** One recipe per page kind: the captured kind it is cut from (default: its own name) and the cut, run in the page. */
  kinds: Record<string, { from?: string; open?: number; cut: string }>;
  /** Shared code the cuts may call (defines functions in the page), run before each cut. */
  prelude: string;
  /** Pieces of his data every template has in the same place, and the slot each becomes ([his user id, 'user.id']...). */
  swaps(captures: string): Array<[string, string]>;
  /** The private words of the captures: names, titles and ids that must not reach the pack. */
  privateWords(captures: string): string[];
}

const CHROME = path.join(import.meta.dirname, 'chrome.sh');

/** Every file a stylesheet names (url(...)), as absolute addresses. */
function cssUrls(css: string, base: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) {
    if (/^(data:|#)/.test(m[2])) continue;
    try {
      out.push(new URL(m[2], base).href);
    } catch {}
  }
  return out;
}

const assetFile = (root: string, href: string) => {
  const u = new URL(href);
  return path.join(root, u.hostname, decodeURIComponent(u.pathname).replace(/^\/+/, ''));
};

const allowedBy = (recipes: Recipes) => (href: string) => {
  const u = new URL(href);
  if (!(u.hostname in recipes.assetHosts)) return false;
  const test = recipes.assetHosts[u.hostname];
  return !test || test.test(u.pathname);
};

/** A public file of the site's (one its pages name but did not load), fetched without a cookie; false if it is not there. */
async function fetchPublic(url: string, to: string): Promise<boolean> {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } }).catch(() => null);
  if (!res?.ok) return false;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, Buffer.from(await res.arrayBuffer()));
  return true;
}

async function copyAssets(recipes: Recipes, captures: string, packDir: string): Promise<number> {
  const index = JSON.parse(fs.readFileSync(path.join(captures, 'assets.json'), 'utf-8')) as Record<string, { file: string }>;
  const allowed = allowedBy(recipes);
  const root = path.join(packDir, 'assets');
  const queue: string[] = [];
  for (const [href, { file }] of Object.entries(index)) {
    if (!allowed(href)) continue;
    const to = assetFile(root, href);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(captures, 'assets', file), to);
    if (to.endsWith('.css')) queue.push(href);
  }
  // Files the stylesheets name but no page loaded (other font weights, icons of states not shown): public files. The
  // styles a page's scripts inserted (cssom.css, open-<n>.css) count too: some sites load their fonts only from there.
  let fetched = 0;
  const seen = new Set<string>();
  const inserted: string[] = [];
  for (const kind of fs.readdirSync(captures)) {
    const dir = path.join(captures, kind);
    if (!fs.existsSync(path.join(dir, 'meta.json'))) continue;
    const base = (JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf-8')) as { final: string }).final;
    for (const f of fs.readdirSync(dir).filter((x) => /^(cssom|open-\d+)\.css$/.test(x))) inserted.push(...cssUrls(fs.readFileSync(path.join(dir, f), 'utf-8'), base));
  }
  const named = (href: string | null) => (href === null ? [...new Set(inserted)] : cssUrls(fs.readFileSync(assetFile(root, href), 'utf-8'), href));
  const work: (string | null)[] = [null, ...queue];
  while (work.length) {
    const href = work.shift() ?? null;
    for (const url of named(href)) {
      if (seen.has(url) || !allowed(url)) continue;
      seen.add(url);
      const to = assetFile(root, url);
      if (fs.existsSync(to)) continue;
      if (!(await fetchPublic(url, to))) continue;
      fetched++;
      if (to.endsWith('.css')) work.push(url);
    }
  }
  return fetched;
}

const icons = new Map<string, Record<string, string>>();
/** Instructure's SVG icons as the captured pages draw them, by name (IconAssignment...), for cuts that need one a page lacks. */
function iconsOf(captures: string): Record<string, string> {
  if (icons.has(captures)) return icons.get(captures)!;
  const found: Record<string, string> = {};
  for (const kind of fs.readdirSync(captures)) {
    const file = path.join(captures, kind, 'content.html');
    if (!fs.existsSync(file)) continue;
    for (const m of fs.readFileSync(file, 'utf-8').matchAll(/<svg\b[^>]*\bname="(Icon[A-Za-z]+)"[^>]*>[\s\S]*?<\/svg>/g)) found[m[1]] ??= m[0];
  }
  icons.set(captures, found);
  return found;
}

async function cut(browser: Browser, recipes: Recipes, captures: string, kind: string, recipe: Recipes['kinds'][string]): Promise<string | null> {
  const from = path.join(captures, recipe.from ?? kind);
  const htmlFile = path.join(from, recipe.open !== undefined ? `open-${recipe.open}.html` : 'content.html');
  if (!fs.existsSync(htmlFile)) return null;
  const meta = JSON.parse(fs.readFileSync(path.join(from, 'meta.json'), 'utf-8')) as { final: string };
  // The saved DOM, without its scripts (none runs here), and the rules its scripts had inserted.
  const html = fs.readFileSync(htmlFile, 'utf-8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const cssom = ['cssom.css', ...fs.readdirSync(from).filter((f) => /^open-\d+\.css$/.test(f))]
    .map((f) => (fs.existsSync(path.join(from, f)) ? fs.readFileSync(path.join(from, f), 'utf-8') : ''));
  const rules = [...new Set(cssom.join('\n').split(/\n(?=[^\s}])/))].join('\n');
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.route('**/*', (route) => (route.request().url() === meta.final.replace(/#.*/, '') && route.request().resourceType() === 'document'
      ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }) : route.abort()));
    await page.goto(meta.final.replace(/#.*/, ''), { waitUntil: 'domcontentloaded' });
    await page.evaluate(([icons, swaps]) => {
      Object.assign(window, { ICONS: icons, SWAPS: swaps });
    }, [iconsOf(captures), recipes.swaps(captures)] as const);
    await page.evaluate(recipes.prelude);
    return await page.evaluate(({ code, kind, url, rules }) => {
      try {
        return new Function('kind', 'url', 'rules', code)(kind, url, rules) as string;
      } catch (error) {
        // Where in the cut (line:column of the recipe's code) it failed.
        const at = /<anonymous>:(\d+:\d+)/.exec((error as Error).stack ?? '');
        throw new Error(`${(error as Error).message}${at ? ` (cut line ${at[1]})` : ''}`);
      }
    }, { code: recipe.cut, kind, url: meta.final, rules });
  } finally {
    await context.close();
  }
}

export async function build(site: string): Promise<void> {
  const recipes = (await import(`../${site}/recipes.ts`)).default as Recipes;
  const captures = path.join(CAPTURES, site);
  const packDir = path.join(packsRoot(), site);
  const next = `${packDir}.next`;
  fs.rmSync(next, { recursive: true, force: true });
  fs.mkdirSync(path.join(next, 'templates'), { recursive: true });
  let fetched = await copyAssets(recipes, captures, next);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--disable-gpu', '--disable-extensions', '--js-flags=--max-old-space-size=512', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  const kinds: string[] = [];
  try {
    for (const [kind, recipe] of Object.entries(recipes.kinds)) {
      const template = await cut(browser, recipes, captures, kind, recipe).catch((error: Error) => {
        console.error(`${kind}: ${error.message.split('\n')[0]}`);
        return null;
      });
      if (!template) continue;
      fs.writeFileSync(path.join(next, 'templates', `${kind}.html`), template);
      kinds.push(kind);
      // Files the template names on the kept hosts that no page loaded (an icon sprite its <use> elements point at).
      const base = (JSON.parse(fs.readFileSync(path.join(captures, recipe.from ?? kind, 'meta.json'), 'utf-8')) as { final: string }).final;
      for (const m of template.matchAll(/\b(?:href|src)="([^"{}#]+)/g)) {
        let url: string;
        try { url = new URL(m[1].replace(/&amp;/g, '&'), base).href; } catch { continue; }
        if (!/^https:/.test(url) || !allowedBy(recipes)(url)) continue;
        const to = assetFile(path.join(next, 'assets'), url);
        if (!fs.existsSync(to) && (await fetchPublic(url, to))) fetched++;
      }
    }
  } finally {
    await browser.close();
  }
  const captured = fs.statSync(path.join(captures, 'assets.json')).mtime.toISOString();
  const manifest: Manifest = { site, built: new Date().toISOString(), captured, hosts: Object.keys(recipes.assetHosts), kinds };
  fs.writeFileSync(path.join(next, 'manifest.json'), JSON.stringify(manifest, null, 1));

  const hits = privacyHits(recipes.privateWords(captures), next);
  for (const hit of hits.slice(0, 40)) console.error(`private: ${hit}`);
  console.log(`${site}: ${kinds.length} templates, ${fetched} files fetched (named, not loaded), ${hits.length} private words found`);
  if (hits.length) throw new Error(`the pack is not written: ${hits.length} private words in it (kept in ${next} to look at)`);
  fs.rmSync(packDir, { recursive: true, force: true });
  fs.renameSync(next, packDir);
}

/** Where each private word appears in the pack's text files ("<file>: <word>"); binary files are skipped. */
export function privacyHits(words: string[], dir: string): string[] {
  const tests = [...new Set(words.map((w) => w.trim()).filter((w) => w.length >= 4))]
    .map((w) => ({ w, re: new RegExp(`(^|[^A-Za-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9])`, 'i') }));
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const name of fs.readdirSync(d)) {
      const file = path.join(d, name);
      if (fs.statSync(file).isDirectory()) walk(file);
      else if (/\.(html|css|js|json|svg|txt)$/i.test(name)) {
        const text = fs.readFileSync(file, 'utf-8');
        for (const { w, re } of tests) if (re.test(text)) hits.push(`${path.relative(dir, file)}: ${w}`);
      }
    }
  };
  walk(dir);
  return hits;
}

if (process.argv[1] === import.meta.filename) {
  build(process.argv[2]).then(() => process.exit(0), (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
