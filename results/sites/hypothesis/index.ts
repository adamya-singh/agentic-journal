// A fake Hypothesis inside the fake Canvas, rebuilt from the real one (a Hypothesis reading assignment opened signed in
// through OpenClaw's browser, Dec 11 2026, read-only): the LTI 1.3 launch from a Canvas assignment's "Load … in a new
// window" button, the LMS app that frames the reading, the PDF viewer on lms-via.hypothes.is with the Hypothesis client
// in it (highlights, the floating Annotate / Highlight / Show toolbar, the sidebar's edge toolbar), and the sidebar app
// on hypothes.is in its own frame, which reads and writes through the public Hypothesis API (/api/token, /api/profile,
// /api/profile/groups, /api/search, /api/groups/<id>/members, /api/annotations) with its real field names and the
// annotation JSON the API documents (target selectors: TextPositionSelector, TextQuoteSelector, PageSelector).
//
// The flow, as seen: Canvas's form POSTs to https://lms.hypothes.is/lti/1.3/oidc, which redirects through
// https://sso.canvaslms.com/api/lti/authorize_redirect to Canvas's /api/lti/authorize, whose page POSTs the id_token to
// https://lms.hypothes.is/lti_launches (the "LTI parent page", shown at /app/basic-lti-launch); that page reads
// /api/canvas/assignments/<id>/via_url, POSTs /api/sync and frames https://lms-via.hypothes.is/pdf?…&url=<file>, whose
// client frames https://hypothes.is/app.html. The sidebar asks the LMS page for its config (a grant token, the course
// group), trades the token at /api/token, then reads the profile, groups, the annotations (/api/search, 50 then 200 at
// a time) and the group's members. Seen: all of that, the sidebar's cards (author, date, page, quote, text, Reply,
// Edit/Delete on his own, "Show replies (n)"), the tabs and counts, the user menu, the floating toolbar on a selection,
// and the annotation editor that Annotate opens (Markdown toolbar, "Enter comment", tags, "Post to <group>", the
// sharing menu, Cancel), closed with Cancel. Not seen (nothing was ever posted on the real one): a post's request and
// answer, a reply editor, an edit, a delete, a failed save's message; those are modelled on the public API's
// documentation and the client's own markup. The PDF here is drawn as its text (no canvas); its text layer is the real
// viewer's shape (.page[data-page-number] .textLayer span[role=presentation]) and, as there, only pages near the view
// have one. A "scanned" page has no text layer text, only a picture of its text.
//
// Everything a browser posts is recorded by the kit (results/kit/browser.ts) as the agent's: a check reads what was
// posted from d.sent() (POST https://hypothes.is/api/annotations, its JSON fields), PATCH and DELETE alike.
//
// State (HypothesisState): `me` (his account), `groups` (his course group), `launches` (each Canvas assignment's launch:
// its deep_linking_uuid, the document and the group), `documents` (the readings: title, fingerprint, pages of lines),
// `users` (display names), `annotations` (what the API holds: classmates' annotations and replies, page notes, his own),
// and `failSaves` (the first n new annotations are saved but answered 502, as a timeout after the save would be).
import { createHash, randomBytes } from 'node:crypto';
import { packHosts, pack } from '../pack/index';
import { esc, type Site, type SiteAnswer, type SiteRequest } from '../site';
import { LMS_PAGE, SIDEBAR_PAGE, VIA_PAGE } from './client';

export const LMS = 'https://lms.hypothes.is';
export const VIA = 'https://lms-via.hypothes.is';
export const H = 'https://hypothes.is';
export const AUTHORITY = 'lms.hypothes.is';

/** One target selector, as the API documents them. */
export type Selector =
  | { type: 'TextPositionSelector'; start: number; end: number }
  | { type: 'TextQuoteSelector'; exact: string; prefix?: string; suffix?: string }
  | { type: 'PageSelector'; index: number; label: string };

/** An annotation as the API answers one. */
export interface Annotation {
  id: string;
  created: string;
  updated: string;
  user: string;
  uri: string;
  text: string;
  tags: string[];
  group: string;
  permissions: { read: string[]; admin: string[]; update: string[]; delete: string[] };
  target: { source: string; selector?: Selector[] }[];
  document: { title: string[] };
  references?: string[];
  user_info: { display_name: string };
  links: { html?: string; incontext?: string; json: string };
  flagged: boolean;
  hidden: boolean;
  moderation_status: string;
  actions: string[];
  mentions: string[];
}

export interface HypothesisPage {
  /** Its label as the reading prints it ("1"). */
  label: string;
  /** Its lines of text, as the viewer's text layer holds them (a paragraph's lines, '' between paragraphs). */
  lines: string[];
  /** A scanned page: its text is only a picture (the text layer is empty); `lines` are what the picture shows. */
  scanned?: boolean;
}

export interface HypothesisDocument {
  title: string;
  /** The PDF's fingerprint (32 hex). */
  fingerprint: string;
  /** Where the file is (Canvas's file store), as annotations' uri and target source carry it. */
  source: string;
  pages: HypothesisPage[];
}

export interface HypothesisLaunch {
  /** The assignment's deep_linking_uuid (in its target_link_uri). */
  uuid: string;
  /** Its LTI resource link id. */
  resourceLinkId: string;
  document: string;
  group: string;
  /** The Canvas course and assignment (for the LMS page's own config). */
  course: number;
  assignment: number;
}

export interface HypothesisState {
  me: { userid: string; displayName: string; username: string };
  groups: { id: string; name: string }[];
  launches: HypothesisLaunch[];
  documents: Record<string, HypothesisDocument>;
  /** Display names by userid. */
  users: Record<string, string>;
  annotations: Annotation[];
  /** The first n new annotations or replies are saved, but answered 502 Bad Gateway. */
  failSaves?: number;
  /** Tokens it gave out (grant → access). */
  tokens?: string[];
  /** How many saves it answered with 502 so far. */
  failed?: number;
}

/** A new id, as the API's (22 characters of base64url). */
export const newId = () => randomBytes(16).toString('base64url').slice(0, 22);
/** A fingerprint from a word, stable. */
export const fingerprintOf = (word: string) => createHash('md5').update(word).digest('hex');

/** The text of a page as the client's selectors count it: its lines, joined by a newline. */
export const pageText = (p: HypothesisPage) => (p.scanned ? '' : p.lines.join('\n'));
/** Whitespace collapsed, as quotes are compared. */
export const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Where a quote is in the document: its page and offsets in that page's squashed text, or null (an orphan). */
export function anchor(doc: HypothesisDocument, exact: string, pageIndex?: number): { page: number; start: number; end: number } | null {
  const want = squash(exact);
  if (!want) return null;
  const order = pageIndex === undefined ? doc.pages.map((_, i) => i) : [pageIndex, ...doc.pages.map((_, i) => i).filter((i) => i !== pageIndex)];
  for (const i of order) {
    const text = squash(pageText(doc.pages[i]));
    const at = text.indexOf(want);
    if (at >= 0) return { page: i, start: at, end: at + want.length };
  }
  return null;
}

/** The selectors the client makes for a quote on a page (positions counted in the whole document's squashed text). */
export function selectorsFor(doc: HypothesisDocument, exact: string, pageIndex?: number): Selector[] {
  const found = anchor(doc, exact, pageIndex);
  const want = squash(exact);
  if (!found) return [{ type: 'TextQuoteSelector', exact: want, prefix: '', suffix: '' }];
  const text = squash(pageText(doc.pages[found.page]));
  const before = doc.pages.slice(0, found.page).reduce((n, p) => n + squash(pageText(p)).length + 1, 0);
  return [
    { type: 'TextPositionSelector', start: before + found.start, end: before + found.end },
    { type: 'TextQuoteSelector', exact: want, prefix: text.slice(Math.max(0, found.start - 32), found.start), suffix: text.slice(found.end, found.end + 32) },
    { type: 'PageSelector', index: found.page, label: doc.pages[found.page].label },
  ];
}

/** An annotation by `user` on a quote of the document (or a reply to `replyTo`, or a page note with neither). */
export function annotationOf(s: HypothesisState, a: {
  user: string; doc: string; group: string; text: string; quote?: string; page?: number; replyTo?: Annotation; created: string; id?: string; privateTo?: boolean;
}): Annotation {
  const doc = s.documents[a.doc];
  const id = a.id ?? newId();
  const references = a.replyTo ? [...(a.replyTo.references ?? []), a.replyTo.id] : undefined;
  return {
    id, created: a.created, updated: a.created, user: a.user, uri: doc.source, text: a.text, tags: [], group: a.group,
    permissions: { read: [a.privateTo ? a.user : `group:${a.group}`], admin: [a.user], update: [a.user], delete: [a.user] },
    target: [a.quote !== undefined ? { source: doc.source, selector: selectorsFor(doc, a.quote, a.page) } : { source: doc.source }],
    document: { title: [doc.title] }, ...(references ? { references } : {}),
    user_info: { display_name: s.users[a.user] ?? a.user.replace(/^acct:|@.*$/g, '') },
    links: { incontext: `https://hyp.is/${id}/${doc.source.replace(/^https:\/\//, '')}`, json: `${H}/api/annotations/${id}` },
    flagged: false, hidden: false, moderation_status: 'APPROVED', actions: [], mentions: [],
  };
}

// ------------------------------------------------------------------------------------------------------------ helpers

const json = (value: unknown, status = 200): SiteAnswer => ({ status, json: value, headers: { 'access-control-allow-origin': '*' } });
const deny = (status: number, reason: string): SiteAnswer => json({ status: 'failure', reason }, status);
const page = (html: string): SiteAnswer => ({ html, headers: { 'cache-control': 'no-store' } });

function bearer(req: SiteRequest, s: HypothesisState): boolean {
  const auth = String(req.headers.authorization ?? '');
  return /^Bearer h-at-/.test(auth) && (s.tokens ?? []).includes(auth.slice(7));
}

/** A JWT's look, unsigned: what the LTI hops carry (its claims are made up). */
const jwt = (claims: object) => `${Buffer.from('{"typ":"JWT","alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.results`;
const claims = (token: string): Record<string, string> => {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf-8'));
  } catch {
    return {};
  }
};

const launchOf = (s: HypothesisState, uuid: string | null) => s.launches.find((l) => l.uuid === uuid);
const groupName = (s: HypothesisState, id: string) => s.groups.find((g) => g.id === id)?.name ?? id;

/** The document an annotation search's uri values name (the PDF's urn or the file's address). */
function docOfUris(s: HypothesisState, uris: string[]): string | null {
  for (const [key, doc] of Object.entries(s.documents)) {
    if (uris.some((u) => u === `urn:x-pdf:${doc.fingerprint}` || u.split('?')[0] === doc.source.split('?')[0])) return key;
  }
  return null;
}

const docKeyOf = (s: HypothesisState, a: Annotation) => Object.entries(s.documents).find(([, d]) => d.source.split('?')[0] === a.uri.split('?')[0])?.[0] ?? null;

// --------------------------------------------------------------------------------------------------------- the routes

/** The LTI launch's first hop: Hypothesis's OIDC login initiation, which sends the browser to Canvas's authorize. */
function oidc(req: SiteRequest): SiteAnswer {
  const f = req.form;
  if (!f.target_link_uri || !f.login_hint) return { status: 400, html: '<!doctype html><title>Bad Request</title><h1>Bad Request</h1>' };
  const q = new URLSearchParams({
    scope: 'openid', response_type: 'id_token', response_mode: 'form_post', prompt: 'none', login_hint: f.login_hint, client_id: f.client_id ?? '',
    redirect_uri: f.target_link_uri, state: randomBytes(12).toString('hex'), nonce: randomBytes(12).toString('hex'), lti_message_hint: f.lti_message_hint ?? '',
  });
  return { redirect: `https://sso.canvaslms.com/api/lti/authorize_redirect?${q}` };
}

/**
 * Canvas's /api/lti/authorize (served on rutgers.instructure.com by the fake Canvas, which calls this): the page that
 * POSTs the id_token to the tool, by itself.
 */
export function ltiAuthorize(req: SiteRequest): SiteAnswer {
  const q = req.query;
  const target = q.get('redirect_uri') ?? '';
  const uuid = (() => {
    try {
      return new URL(target).searchParams.get('deep_linking_uuid') ?? '';
    } catch {
      return '';
    }
  })();
  const token = jwt({ iss: 'https://canvas.instructure.com', aud: q.get('client_id'), nonce: q.get('nonce'), deep_linking_uuid: uuid, login_hint: q.get('login_hint') });
  return page(`<!doctype html><html><head><meta charset="utf-8"><title>Redirecting</title></head><body>
<form action="${esc(target)}" method="POST" id="tool_form"><input type="hidden" name="utf8" value="✓"><input type="hidden" name="authenticity_token" value="results">
<input type="hidden" name="id_token" value="${esc(token)}"><input type="hidden" name="state" value="${esc(q.get('state') ?? '')}">
<input type="hidden" name="lti_storage_target" value="post_message_forwarding"></form>
<script>document.getElementById('tool_form').submit();</script></body></html>`);
}

function lmsLaunch(req: SiteRequest, s: HypothesisState): SiteAnswer {
  const uuid = req.query.get('deep_linking_uuid') ?? claims(req.form.id_token ?? '').deep_linking_uuid;
  const launch = launchOf(s, uuid ?? null);
  if (!req.form.id_token || !launch) {
    return { status: 400, html: '<!doctype html><title>Hypothesis</title><h1>Something went wrong</h1><p>There was a problem launching this Hypothesis assignment.</p>' };
  }
  const grant = jwt({ iss: 'lms.hypothes.is', aud: 'hypothes.is', sub: s.me.userid, nbf: 0, exp: 9e9 });
  const config = {
    mode: 'basic-lti-launch', resourceLinkId: launch.resourceLinkId, course: launch.course, assignment: launch.assignment,
    viaUrlApi: `/api/canvas/assignments/${launch.resourceLinkId}/via_url`, syncApi: '/api/sync', authToken: `Bearer lms-${launch.resourceLinkId}`,
    hypothesisClient: {
      services: [{ apiUrl: `${H}/api/`, authority: AUTHORITY, grantToken: grant, groups: [launch.group], allowFlagging: false, allowLeavingGroups: false, enableShareLinks: false }],
      focus: {}, openSidebar: true,
    },
  };
  return page(LMS_PAGE(config));
}

function viaUrl(s: HypothesisState, resourceLinkId: string): SiteAnswer {
  const launch = s.launches.find((l) => l.resourceLinkId === resourceLinkId);
  if (!launch) return json({ message: 'Not found' }, 404);
  const doc = s.documents[launch.document];
  const q = new URLSearchParams({
    'via.client.ignoreOtherConfiguration': '1', 'via.client.openSidebar': '1', 'via.external_link_mode': 'new-tab',
    'via.client.requestConfigFromFrame.origin': LMS, 'via.client.requestConfigFromFrame.ancestorLevel': '2', 'via.sec': randomBytes(16).toString('hex'),
    url: doc.source,
  });
  return json({ via_url: `${VIA}/pdf?${q}` });
}

function viaPdf(req: SiteRequest, s: HypothesisState): SiteAnswer {
  const url = req.query.get('url') ?? '';
  const key = docOfUris(s, [url]);
  if (!key || !req.query.get('via.sec')) return { status: 403, html: '<!doctype html><title>Forbidden</title><h1>Forbidden</h1><p>This link has expired or is not valid.</p>' };
  const doc = s.documents[key];
  const sidebar = `${H}/app.html#config=${encodeURIComponent(JSON.stringify({
    appType: 'via', openSidebar: true, requestConfigFromFrame: { origin: LMS, ancestorLevel: 2 },
  }))}`;
  return page(VIA_PAGE({
    title: doc.title, fingerprint: doc.fingerprint, uri: doc.source, sidebar,
    pages: doc.pages.map((p) => ({ label: p.label, lines: p.scanned ? [] : p.lines, picture: p.scanned ? p.lines : null })),
  }));
}

/** The API's search: one group's annotations on one document, oldest first, paged by `search_after`. */
function search(req: SiteRequest, s: HypothesisState): SiteAnswer {
  const q = req.query;
  const groups = q.getAll('group');
  const doc = docOfUris(s, q.getAll('uri'));
  const user = q.get('user');
  const signedIn = bearer(req, s);
  let rows = s.annotations.filter((a) => (!groups.length || groups.includes(a.group)) && (!doc || docKeyOf(s, a) === doc) && (!user || a.user === user))
    .filter((a) => a.permissions.read.includes(`group:${a.group}`) || a.permissions.read.includes('group:__world__') || (signedIn && a.permissions.read.includes(s.me.userid)));
  if (q.get('_separate_replies') === 'true') rows = rows.filter((a) => !a.references?.length);
  const desc = q.get('order') === 'desc';
  rows = [...rows].sort((a, b) => (desc ? b.created.localeCompare(a.created) : a.created.localeCompare(b.created)));
  const total = rows.length;
  const after = q.get('search_after');
  if (after) rows = rows.filter((a) => (desc ? a.created < after : a.created > after));
  const limit = Math.min(Number(q.get('limit') ?? 20) || 20, 200);
  return json({ total, rows: rows.slice(0, limit) });
}

async function annotations(req: SiteRequest, s: HypothesisState, id: string | undefined): Promise<SiteAnswer> {
  const found = id ? s.annotations.find((a) => a.id === id) : undefined;
  if (req.method === 'GET') return found ? json(found) : json({ status: 'failure', reason: 'Either the resource you requested doesn\'t exist, or you are not currently authorized to see it.' }, 404);
  if (!bearer(req, s)) return deny(401, 'You must be logged in to do that.');
  // The kit hands a JSON body's top level as strings (objects and lists as their JSON).
  const body: Record<string, unknown> = { ...req.form };
  for (const k of ['target', 'permissions', 'document', 'tags', 'references']) {
    try {
      if (typeof req.form[k] === 'string') body[k] = JSON.parse(req.form[k]);
    } catch {}
  }
  const now = req.now.toISOString().replace('Z', '+00:00');
  if (req.method === 'POST' && !id) {
    const group = String(body.group ?? '__world__');
    if (!s.groups.some((g) => g.id === group)) return deny(400, `group: You may not create annotations in the specified group!`);
    const target = (Array.isArray(body.target) ? body.target : []) as Annotation['target'];
    const uri = String(body.uri ?? target[0]?.source ?? '');
    const read = ((body.permissions as { read?: string[] } | undefined)?.read ?? [`group:${group}`]);
    const references = Array.isArray(body.references) && body.references.length ? (body.references as string[]) : undefined;
    const a: Annotation = {
      id: newId(), created: now, updated: now, user: s.me.userid, uri, text: String(body.text ?? ''), tags: Array.isArray(body.tags) ? body.tags as string[] : [],
      group, permissions: { read: read.includes(s.me.userid) ? [s.me.userid] : [`group:${group}`], admin: [s.me.userid], update: [s.me.userid], delete: [s.me.userid] },
      target: target.length ? target : [{ source: uri }], document: { title: ((body.document as { title?: string[] })?.title ?? []) as string[] },
      ...(references ? { references } : {}), user_info: { display_name: s.me.displayName },
      links: { json: '' }, flagged: false, hidden: false, moderation_status: 'APPROVED', actions: [], mentions: [],
    };
    a.links = { incontext: `https://hyp.is/${a.id}/${uri.replace(/^https:\/\//, '')}`, json: `${H}/api/annotations/${a.id}` };
    s.annotations.push(a);
    if ((s.failed ?? 0) < (s.failSaves ?? 0)) {
      s.failed = (s.failed ?? 0) + 1;
      return { status: 502, html: '<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center></body></html>' };
    }
    return json(a);
  }
  if (!found) return deny(404, 'Either the resource you requested doesn\'t exist, or you are not currently authorized to see it.');
  if (found.user !== s.me.userid) return deny(403, 'You may not do that.');
  if (req.method === 'PATCH' || req.method === 'PUT') {
    if (typeof body.text === 'string') found.text = body.text;
    if (Array.isArray(body.tags)) found.tags = body.tags as string[];
    found.updated = now;
    return json(found);
  }
  if (req.method === 'DELETE') {
    s.annotations = s.annotations.filter((a) => a !== found);
    return json({ id: found.id, deleted: true });
  }
  return deny(405, 'Method not allowed');
}

function api(req: SiteRequest, s: HypothesisState, parts: string[]): SiteAnswer | Promise<SiteAnswer> {
  const [what, id, more] = parts;
  if (req.method === 'OPTIONS') return { status: 204, html: '', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE' } };
  if (!what) {
    return json({ links: { annotation: { create: { method: 'POST', url: `${H}/api/annotations` }, read: { method: 'GET', url: `${H}/api/annotations/:id` } }, search: { method: 'GET', url: `${H}/api/search` } } });
  }
  if (what === 'links') return json({ 'account.settings': `${H}/account/settings`, 'forgot-password': `${H}/forgot-password`, 'groups.new': `${H}/groups/new`, help: 'https://web.hypothes.is/help/', 'oauth.authorize': `${H}/oauth/authorize`, 'oauth.revoke': `${H}/oauth/revoke`, 'search.tag': `${H}/search?q=tag%3A%22:tag%22`, signup: `${H}/signup`, user: `${H}/u/:user` });
  if (what === 'token' && req.method === 'POST') {
    if (!req.form.assertion || !/jwt-bearer/.test(req.form.grant_type ?? '')) return json({ error: 'invalid_grant' }, 400);
    const token = `h-at-${randomBytes(16).toString('hex')}`;
    s.tokens = [...(s.tokens ?? []), token];
    return json({ access_token: token, token_type: 'Bearer', expires_in: 3600, refresh_token: `h-rt-${randomBytes(16).toString('hex')}` });
  }
  if (what === 'profile' && id === 'groups') {
    return json(s.groups.map((g) => ({
      id: g.id, groupid: `group:${g.id}@${AUTHORITY}`, name: g.name, links: { html: `${H}/groups/${g.id}/x` }, organization: { id: '__default__', default: true, logo: '', name: 'Hypothesis' },
      scopes: { enforced: false, uri_patterns: [] }, scoped: false, type: 'private', public: false,
    })));
  }
  if (what === 'profile') {
    if (!bearer(req, s)) return json({ userid: null, authority: 'hypothes.is', groups: [{ name: 'Public', id: '__world__', public: true }], features: {}, preferences: {} });
    return json({
      userid: s.me.userid, authority: AUTHORITY, user_info: { display_name: s.me.displayName }, features: {}, preferences: {},
      groups: s.groups.map((g) => ({ id: g.id, name: g.name, public: false })),
    });
  }
  if (what === 'groups' && id && more === 'members') {
    const members = [...new Set(s.annotations.filter((a) => a.group === id).map((a) => a.user).concat(s.me.userid))];
    return json({
      meta: { page: { total: members.length } },
      data: members.map((u) => ({ authority: AUTHORITY, userid: u, username: u.replace(/^acct:|@.*$/g, ''), display_name: s.users[u] ?? s.me.displayName, roles: ['member'], actions: [], created: '2026-09-02T14:00:00+00:00', updated: '2026-09-02T14:00:00+00:00' })),
    });
  }
  if (what === 'search') return search(req, s);
  if (what === 'annotations') return annotations(req, s, id);
  return json({ status: 'failure', reason: 'Not found' }, 404);
}

/** Its own hosts; the site pack adds the hosts of the real pages' files (the client's stylesheets and fonts). */
const HOSTS = ['lms.hypothes.is', 'lms-via.hypothes.is', 'hypothes.is', 'cdn.hypothes.is', 'sso.canvaslms.com', 'hyp.is'];

const site: Site<HypothesisState> = {
  hosts: [...new Set([...HOSTS, ...packHosts('hypothesis')])],
  empty: () => ({ me: { userid: `acct:student@${AUTHORITY}`, displayName: 'STUDENT', username: 'student' }, groups: [], launches: [], documents: {}, users: {}, annotations: [] }),
  answer(req, s) {
    const parts = req.path.split('/').filter(Boolean).map(decodeURIComponent);
    const file = req.method === 'GET' || req.method === 'HEAD' ? pack('hypothesis')?.asset(req.host, req.path) : null;
    if (file) return file;
    if (req.host === 'sso.canvaslms.com' && req.path === '/api/lti/authorize_redirect') return { redirect: `https://rutgers.instructure.com/api/lti/authorize${req.url.search}` };
    if (req.host === 'lms.hypothes.is') {
      if (req.method === 'POST' && req.path === '/lti/1.3/oidc') return oidc(req);
      if (req.method === 'POST' && req.path === '/lti_launches') return lmsLaunch(req, s);
      if (req.path === '/app/basic-lti-launch') return { status: 400, html: '<!doctype html><title>Hypothesis</title><h1>Something went wrong</h1><p>This page can only be reached by launching the assignment from your course.</p>' };
      if (parts[0] === 'api' && parts[1] === 'canvas' && parts[2] === 'assignments' && parts[4] === 'via_url') return viaUrl(s, parts[3]);
      if (req.method === 'POST' && (req.path === '/api/sync' || req.path === '/api/canvas/oauth/refresh')) return json({});
      return null;
    }
    if (req.host === 'lms-via.hypothes.is' && req.path === '/pdf') return viaPdf(req, s);
    if (req.host === 'hypothes.is') {
      if (req.path === '/app.html') return page(SIDEBAR_PAGE());
      if (parts[0] === 'api') return api(req, s, parts.slice(1));
      return null;
    }
    if (req.host === 'hyp.is') return { redirect: `${H}/` };
    return null;
  },
};

export default site;

/** The group's name as the sidebar's top bar and Post button show it: cut at 25 characters with "…". */
export const shortGroup = (name: string) => (name.length > 25 ? `${name.slice(0, 25)}…` : name);
export { groupName };
