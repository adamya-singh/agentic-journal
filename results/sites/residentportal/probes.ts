// The fixed parts of a ResidentPortal page compared between the fake and the real one (results/kit/parity.ts): the
// two sign-in pages' frames, fields and buttons.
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
];
