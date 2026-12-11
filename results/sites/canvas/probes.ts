// The fixed parts of a Canvas page compared between the fake and the real one (results/kit/parity.ts): the global
// navigation, the breadcrumbs bar, the course menu, the content area, headings and buttons.
import type { Probe } from '../pack/probes';

export const PROBES: Probe[] = [
  ['body', 'body'],
  ['global nav', '#header', true],
  ['logo', '.ic-app-header__logomark', true],
  ['nav item', '#global_nav_dashboard_link', true],
  ['nav label', '#global_nav_dashboard_link .menu-item__text', true],
  ['crumbs bar', '.ic-app-nav-toggle-and-crumbs', true],
  ['crumb link', '#breadcrumbs a', true],
  ['menu toggle', '#courseMenuToggle', true],
  ['course menu', '#left-side'],
  ['menu link', '#section-tabs a', true],
  ['menu active', '#section-tabs a.active', true],
  ['content', '#content'],
  ['h1', '#content h1:not(.screenreader-only)'],
  ['h2', '#content h2'],
  ['primary button', '#content .btn-primary, #content .Button--primary', true],
  ['button', '#content .btn, #content .Button', true],
  ['right side', '#right-side'],
  ['footer', 'footer'],
];
