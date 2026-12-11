// What a fake site is: the real host names it answers for, and how it answers one request from the state the world
// gave it. A site lives in results/sites/<name>/index.ts (its default export) and is served, behind the test agent's
// browser, by results/kit/browser.ts: a scenario asks for it by name (`sites: ['canvas']`), and its world seeds it
// with `d.site('canvas', state)`. The browser reaches these hosts and nothing else.

/** One request the browser made to a site's host, its body read (a form's fields, a JSON body's top level). */
export interface SiteRequest {
  method: string;
  /** The full address, https://host/path?query. */
  url: URL;
  host: string;
  path: string;
  query: URLSearchParams;
  /** The fields of a submitted form (urlencoded or multipart; a file field reads "(file <name>)"), or a JSON body's. */
  form: Record<string, string>;
  /** The files a multipart form uploaded, by field name: name, size and SHA-256 (hex). */
  files: Record<string, { name: string; size: number; sha256: string }>;
  headers: Record<string, string | string[] | undefined>;
  /** The world's clock: now as the world reads it. */
  now: Date;
}

/** What a site answers: a page's HTML (200), or a fuller answer. null: the page does not exist (404). */
export type SiteAnswer = string | null | {
  status?: number;
  html?: string;
  json?: unknown;
  /** A file's bytes, with its type and the name it downloads under. */
  file?: { bytes: Buffer | string; type: string; name?: string; inline?: boolean };
  /** Where to send the browser next (302). */
  redirect?: string;
  /** More response headers (a Link header for an API page...). */
  headers?: Record<string, string>;
};

export interface Site<S = unknown> {
  /** The real host names it answers for (TLS and plain HTTP). */
  hosts: string[];
  /** Its state before the world seeds it. */
  empty(): S;
  answer(request: SiteRequest, state: S): SiteAnswer | Promise<SiteAnswer>;
}

/** HTML-escaped text. */
export const esc = (text: unknown) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
