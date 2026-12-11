// The fixed parts of a job source page compared between the fake and the real one (results/kit/parity.ts): GitHub's
// header, repository bar and README box; YC's list; Work at a Startup's header, filters and rows; Jobright's header.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  // GitHub
  ['gh header', 'header.HeaderMktg, header[role=banner], .AppHeader', true],
  ['gh repo title', '#repository-container-header strong a, [itemprop=name] a', true],
  ['gh readme', 'article.markdown-body'],
  ['gh h1', 'article.markdown-body h1, article.markdown-body h2'],
  ['gh table', 'article.markdown-body table'],
  ['gh cell', 'article.markdown-body table td'],
  // ycombinator.com
  ['yc h1', 'main h1, h1'],
  ['yc role', 'ul.space-y-2 > li'],
  ['yc apply', 'ul.space-y-2 > li a.ycdc-btn', true],
  // Work at a Startup
  ['waas filters', 'aside, [aria-label="Company filters"]', true],
  ['waas tabs', '[role=tablist]', true],
  ['waas row', 'div.group.relative'],
  ['waas view', 'a.company-action', true],
  ['waas h1', 'article h1'],
  ['waas facts', 'article dl'],
  // Jobright
  ['jr sign in', 'button.index_sign-in-button__ldGrw', true],
  ['jr hero', 'main h1', true],
];
