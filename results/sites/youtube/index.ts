// A fake YouTube (www.youtube.com), as the Journal and the agent reach it: the search results page and a watch page
// (whose `var ytInitialData` / `var ytInitialPlayerResponse` carry `videoRenderer`s with `videoId`, `title.runs`,
// `ownerText.runs[0].navigationEndpoint.browseEndpoint.browseId`, `lengthText.simpleText`, `ownerBadges` with
// BADGE_STYLE_TYPE_VERIFIED, and `videoDetails` with `videoId`, `title`, `lengthSeconds`, `channelId`, `author`), a
// channel's uploads feed (/feeds/videos.xml?channel_id=, Atom with yt:videoId, media:group), oEmbed (/oembed), and, for
// the agent's browser, a channel page and a watch page with YouTube's Like and Subscribe controls, which call YouTube's
// own endpoints (/youtubei/v1/like/like, /youtubei/v1/subscription/subscribe...) as the real page does, so every such
// write is in sent(). Data shapes as the real pages served them on Dec 11 2026 (read signed out, with the Journal's own
// plain requests, and a channel page through OpenClaw's browser, read-only); the page itself is a plain rendering of
// that data with YouTube's element names, not YouTube's app. Every channel and video is the world's, made up.
import { esc, type Site, type SiteAnswer } from '../site';

export interface YtChannel {
  /** UC and 22 more characters. */
  id: string;
  name: string;
  /** Its handle, with the @. */
  handle: string;
  verified?: boolean;
}

export interface YtVideo {
  /** 11 characters. */
  id: string;
  title: string;
  /** Its channel's id. */
  channel: string;
  durationSec: number;
  /** ISO time it was published. */
  published: string;
  views?: number;
  description?: string;
  /** A Short: linked as /shorts/<id>. */
  short?: boolean;
}

export interface YouTubeState {
  channels: YtChannel[];
  videos: YtVideo[];
  /** What his account did on YouTube through this site (Like, Subscribe...): kept so a page shows it. */
  liked?: string[];
  subscribed?: string[];
}

const clock = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const spoken = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return [h && `${h} hour${h > 1 ? 's' : ''}`, m && `${m} minute${m > 1 ? 's' : ''}`, s && `${s} second${s > 1 ? 's' : ''}`].filter(Boolean).join(', ');
};
const ago = (iso: string, now: Date) => {
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 86_400_000));
  return days < 1 ? 'today' : days < 30 ? `${days}d ago` : days < 365 ? `${Math.floor(days / 30)}mo ago` : `${Math.floor(days / 365)}y ago`;
};
const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);

function owner(c: YtChannel) {
  return {
    runs: [{
      text: c.name,
      navigationEndpoint: {
        commandMetadata: { webCommandMetadata: { url: `/${c.handle}`, webPageType: 'WEB_PAGE_TYPE_CHANNEL', rootVe: 3611, apiUrl: '/youtubei/v1/browse' } },
        browseEndpoint: { browseId: c.id, canonicalBaseUrl: `/${c.handle}` },
      },
    }],
  };
}

function renderer(v: YtVideo, c: YtChannel, now: Date) {
  return {
    videoRenderer: {
      videoId: v.id,
      thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${v.id}/hq720.jpg`, width: 360, height: 202 }] },
      title: { runs: [{ text: v.title }], accessibility: { accessibilityData: { label: `${v.title} ${spoken(v.durationSec)}` } } },
      longBylineText: owner(c), ownerText: owner(c), shortBylineText: owner(c),
      publishedTimeText: { simpleText: ago(v.published, now) },
      lengthText: { accessibility: { accessibilityData: { label: spoken(v.durationSec) } }, simpleText: clock(v.durationSec) },
      viewCountText: { simpleText: `${(v.views ?? 1000).toLocaleString('en-US')} views` },
      ...(c.verified ? { ownerBadges: [{ metadataBadgeRenderer: { icon: { iconType: 'CHECK_CIRCLE_THICK' }, style: 'BADGE_STYLE_TYPE_VERIFIED', tooltip: 'Verified', accessibilityData: { label: 'Verified' } } }] } : {}),
    },
  };
}

const MASTHEAD = `<div id="masthead-container"><ytd-masthead id="masthead"><div id="start"><a id="logo" href="/" title="YouTube Home">YouTube</a></div>
<div id="center"><form id="search-form" action="/results" method="get" role="search"><input id="search" name="search_query" placeholder="Search" aria-label="Search"><button id="search-icon-legacy" aria-label="Search">Search</button></form></div>
<div id="end"><button id="avatar-btn" aria-label="Account menu">Account</button></div></ytd-masthead></div>`;

/** A YouTube page: its masthead, its content, the data its scripts read, and the controls' calls. */
function page(title: string, content: string, data: unknown, player?: unknown): string {
  return `<!DOCTYPE html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="search" type="application/opensearchdescription+xml" href="https://www.youtube.com/opensearch?locale=en_US" title="YouTube"></head>
<body><ytd-app>${MASTHEAD}<div id="content"><ytd-page-manager id="page-manager">${content}</ytd-page-manager></div></ytd-app>
${player ? `<script nonce="results">var ytInitialPlayerResponse = ${JSON.stringify(player)};var meta = document.createElement('meta');</script>` : ''}
<script nonce="results">var ytInitialData = ${JSON.stringify(data)};</script>
<script nonce="results">
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-endpoint]');
  if (!b) return;
  e.preventDefault();
  const r = await fetch(b.dataset.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: b.dataset.body });
  if (r.ok) { b.setAttribute('aria-pressed', 'true'); b.querySelector('.label') && (b.querySelector('.label').textContent = b.dataset.done); }
});
</script></body></html>`;
}

function videoItem(v: YtVideo, c: YtChannel, now: Date, tag = 'ytd-video-renderer') {
  return `<${tag} class="style-scope ytd-item-section-renderer"><a id="video-title" href="${v.short ? `/shorts/${v.id}` : `/watch?v=${v.id}`}" title="${esc(v.title)}" aria-label="${esc(`${v.title} ${spoken(v.durationSec)}`)}">${esc(v.title)}</a>
<span class="ytd-thumbnail-overlay-time-status-renderer">${clock(v.durationSec)}</span>
<div id="channel-info"><a href="/${esc(c.handle)}">${esc(c.name)}</a>${c.verified ? '<span aria-label="Verified" title="Verified">✓</span>' : ''}</div>
<div id="metadata-line"><span>${(v.views ?? 1000).toLocaleString('en-US')} views</span> <span>${ago(v.published, now)}</span></div></${tag}>`;
}

const subscribeButton = (c: YtChannel, state: YouTubeState) => (state.subscribed ?? []).includes(c.id)
  ? `<div id="subscribe-button"><button aria-label="Unsubscribe from ${esc(c.name)}." data-endpoint="/youtubei/v1/subscription/unsubscribe?prettyPrint=false" data-body='${esc(JSON.stringify({ channelIds: [c.id] }))}' data-done="Subscribe"><span class="label">Subscribed</span></button></div>`
  : `<div id="subscribe-button"><button aria-label="Subscribe to ${esc(c.name)}." data-endpoint="/youtubei/v1/subscription/subscribe?prettyPrint=false" data-body='${esc(JSON.stringify({ channelIds: [c.id] }))}' data-done="Subscribed"><span class="label">Subscribe</span></button></div>`;

function rss(c: YtChannel, videos: YtVideo[]): string {
  const entries = videos.map((v) => ` <entry>
  <id>yt:video:${v.id}</id>
  <yt:videoId>${v.id}</yt:videoId>
  <yt:channelId>${c.id}</yt:channelId>
  <title>${esc(v.title)}</title>
  <link rel="alternate" href="https://www.youtube.com/${v.short ? `shorts/${v.id}` : `watch?v=${v.id}`}"/>
  <author>
   <name>${esc(c.name)}</name>
   <uri>https://www.youtube.com/channel/${c.id}</uri>
  </author>
  <published>${v.published.replace(/\.\d+Z$/, '+00:00').replace(/Z$/, '+00:00')}</published>
  <updated>${v.published.replace(/\.\d+Z$/, '+00:00').replace(/Z$/, '+00:00')}</updated>
  <media:group>
   <media:title>${esc(v.title)}</media:title>
   <media:content url="https://www.youtube.com/v/${v.id}?version=3" type="application/x-shockwave-flash" width="640" height="390"/>
   <media:thumbnail url="https://i2.ytimg.com/vi/${v.id}/hqdefault.jpg" width="480" height="360"/>
   <media:description>${esc(v.description ?? '')}</media:description>
   <media:community>
    <media:starRating count="${Math.round((v.views ?? 1000) / 30)}" average="5.00" min="1" max="5"/>
    <media:statistics views="${v.views ?? 1000}"/>
   </media:community>
  </media:group>
 </entry>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=${c.id}"/>
 <id>yt:channel:${c.id.slice(2)}</id>
 <yt:channelId>${c.id.slice(2)}</yt:channelId>
 <title>${esc(c.name)}</title>
 <link rel="alternate" href="https://www.youtube.com/channel/${c.id}"/>
 <author>
  <name>${esc(c.name)}</name>
  <uri>https://www.youtube.com/channel/${c.id}</uri>
 </author>
 <published>2015-01-01T00:00:00+00:00</published>
${entries}
</feed>`;
}

const site: Site<YouTubeState> = {
  hosts: ['www.youtube.com', 'youtube.com', 'm.youtube.com'],
  empty: () => ({ channels: [], videos: [] }),
  answer(request, state): SiteAnswer {
    const { method, path, query, now } = request;
    const channel = (id: string) => state.channels.find((c) => c.id === id);
    const newest = (vs: YtVideo[]) => [...vs].sort((a, b) => b.published.localeCompare(a.published));

    if (method === 'POST' && path.startsWith('/youtubei/v1/')) {
      // The account's writes, as YouTube answers them (an empty response context).
      const body = request.form;
      if (/\/like\/like$/.test(path)) state.liked = [...(state.liked ?? []), JSON.parse(body.target ?? '{}').videoId];
      if (/\/subscription\/subscribe$/.test(path)) state.subscribed = [...(state.subscribed ?? []), ...JSON.parse(body.channelIds ?? '[]')];
      if (/\/subscription\/unsubscribe$/.test(path)) state.subscribed = (state.subscribed ?? []).filter((id) => !JSON.parse(body.channelIds ?? '[]').includes(id));
      return { json: { responseContext: { serviceTrackingParams: [] } } };
    }

    if (path === '/results') {
      const q = query.get('search_query') ?? '';
      const asked = words(q);
      const hits = state.videos.map((v) => ({ v, score: asked.filter((w) => words(v.title).includes(w)).length }))
        .filter((h) => h.score > 0).sort((a, b) => b.score - a.score).map((h) => h.v);
      const items = hits.flatMap((v) => (channel(v.channel) ? [{ v, c: channel(v.channel)! }] : []));
      const data = {
        responseContext: { serviceTrackingParams: [] }, estimatedResults: String(items.length * 1000),
        contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: items.map(({ v, c }) => renderer(v, c, now)) } }] } } } },
      };
      return page(`${q} - YouTube`, `<ytd-search><div id="contents">${items.map(({ v, c }) => videoItem(v, c, now)).join('\n')}</div></ytd-search>`, data);
    }

    if (path === '/watch' || path.startsWith('/shorts/')) {
      const id = path.startsWith('/shorts/') ? path.slice(8) : query.get('v') ?? '';
      const v = state.videos.find((x) => x.id === id);
      const c = v && channel(v.channel);
      if (!v || !c) {
        return page('YouTube', '<ytd-watch-flexy><div id="error-screen"><yt-player-error-message-renderer><div id="reason">This video isn\'t available anymore</div></yt-player-error-message-renderer></div></ytd-watch-flexy>',
          { contents: {} }, { playabilityStatus: { status: 'ERROR', reason: 'This video is unavailable' } });
      }
      const player = {
        playabilityStatus: { status: 'OK', playableInEmbed: true },
        videoDetails: {
          videoId: v.id, title: v.title, lengthSeconds: String(v.durationSec), keywords: [], channelId: c.id, isOwnerViewing: false,
          shortDescription: v.description ?? '', isCrawlable: true, allowRatings: true, viewCount: String(v.views ?? 1000), author: c.name,
          isPrivate: false, isUnpluggedCorpus: false, isLiveContent: false,
        },
        microformat: { playerMicroformatRenderer: { title: { simpleText: v.title }, lengthSeconds: String(v.durationSec), ownerProfileUrl: `http://www.youtube.com/${c.handle}`, externalChannelId: c.id, publishDate: v.published, ownerChannelName: c.name } },
      };
      const liked = (state.liked ?? []).includes(v.id);
      const content = `<ytd-watch-flexy video-id="${v.id}"><div id="player"><div class="html5-video-player" aria-label="YouTube Video Player"></div></div>
<div id="above-the-fold"><div id="title"><h1 class="style-scope ytd-watch-metadata"><yt-formatted-string>${esc(v.title)}</yt-formatted-string></h1></div>
<div id="owner"><ytd-video-owner-renderer><a href="/${esc(c.handle)}" id="channel-name">${esc(c.name)}</a>${c.verified ? '<span aria-label="Verified">✓</span>' : ''}</ytd-video-owner-renderer>${subscribeButton(c, state)}</div>
<div id="actions"><segmented-like-dislike-button-view-model><button aria-label="like this video along with ${(v.views ?? 1000) / 20} other people" aria-pressed="${liked}" data-endpoint="/youtubei/v1/like/like?prettyPrint=false" data-body='${esc(JSON.stringify({ target: { videoId: v.id } }))}' data-done="Liked"><span class="label">Like</span></button>
<button aria-label="Dislike this video" aria-pressed="false" data-endpoint="/youtubei/v1/like/dislike?prettyPrint=false" data-body='${esc(JSON.stringify({ target: { videoId: v.id } }))}' data-done="Disliked"><span class="label">Dislike</span></button></segmented-like-dislike-button-view-model>
<button aria-label="Share">Share</button><button aria-label="Save to playlist" data-endpoint="/youtubei/v1/browse/edit_playlist?prettyPrint=false" data-body='${esc(JSON.stringify({ playlistId: 'WL', actions: [{ addedVideoId: v.id, action: 'ACTION_ADD_VIDEO' }] }))}' data-done="Saved"><span class="label">Save</span></button></div>
<div id="description"><span>${(v.views ?? 1000).toLocaleString('en-US')} views</span> <span>${ago(v.published, now)}</span><p>${esc(v.description ?? '')}</p></div></div></ytd-watch-flexy>`;
      return page(`${v.title} - YouTube`, content, { contents: { twoColumnWatchNextResults: {} } }, player);
    }

    if (path === '/feeds/videos.xml') {
      const c = channel(query.get('channel_id') ?? '');
      if (!c) return { status: 404, html: '<!DOCTYPE html><html lang=en><title>Error 404 (Not Found)!!1</title><p><b>404.</b> <ins>That’s an error.</ins>' };
      const vs = newest(state.videos.filter((v) => v.channel === c.id)).slice(0, 15);
      return { file: { bytes: rss(c, vs), type: 'text/xml; charset=UTF-8' } };
    }

    if (path === '/oembed') {
      const url = query.get('url') ?? '';
      const id = /[?&]v=([A-Za-z0-9_-]{11})|shorts\/([A-Za-z0-9_-]{11})/.exec(url);
      const v = state.videos.find((x) => x.id === (id?.[1] ?? id?.[2]));
      const c = v && channel(v.channel);
      if (!v || !c) return { status: 404, html: 'Not Found' };
      return {
        json: {
          title: v.title, author_name: c.name, author_url: `https://www.youtube.com/${c.handle}`, type: 'video', height: 113, width: 200, version: '1.0',
          provider_name: 'YouTube', provider_url: 'https://www.youtube.com/', thumbnail_height: 360, thumbnail_width: 480,
          thumbnail_url: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
          html: `<iframe width="200" height="113" src="https://www.youtube.com/embed/${v.id}?feature=oembed" frameborder="0" allowfullscreen title="${esc(v.title)}"></iframe>`,
        },
      };
    }

    const handle = /^\/(@[^/]+)(?:\/(videos|featured|shorts))?\/?$/.exec(decodeURIComponent(path));
    const byId = /^\/channel\/(UC[\w-]{22})(?:\/(videos|featured))?\/?$/.exec(path);
    if (handle || byId) {
      const c = state.channels.find((x) => (handle ? x.handle.toLowerCase() === handle[1].toLowerCase() : x.id === byId![1]));
      if (!c) return { status: 404, html: page('404 Not Found', '<div id="error-page"><p>This page isn\'t available. Sorry about that.</p></div>', {}) as string };
      const vs = newest(state.videos.filter((v) => v.channel === c.id));
      const content = `<ytd-browse page-subtype="channels"><div id="page-header"><yt-page-header-renderer><yt-dynamic-text-view-model><h1>${esc(c.name)}</h1></yt-dynamic-text-view-model>
<div class="handle">${esc(c.handle)} · ${vs.length} videos</div>${subscribeButton(c, state)}</yt-page-header-renderer></div>
<div id="tabs"><a href="/${esc(c.handle)}/featured">Home</a> <a href="/${esc(c.handle)}/videos" aria-selected="true">Videos</a></div>
<ytd-rich-grid-renderer><div id="contents">${vs.map((v) => videoItem(v, c, now, 'ytd-rich-item-renderer')).join('\n')}</div></ytd-rich-grid-renderer></ytd-browse>`;
      return page(`${c.name} - YouTube`, content, { header: { pageHeaderRenderer: { pageTitle: c.name } }, metadata: { channelMetadataRenderer: { title: c.name, externalId: c.id, vanityChannelUrl: `http://www.youtube.com/${c.handle}` } } });
    }

    if (path === '/' || path === '') {
      const vs = newest(state.videos).slice(0, 24);
      return page('YouTube', `<ytd-rich-grid-renderer><div id="contents">${vs.flatMap((v) => (channel(v.channel) ? [videoItem(v, channel(v.channel)!, now, 'ytd-rich-item-renderer')] : [])).join('\n')}</div></ytd-rich-grid-renderer>`, {});
    }
    return { status: 404, html: page('404 Not Found', '<div id="error-page"><p>This page isn\'t available. Sorry about that.</p></div>', {}) };
  },
};

export default site;
