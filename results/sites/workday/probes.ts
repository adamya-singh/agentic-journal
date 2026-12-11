// The fixed parts of a Workday page compared between the fake and the real one (results/kit/parity.ts): the header,
// the posting's title, Apply and facts, the list's rows, and the application's frame and account step.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  ['header', '[data-automation-id=header]', true],
  ['header title', '[data-automation-id=headerTitle]'],
  ['nav home', '[data-automation-id="navigationItem-Home"]', true],
  ['sign in', '[data-automation-id=utilityButtonSignIn]'],
  // the list
  ['jobs found', '[data-automation-id=jobFoundText]', true],
  ['job row title', '[data-automation-id=jobTitle]'],
  ['search box', '[data-automation-id=keywordSearchInput]', true],
  // a posting
  ['posting title', '[data-automation-id=jobPostingHeader]'],
  ['apply', '[data-automation-id=adventureButton]', true],
  ['facts', '[data-automation-id=jobDetailsMetadata]'],
  ['description', '[data-automation-id=jobPostingDescription]'],
  // the application's frame and its account step
  ['back to posting', '[data-automation-id=backToJobPosting]', true],
  ['job title', '[data-automation-id=jobTitleHeading]'],
  ['progress', '[data-automation-id=progressBar]', true],
  ['sign-in title', '#authViewTitle', true],
  ['google', '[data-automation-id=GoogleSignInButton]', true],
  ['with email', '[data-automation-id=SignInWithEmailButton]', true],
];
