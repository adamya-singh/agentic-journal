// The fixed parts of a ResidentPortal page compared between the fake and the real one (results/kit/parity.ts): the
// two sign-in pages' frames, fields and buttons, and the signed-in pages' side menu, header, tabs, request cards,
// request details and the new-request form.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  // the portal's sign-in (www.residentportal.com/rp-app/)
  ['portal logo', '.logo-div', true],
  ['portal card', '.right-content .login-form', true],
  ['portal title', '.login-form .title-bar', true],
  ['portal email', '.login-form input[name=email]', true],
  ['portal password', '.login-form input[name=password]', true],
  ['log in', '.login-form .primary-btn', true],
  ['passcode', '.login-form .secondary-btn', true],
  ['portal links', '.login-form .text-link-div', true],
  // a property's sign-in (<property>/auth)
  ['banner', 'header', true],
  ['auth title', 'main h2', true],
  ['auth email', 'main #username', true],
  ['continue', 'main form button[type=submit]', true],
  ['footer', 'main footer', true],
  // the signed-in pages
  ['side menu', 'aside', true],
  ['unit', 'aside p', true],
  ['menu home', 'aside a[href="/app/home"]', true],
  ['menu apartment', 'aside a[href="/app/apartment"]', true],
  ['menu logout', 'aside a[href="/auth"]', true],
  ['page header', 'main > section > header', true],
  ['page title', 'main > section > header h1', true],
  ['content', '#rp-page-content'],
  ['quick link', 'main a[href="/app/apartment/maintenance-add-request"]', true],
  ['apartment tile', 'main a[href="/app/apartment/maintenance"]', true],
  ['content title', '#rp-page-content h1', true],
  ['tab open', '#rp-page-content a[href="/app/apartment/maintenance"]', true],
  ['tab past', '#rp-page-content a[href="/app/apartment/maintenance/past-requests"]', true],
  ['empty list', '#rp-page-content .empty-result'],
  ['card', '#rp-page-content section ul > li', true],
  ['card title', '#rp-page-content section ul > li h4', true],
  ['details title', '#rp-page-content h2'],
  ['required box', 'form [role=alert]'],
  ['contact', 'form button[aria-label="Contact Preference"]', true],
  ['animal', 'form [role=switch]', true],
  ['entry note', 'form input[name=entry_notes]', true],
  ['location', 'form button[aria-label="Where is the issue located?"]', true],
  ['priority', 'form button[aria-label="What is the priority?"]', true],
  ['description', 'form textarea[name=problem_description]', true],
  ['save', 'form button[type=submit]', true],
];
