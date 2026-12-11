// The fixed parts of a Simplify page compared between the fake and the real one (results/kit/parity.ts): the top bar,
// the Documents page's tools and resume tiles, the profile's heading and cards, and the tracker's board.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  ['top bar', 'header', true],
  ['logo', 'header a[aria-label=Dashboard]', true],
  ['primary nav', 'nav[aria-label=Primary]', true],
  ['nav documents', 'nav[aria-label=Primary] a[href="/documents"]', true],
  // Documents
  ['search', 'form[role=search]', true],
  ['categories', '[role=tablist][aria-label="Document categories"]', true],
  ['add', 'button[aria-label=Add]', true],
  ['options', 'button[aria-label="Document options"]', true],
  ['resume list', '[aria-label=Resumes]'],
  ['new resume tile', '[aria-label=Resumes] a[href]', true],
  ['resume actions', 'button[aria-label="Open resume actions"]', true],
  // the profile
  ['profile name', 'h1', true],
  ['recruiters box', 'input[type=checkbox]', true],
  // the tracker
  ['tracker sections', '[role=tablist][aria-label="Application sections"]', true],
  ['add application', 'button[aria-label="Add Application"]', true],
  ['tracker search', '[aria-label="Application tools"] [role=search], [aria-label="Application tools"] input[type=search]', true],
  ['column', '[role=region]', true],
  ['column title', '[role=region] h2', true],
];
