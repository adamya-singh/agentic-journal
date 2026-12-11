// The fixed parts of an IMDb page compared between the fake and the real one (results/kit/parity.ts): the header, a
// title page's hero and its controls, a list page's frame and cards, and the search results.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  ['header', '#imdbHeader', true],
  ['logo', '#home_img_holder, #imdbHeader a[aria-label="Home"]', true],
  ['search box', '#suggestion-search', true],
  ['account menu', '[aria-label="Toggle account menu"]', true],
  ['h1', 'h1'],
  // a title page
  ['hero title', '[data-testid="hero__pageTitle"]'],
  ['hero meta', '[data-testid="hero__pageTitle"] ~ ul'],
  ['rating bar', '[data-testid="hero-rating-bar__aggregate-rating"]', true],
  ['your rating', '[data-testid="hero-rating-bar__user-rating"]', true],
  ['watchlist button', '[data-testid="tm-box-wl-button"]', true],
  ['watched button', '[data-testid^="watched-button-"]', true],
  ['genres', '[data-testid="genres"]'],
  ['plot', '[data-testid="plot"]'],
  // a list page (watch history, ratings, watchlist)
  ['list title', '[data-testid="list-page-title"], .ipc-title__text'],
  ['list total', '[data-testid="list-page-mc-total-items"]'],
  ['list author', '[data-testid="list-author-link"]'],
  ['list card', '.ipc-metadata-list-summary-item'],
  ['card title', '.ipc-metadata-list-summary-item h3'],
  // search results and episodes
  ['find results', '[data-testid="find-results-section-title"]'],
  ['episode card', 'article.episode-item-wrapper'],
];
