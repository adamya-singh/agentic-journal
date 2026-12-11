// The fixed parts of an x.com page compared between the fake and the real one (results/kit/parity.ts): the side
// navigation, the main column's header, a post and its action bar.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  ['side nav', 'header[role="banner"]', true],
  ['primary column', '[data-testid="primaryColumn"]'],
  ['column header', '[data-testid="primaryColumn"] h2', true],
  ['post', 'article[data-testid="tweet"]'],
  ['post text', '[data-testid="tweetText"]'],
  ['author', '[data-testid="User-Name"]'],
  ['reply', '[data-testid="reply"]', true],
  ['like', '[data-testid="like"], [data-testid="unlike"]', true],
  ['bookmark', '[data-testid="bookmark"], [data-testid="removeBookmark"]', true],
];
