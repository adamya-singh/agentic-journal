// The fixed parts of the Hypothesis pages compared between the fake and the real one (results/kit/parity.ts): the
// Canvas assignment page that launches the tool, the reading (PDF.js viewer, its toolbar, the floating adder, the
// sidebar's frame) and the sidebar itself (top bar, tabs, cards, the editor). A frame's kinds are read in that frame.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  // the Canvas assignment page
  ['canvas header', '#header', true],
  ['canvas title', '#content h1, h1.title'],
  ['load button', 'form button[type=submit], #tool_form button', true],
  // the reading
  ['pdf toolbar', '#toolbarContainer, .toolbar', true],
  ['pdf page', '.page'],
  ['text layer', '.textLayer'],
  ['sidebar toggle', 'button[aria-label="Annotation sidebar"]', true],
  // the sidebar
  ['top bar', '[data-testid="top-bar-content"], header', true],
  ['group', '[data-testid="top-bar-content"] > span', true],
  ['tab', '[role=tab]', true],
  ['card', 'article'],
  ['card author', 'article h3'],
  ['quote', 'article blockquote'],
  ['card text', '[data-testid="markdown-text"]'],
  ['replies toggle', 'article button[aria-expanded]', true], // (the first is an excerpt's More link)
  ['editor', 'article textarea'],
  ['post', '[data-testid="publish-control-button"]', true],
];
