// What the shared markdown renderer (components/markdown/Markdown.tsx) does to addresses and dollar signs before it
// draws. Pure: the renderer and the tests share it.

/** The Journal route that shows a picture from OpenClaw's workspace folder by its path (app/api/tasks/files). */
export const WORKSPACE_PICTURE_ROUTE = '/api/tasks/files?path=';

const SAFE_PROTOCOL = /^(https?|ircs?|mailto|xmpp)$/i;

/**
 * An address as react-markdown let it through before the renderer changed: relative addresses and http(s), mailto,
 * irc(s) and xmpp ones are kept, any other scheme (javascript:, data:, file:, vbscript:) becomes empty.
 */
export function safeUrl(value: string): string {
  const colon = value.indexOf(':');
  const question = value.indexOf('?');
  const hash = value.indexOf('#');
  const slash = value.indexOf('/');
  if (colon === -1 || (slash !== -1 && colon > slash) || (question !== -1 && colon > question) || (hash !== -1 && colon > hash) || SAFE_PROTOCOL.test(value.slice(0, colon))) return value;
  return '';
}

/** A folder's path joined with a relative one, `.` and `..` worked out (posix; a path that climbs above stays so). */
function join(folder: string, rel: string): string {
  const out: string[] = [];
  const lead = folder.startsWith('/') ? '/' : '';
  for (const part of `${folder}/${rel}`.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..' && out.length > 0 && out[out.length - 1] !== '..') out.pop();
    else if (part === '..' && lead) continue;
    else out.push(part);
  }
  return lead + out.join('/');
}

/**
 * The Journal address of a picture OpenClaw names by its path on this machine: `~/…`, an absolute path in a home
 * folder or under `.openclaw/`, or a `file://` address. With `base` (the path of the markdown file the picture is
 * written in) a relative path is read from that file's folder. Null for anything else (a web address, a Journal page,
 * a relative path with no file to read it from), which stays as written. The route decides what may be shown: only
 * pictures inside OpenClaw's workspace folder.
 */
export function workspacePictureUrl(url: string, base?: string | null): string | null {
  let src = url.trim();
  if (!src) return null;
  if (/^file:\/\//i.test(src)) {
    try { src = decodeURIComponent(new URL(src).pathname); } catch { return null; }
  }
  let found: string | null = null;
  if (src.startsWith('~/') || /^\/(home|root|Users)\//.test(src) || (src.startsWith('/') && src.includes('/.openclaw/'))) found = src;
  else if (base && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^[/#?]/.test(src)) {
    const folder = base.includes('/') ? base.slice(0, base.lastIndexOf('/')) : '';
    found = join(folder, src.split(/[?#]/)[0]);
  }
  return found ? `${WORKSPACE_PICTURE_ROUTE}${encodeURIComponent(found)}` : null;
}

/**
 * The renderer's urlTransform: a picture's path becomes its Journal address, then every address goes through
 * `safeUrl`. `key` is the attribute (`src`, `href`), `tag` the element's name.
 */
export function markdownUrl(url: string, key: string, tag: string | undefined, base?: string | null): string {
  if (key === 'src' && tag === 'img') {
    const picture = workspacePictureUrl(url, base);
    if (picture) return picture;
  }
  return safeUrl(url);
}

// ---- Dollars: math, or money.

/** Fenced code (``` or ~~~) and inline code spans: where a dollar sign is never math. */
const CODE = /(^|\n)[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]{0,3}\2[ \t]*(?=\n|$)|$)|(`+)[\s\S]*?\3/g;

/**
 * Text with single dollar signs kept as math only where they read as math, by pandoc's rule: an opening `$` has a
 * non-space right after it, the next `$` closes it when it has a non-space right before it and no digit right after
 * it, both in one paragraph. Every other lone `$` is escaped, so "$120k–$150k" or "costs $5 and $10" stay money while "$2^n$ steps"
 * stays math. `$$` and anything in code are left alone.
 */
export function guardDollars(text: string): string {
  if (!text.includes('$')) return text;
  let out = '';
  let at = 0;
  for (const m of text.matchAll(CODE)) {
    const start = m.index + (m[1]?.length ?? 0);
    out += guardProse(text.slice(at, start)) + text.slice(start, m.index + m[0].length);
    at = m.index + m[0].length;
  }
  return out + guardProse(text.slice(at));
}

function guardProse(text: string): string {
  const lone: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] !== '$') continue;
    if (text[i + 1] === '$') { i++; continue; }
    lone.push(i);
  }
  if (lone.length === 0) return text;
  // Math runs to the next lone `$`: when that one cannot close it, the first is money.
  const keep = new Set<number>();
  for (let k = 0; k + 1 < lone.length; k++) {
    const open = lone[k];
    const close = lone[k + 1];
    if (/\s/.test(text[open + 1]) || /\s/.test(text[close - 1]) || /\d/.test(text[close + 1] ?? '') || /\n[ \t]*\n/.test(text.slice(open, close))) continue;
    keep.add(open).add(close);
    k++;
  }
  let out = '';
  let from = 0;
  for (const i of lone) {
    if (keep.has(i)) continue;
    out += `${text.slice(from, i)}\\$`;
    from = i + 1;
  }
  return out + text.slice(from);
}
