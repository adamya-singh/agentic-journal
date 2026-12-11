// A fake site's skin: what is taken from the real site (its page templates, stylesheets, fonts, icons, images) kept
// OUTSIDE this repository, in a local "site pack" (~/aj-results-sites/<site>/), because none of it may be published.
// The repository holds only the code that fills the pack's templates with the made-up world and serves its files; a
// site without its pack serves its plain pages (a fresh clone runs, and every scenario passes, on the plain skin).
//
// Where the pack is looked for: AJ_RESULTS_SITES/<site>; on the PC, ~/aj-results/sites/<site> (beside the checkout the
// runner sends, results/kit/pc/laptop.ts); else ~/aj-results-sites/<site>.
//
// A pack holds:
//   manifest.json        { site, built, captured, hosts: [asset hosts], kinds: [template names] }
//   templates/<kind>.html a page kind's template, made from the real page's rendered DOM with every piece of data
//                         replaced by slots (results/sites/<site>/recipes.ts says which parts are slots)
//   assets/<host>/<path> the files those pages load, served on their real host names (the browser reaches no other)
//
// The template language (render below), small on purpose:
//   {{a.b}}  the value, HTML-escaped           {{{a.b}}}  the value as HTML
//   <!--{{#each a}}-->…<!--{{/each}}-->         once per item; inside, names look in the item first, then outward
//   <!--{{#if a}}-->…<!--{{else}}-->…<!--{{/if}}-->   <!--{{#unless a}}-->…<!--{{/unless}}-->
//   {{.}} the item itself (a list of strings)
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { esc, type SiteAnswer } from '../site';

const REPO = path.resolve(import.meta.dirname, '../../..');

/** What capture.ts read of the real sites: private, never in the repository and never sent to the PC. */
export const CAPTURES = process.env.AJ_RESULTS_CAPTURES ?? path.join(os.userInfo().homedir, 'aj-results-captures');

/** The folder that holds the site packs. */
export function packsRoot(): string {
  if (process.env.AJ_RESULTS_SITES) return process.env.AJ_RESULTS_SITES;
  const beside = path.resolve(REPO, '..', 'sites');
  if (path.basename(REPO) === 'checkout' && fs.existsSync(beside)) return beside;
  return path.join(os.userInfo().homedir, 'aj-results-sites');
}

export interface Manifest { site: string; built: string; captured?: string; hosts: string[]; kinds: string[] }

export interface Pack {
  dir: string;
  manifest: Manifest;
  /** A page kind's template, or null when the pack has none. */
  template(kind: string): string | null;
  /** A file of the pack served on `host` at `pathname`, or null. */
  asset(host: string, pathname: string): SiteAnswer | null;
}

const TYPES: Record<string, string> = {
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', eot: 'application/vnd.ms-fontobject', json: 'application/json',
  webp: 'image/webp', html: 'text/html; charset=utf-8',
};

const packs = new Map<string, Pack | null>();

/** The pack of `site`, or null when it is not on this machine. Read once per process. */
export function pack(site: string): Pack | null {
  if (packs.has(site)) return packs.get(site)!;
  const dir = path.join(packsRoot(), site);
  let manifest: Manifest | null = null;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf-8')) as Manifest;
  } catch {}
  if (!manifest || process.env.AJ_RESULTS_PLAIN_SITES === '1') {
    packs.set(site, null);
    return null;
  }
  const templates = new Map<string, string | null>();
  const assets = path.join(dir, 'assets');
  const found: Pack = {
    dir, manifest,
    template(kind) {
      if (!templates.has(kind)) {
        const file = path.join(dir, 'templates', `${kind}.html`);
        templates.set(kind, fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : null);
      }
      return templates.get(kind)!;
    },
    asset(host, pathname) {
      const rel = path.normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
      const file = path.join(assets, host, rel);
      if (!file.startsWith(path.join(assets, host) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
      const ext = path.extname(file).slice(1).toLowerCase();
      const bytes = fs.readFileSync(file);
      // A stylesheet with no extension (Google Fonts' /css2) is told by its first bytes.
      const type = TYPES[ext] ?? (/^\s*(@font-face|@import|\/\*)/.test(bytes.subarray(0, 64).toString('latin1')) ? TYPES.css : 'application/octet-stream');
      return {
        file: { bytes, type, inline: true },
        headers: { 'cache-control': 'public, max-age=31536000', 'access-control-allow-origin': '*' },
      };
    },
  };
  packs.set(site, found);
  return found;
}

/** The asset hosts a site's pack serves (none without its pack): added to the site's own hosts. */
export const packHosts = (site: string): string[] => pack(site)?.manifest.hosts ?? [];

// ------------------------------------------------------------------------------------------------- the templates

type Scope = unknown[];

function lookup(scopes: Scope, name: string): unknown {
  if (name === '.') return scopes[scopes.length - 1];
  const [head, ...rest] = name.split('.');
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i];
    if (scope && typeof scope === 'object' && head in (scope as Record<string, unknown>)) {
      let value: unknown = (scope as Record<string, unknown>)[head];
      for (const key of rest) value = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
      return value;
    }
  }
  return undefined;
}

const truthy = (value: unknown) => (Array.isArray(value) ? value.length > 0 : !!value);

interface Node { kind: 'text' | 'value' | 'raw' | 'each' | 'if' | 'unless'; text?: string; name?: string; body?: Node[]; other?: Node[] }

const TOKEN = /<!--\{\{([#/][a-z]+|else)\s*([^}]*?)\}\}-->|\{\{\{\s*([^}]+?)\s*\}\}\}|\{\{\s*([^}#/]+?)\s*\}\}/g;

const parsed = new Map<string, Node[]>();

function parse(template: string): Node[] {
  const cached = parsed.get(template);
  if (cached) return cached;
  const root: Node[] = [];
  const stack: Array<{ node: Node | null; list: Node[] }> = [{ node: null, list: root }];
  let last = 0;
  for (const m of template.matchAll(TOKEN)) {
    const top = stack[stack.length - 1];
    if (m.index! > last) top.list.push({ kind: 'text', text: template.slice(last, m.index) });
    last = m.index! + m[0].length;
    if (m[1]) {
      const op = m[1];
      if (op === '#each' || op === '#if' || op === '#unless') {
        const node: Node = { kind: op.slice(1) as Node['kind'], name: m[2].trim(), body: [], other: [] };
        top.list.push(node);
        stack.push({ node, list: node.body! });
      } else if (op === 'else') {
        if (!top.node) throw new Error('template: {{else}} outside a block');
        top.list = top.node.other!;
      } else {
        if (!top.node || `/${top.node.kind}` !== op) throw new Error(`template: ${op} does not close ${top.node?.kind ?? 'anything'}`);
        stack.pop();
      }
    } else if (m[3]) top.list.push({ kind: 'raw', name: m[3] });
    else top.list.push({ kind: 'value', name: m[4] });
  }
  if (stack.length !== 1) throw new Error(`template: ${stack[stack.length - 1].node?.kind} not closed`);
  if (last < template.length) root.push({ kind: 'text', text: template.slice(last) });
  parsed.set(template, root);
  return root;
}

function walk(nodes: Node[], scopes: Scope, out: string[]): void {
  for (const node of nodes) {
    if (node.kind === 'text') out.push(node.text!);
    else if (node.kind === 'value') out.push(esc(lookup(scopes, node.name!)));
    else if (node.kind === 'raw') out.push(String(lookup(scopes, node.name!) ?? ''));
    else if (node.kind === 'each') {
      const list = lookup(scopes, node.name!);
      if (Array.isArray(list) && list.length) for (const item of list) walk(node.body!, [...scopes, item], out);
      else walk(node.other!, scopes, out);
    } else {
      const yes = truthy(lookup(scopes, node.name!)) === (node.kind === 'if');
      walk(yes ? node.body! : node.other!, scopes, out);
    }
  }
}

/** The template filled with `data`. */
export function render(template: string, data: object): string {
  const out: string[] = [];
  walk(parse(template), [data], out);
  return out.join('');
}
