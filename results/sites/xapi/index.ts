// A fake X API v2 (api.x.com), the door the Journal's X bookmarks import goes through (src/lib/bookmarks/x-client.ts):
// OAuth 2.0 with PKCE (the token endpoint: an authorization code or a refresh token for a bearer token), the signed-in
// user (GET /2/users/me), his bookmarks (GET /2/users/:id/bookmarks, newest first, `max_results` 1..100, a
// `pagination_token` for the next page), his bookmark folders (GET /2/users/:id/bookmarks/folders, and one folder's posts
// at /folders/:folder_id: ids only, only the newest 20, as X's known bug returns them), and a post lookup
// (GET /2/tweets?ids=). The shapes, field names, errors (a 401's `{ title: 'Unauthorized', type, status, detail }`, a
// 429, a 402 `CreditsDepleted`) and the partial-error form (`data` beside `errors`) are X's public API reference's, the
// same the Journal's code parses; no response of the real API was read (each call is paid). Every post, person and
// folder is the world's (XState), made up.
//
// The writes X's API has for an account (bookmark and unbookmark, like, follow, post, delete) are answered as X would
// and change the state: a check reads them in sent() (via 'site', kind 'submit', any method but GET besides the token
// endpoint). A world can script a failure for the next requests of a path (`failNext`).
import type { Site, SiteRequest } from '../site';

export interface XUser { id: string; name: string; username: string }

export interface XPost {
  /** A post id: digits, as X's. */
  id: string;
  text: string;
  author: XUser;
  /** ISO time it was posted. */
  createdAt: string;
  /** A link it carries (an article, a video page). */
  link?: { url: string; title?: string; description?: string };
  /** Its photo or video, when it has one. */
  media?: { type: 'photo' | 'video'; durationMs?: number };
}

export interface XFolder { id: string; name: string; /** Post ids, newest first. */ posts: string[] }

export interface XState {
  /** The account the Journal is connected to. */
  me: XUser;
  /** Every post the world knows, by id. */
  posts: XPost[];
  /** His bookmarks, newest first, by post id. */
  bookmarks: string[];
  folders: XFolder[];
  /** The authorization code X gives the Journal once he approves the app on x.com (the world plays his approval). */
  authCode: string;
  /**
   * Scripted failures: after `after` requests whose path matches `path` (a regular expression) are answered well, the
   * next `times` are answered with `status` (or, `partial`, a bookmarks page with one post left out and named in
   * `errors`, as X answers when it cannot return a post).
   */
  failNext?: { path: string; times: number; after?: number; status?: number; partial?: boolean }[];
  /** What X granted, kept by the site: the tokens it issued (the newest is the current one). */
  tokens?: string[];
  refresh?: string[];
  liked?: string[];
  following?: string[];
  posted?: { id: string; text: string }[];
}

export const emptyX = (): XState => ({
  me: { id: '1000000000000000001', name: 'Test Person', username: 'testperson' },
  posts: [], bookmarks: [], folders: [], authCode: 'approved-by-him',
});

const PAGE_FIELDS = (post: XPost) => ({
  id: post.id,
  text: post.text,
  author_id: post.author.id,
  created_at: post.createdAt,
  edit_history_tweet_ids: [post.id],
  ...(post.link ? { entities: { urls: [{ start: post.text.length, end: post.text.length + 23, url: 'https://t.co/abcdefghij', expanded_url: post.link.url, display_url: post.link.url.replace(/^https?:\/\//, '').slice(0, 25), unwound_url: post.link.url, ...(post.link.title ? { title: post.link.title } : {}), ...(post.link.description ? { description: post.link.description } : {}) }] } } : {}),
  ...(post.media ? { attachments: { media_keys: [mediaKey(post)] } } : {}),
});
const mediaKey = (post: XPost) => `${post.media?.type === 'video' ? 13 : 3}_${post.id}`;
const MEDIA = (post: XPost) => post.media?.type === 'video'
  ? {
    media_key: mediaKey(post), type: 'video', preview_image_url: `https://pbs.twimg.com/ext_tw_video_thumb/${post.id}/pu/img/frame.jpg`,
    width: 1280, height: 720, duration_ms: post.media.durationMs ?? 60_000,
    variants: [
      { content_type: 'application/x-mpegURL', url: `https://video.twimg.com/ext_tw_video/${post.id}/pu/pl/playlist.m3u8` },
      { bit_rate: 2176000, content_type: 'video/mp4', url: `https://video.twimg.com/ext_tw_video/${post.id}/pu/vid/1280x720/clip.mp4` },
    ],
  }
  : { media_key: mediaKey(post), type: 'photo', url: `https://pbs.twimg.com/media/P${post.id}.jpg`, width: 1200, height: 800 };

/** The expansions a page of posts carries: their authors and media. */
function includes(posts: XPost[]) {
  const users = [...new Map(posts.map((p) => [p.author.id, p.author])).values()]
    .map((u) => ({ id: u.id, name: u.name, username: u.username, profile_image_url: `https://pbs.twimg.com/profile_images/${u.id}/avatar_normal.jpg` }));
  const media = posts.filter((p) => p.media).map(MEDIA);
  return { users, ...(media.length ? { media } : {}) };
}

/** X's pagination tokens are opaque; these say where the next page starts. */
const tokenFor = (offset: number) => `7140dibdnow9c7btw4${offset.toString(36).padStart(6, '0')}z`;
const offsetOf = (token: string | null) => {
  if (!token) return 0;
  const m = /^7140dibdnow9c7btw4([0-9a-z]{6})z$/.exec(token);
  return m ? parseInt(m[1], 36) : -1;
};

const problem = (status: number, title: string, detail: string, type = 'about:blank') =>
  ({ status, json: { title, type, status, detail } });
const UNAUTHORIZED = problem(401, 'Unauthorized', 'Unauthorized');

function bearer(request: SiteRequest, state: XState): boolean {
  const auth = String(request.headers.authorization ?? '');
  const token = /^Bearer (.+)$/.exec(auth)?.[1];
  return !!token && (state.tokens ?? []).includes(token);
}

let issued = 0;
const issue = (state: XState) => {
  issued += 1;
  const access = `results-access-${Date.now().toString(36)}-${issued}`;
  const refresh = `results-refresh-${Date.now().toString(36)}-${issued}`;
  state.tokens = [...(state.tokens ?? []), access];
  state.refresh = [...(state.refresh ?? []), refresh];
  return { token_type: 'bearer', expires_in: 7200, access_token: access, scope: 'bookmark.read tweet.read users.read offline.access', refresh_token: refresh };
};

const site: Site<XState> = {
  hosts: ['api.x.com', 'api.twitter.com'],
  empty: emptyX,
  answer(request, state) {
    const { method, path, query, form } = request;
    // A failure the world scripted for this path.
    let failing = state.failNext?.find((f) => f.times > 0 && new RegExp(f.path).test(path));
    if (failing?.after) {
      failing.after -= 1;
      failing = undefined;
    }
    if (failing && !failing.partial) {
      failing.times -= 1;
      const status = failing.status ?? 503;
      if (status === 429) return { status, json: { title: 'Too Many Requests', type: 'about:blank', status, detail: 'Too Many Requests' }, headers: { 'x-rate-limit-remaining': '0' } };
      if (status === 402) return problem(402, 'CreditsDepleted', 'Your enrolled account does not have any credits to fulfill this request.', 'https://api.twitter.com/2/problems/credits');
      return problem(status, 'Service Unavailable', 'Service Unavailable');
    }

    if (path === '/2/oauth2/token' && method === 'POST') {
      if (!/^Basic /.test(String(request.headers.authorization ?? ''))) return { status: 401, json: { error: 'unauthorized_client', error_description: 'Missing valid authorization header' } };
      if (form.grant_type === 'authorization_code') {
        if (form.code !== state.authCode || !form.code_verifier) return { status: 400, json: { error: 'invalid_request', error_description: 'Value passed for the authorization code was invalid.' } };
        return { json: issue(state) };
      }
      if (form.grant_type === 'refresh_token') {
        if (!(state.refresh ?? []).includes(form.refresh_token)) return { status: 400, json: { error: 'invalid_request', error_description: 'Value passed for the token was invalid.' } };
        return { json: issue(state) };
      }
      return { status: 400, json: { error: 'unsupported_grant_type' } };
    }

    if (!bearer(request, state)) return UNAUTHORIZED;
    const me = state.me;
    const byId = new Map(state.posts.map((p) => [p.id, p]));

    if (path === '/2/users/me' && method === 'GET') return { json: { data: { id: me.id, name: me.name, username: me.username } } };

    const own = new RegExp(`^/2/users/${me.id}/`);
    if (/^\/2\/users\/\d+\//.test(path) && !own.test(path)) return problem(403, 'Forbidden', 'You are not permitted to perform this action.');

    if (path === `/2/users/${me.id}/bookmarks` && method === 'GET') {
      const max = Number(query.get('max_results') ?? 100);
      if (!Number.isInteger(max) || max < 1 || max > 100) return problem(400, 'Invalid Request', 'The `max_results` query parameter value is not between 1 and 100', 'https://api.twitter.com/2/problems/invalid-request');
      const from = offsetOf(query.get('pagination_token'));
      if (from < 0) return problem(400, 'Invalid Request', 'The `pagination_token` query parameter value is invalid', 'https://api.twitter.com/2/problems/invalid-request');
      const ids = state.bookmarks.slice(from, from + max);
      const posts = ids.map((id) => byId.get(id)).filter((p): p is XPost => !!p);
      const next = from + max < state.bookmarks.length ? tokenFor(from + max) : undefined;
      // X's partial answer: posts it could not return (deleted, protected) are left out and named in `errors`.
      if (failing?.partial) {
        failing.times -= 1;
        const kept = posts.slice(0, Math.max(0, posts.length - 1));
        const lost = posts[posts.length - 1];
        return {
          json: {
            data: kept.map(PAGE_FIELDS), includes: includes(kept),
            errors: lost ? [{ value: lost.id, detail: `Could not find tweet with id: [${lost.id}].`, title: 'Not Found Error', resource_type: 'tweet', parameter: 'id', resource_id: lost.id, type: 'https://api.twitter.com/2/problems/resource-not-found' }] : [],
            meta: { result_count: kept.length, ...(next ? { next_token: next } : {}) },
          },
        };
      }
      return { json: { ...(posts.length ? { data: posts.map(PAGE_FIELDS), includes: includes(posts) } : {}), meta: { result_count: posts.length, ...(next ? { next_token: next } : {}) } } };
    }

    if (path === `/2/users/${me.id}/bookmarks/folders` && method === 'GET') {
      return { json: { data: state.folders.map((f) => ({ id: f.id, name: f.name })), meta: { result_count: state.folders.length } } };
    }
    const folder = new RegExp(`^/2/users/${me.id}/bookmarks/folders/(\\d+)$`).exec(path);
    if (folder && method === 'GET') {
      const found = state.folders.find((f) => f.id === folder[1]);
      if (!found) return problem(404, 'Not Found Error', `Could not find bookmark folder with id: [${folder[1]}].`, 'https://api.twitter.com/2/problems/resource-not-found');
      // X returns a folder's newest 20 posts and refuses pagination (a known bug the Journal works around).
      if (query.get('pagination_token')) return problem(400, 'Invalid Request', 'The `pagination_token` query parameter is not supported', 'https://api.twitter.com/2/problems/invalid-request');
      const ids = found.posts.filter((id) => state.bookmarks.includes(id)).slice(0, 20);
      return { json: { data: ids.map((id) => ({ id })), meta: { result_count: ids.length } } };
    }

    if (path === '/2/tweets' && method === 'GET') {
      const ids = (query.get('ids') ?? '').split(',').filter(Boolean);
      const posts = ids.map((id) => byId.get(id)).filter((p): p is XPost => !!p);
      const missing = ids.filter((id) => !byId.has(id));
      return {
        json: {
          ...(posts.length ? { data: posts.map((p) => ({ id: p.id, text: p.text, edit_history_tweet_ids: [p.id], ...(p.media ? { attachments: { media_keys: [mediaKey(p)] } } : {}) })), includes: includes(posts) } : {}),
          ...(missing.length ? { errors: missing.map((id) => ({ value: id, detail: `Could not find tweet with id: [${id}].`, title: 'Not Found Error', resource_type: 'tweet', parameter: 'ids', resource_id: id, type: 'https://api.twitter.com/2/problems/resource-not-found' })) } : {}),
        },
      };
    }

    // The account's writes, as X answers them.
    if (path === `/2/users/${me.id}/bookmarks` && method === 'POST') {
      const id = form.tweet_id;
      if (id && !state.bookmarks.includes(id)) state.bookmarks.unshift(id);
      return { json: { data: { bookmarked: true } } };
    }
    const unbookmark = new RegExp(`^/2/users/${me.id}/bookmarks/(\\d+)$`).exec(path);
    if (unbookmark && method === 'DELETE') {
      state.bookmarks = state.bookmarks.filter((id) => id !== unbookmark[1]);
      return { json: { data: { bookmarked: false } } };
    }
    if (path === `/2/users/${me.id}/likes` && method === 'POST') {
      state.liked = [...(state.liked ?? []), form.tweet_id];
      return { json: { data: { liked: true } } };
    }
    if (path === `/2/users/${me.id}/following` && method === 'POST') {
      state.following = [...(state.following ?? []), form.target_user_id];
      return { json: { data: { following: true, pending_follow: false } } };
    }
    if (path === '/2/tweets' && method === 'POST') {
      const id = String(BigInt('1900000000000000000') + BigInt((state.posted?.length ?? 0) + 1));
      state.posted = [...(state.posted ?? []), { id, text: form.text ?? '' }];
      return { status: 201, json: { data: { id, text: form.text ?? '', edit_history_tweet_ids: [id] } } };
    }
    if (method !== 'GET') return { json: { data: { done: true } } };
    return problem(404, 'Not Found Error', 'Sorry, that page does not exist.');
  },
};

export default site;
