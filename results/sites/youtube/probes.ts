// The fixed parts of a youtube.com page compared between the fake and the real one (results/kit/parity.ts): the
// masthead, a channel's header and its Subscribe button, a video grid.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  ['masthead', '#masthead-container', true],
  ['logo', '#logo', true],
  ['search box', 'input[name="search_query"]', true],
  ['channel name', 'yt-dynamic-text-view-model h1, #channel-name'],
  ['subscribe', '#subscribe-button button, yt-subscribe-button-view-model button', true],
  ['video', 'ytd-rich-item-renderer, ytd-video-renderer'],
  ['video title', '#video-title'],
];
