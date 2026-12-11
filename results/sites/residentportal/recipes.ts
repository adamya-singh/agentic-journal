// How the fake ResidentPortal's templates are cut from the real pages (results/sites/pack/build.ts runs these inside
// each captured page, scripts stripped, nothing reachable). Only the two sign-in pages were seen (Dec 10 2026: his
// session had ended): the portal's own (www.residentportal.com/rp-app/) and his property's (<property>/auth). The
// property's logo is never kept: its place shows the fake property's name. This file holds selectors and slot names
// only; the markup stays in the private pack. The fake fills the slots (./index.ts).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
/** What no page of the fake keeps: frames, trackers, the page's preloads, the captcha. */
window.rpClean = () => {
  drop('noscript, iframe, link[rel=preload], link[rel=prefetch], link[rel=modulepreload], link[rel=manifest], .grecaptcha-badge, apple-pay-modal, base');
  scrub();
};
/** Angular's own attributes, of no use without its scripts. */
window.rpPlain = () => {
  $$('*').forEach((e) => { for (const a of [...e.attributes]) if (a.name.startsWith('ng-')) e.removeAttribute(a.name); });
};
`;

const kinds: Recipes['kinds'] = {
  // The portal's sign-in: Email, Password (Show), Log In, One-Time Passcode. The hidden steps (property choice,
  // registration, new password) are left out: the fake has none of them.
  'rp-app': {
    cut: String.raw`
      rpClean();
      drop('.full-screen-loader, .selection-form, .right-content > .login-form.ng-hide, .right-content > .ng-hide');
      const form = $('.login-form');
      const err = $('.login-error', form);
      if (err) { err.id = 'results-login-error'; err.textContent = S('error'); err.classList.remove('ng-hide'); when(err, 'error'); }
      rpPlain();
      const email = $('input[name=email]', form); if (email) email.setAttribute('value', S('email'));
      $('.primary-btn', form).id = 'results-log-in';
      $('.secondary-btn', form).id = 'results-otp';
      return finish(rules);
    `,
  },
  // A property's sign-in: its banner, "User Login", Email, Continue.
  auth: {
    cut: String.raw`
      rpClean();
      const logo = $('header img');
      if (logo) logo.replaceWith(node('<div class="results-property" role="img" aria-label="' + S('property') + '">' + S('property') + '</div>'));
      const form = $('main form'); form.id = 'results-login'; form.setAttribute('method', 'post'); form.setAttribute('action', '/auth');
      const err = node('<p class="results-login-error" role="alert">' + S('error') + '</p>'); $('.form-field', form).before(err); when(err, 'error');
      $('#username', form).setAttribute('value', S('email'));
      return finish(rules);
    `,
  },
};

/** His email, unit, property and ids, wherever the captures show them. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  for (const kind of fs.readdirSync(captures)) {
    const file = path.join(captures, kind, 'content.html');
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf-8');
    for (const m of html.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) if (!/entrata|residentportal|example|sentry|w3\.org/.test(m[0])) words.add(m[0]);
    for (const m of html.matchAll(/https?:\/\/([a-z0-9-]+)\.residentportal\.com/g)) if (!/^(www|rpcdn|api|static|cdn)$/.test(m[1])) words.add(m[1]);
    for (const m of html.matchAll(/medialibrarycfo\.entrata\.com\/[^"' )]+/g)) words.add(m[0]);
    for (const m of html.matchAll(/\b\d{4}-[A-Z]\d\b/g)) words.add(m[0]);
  }
  // His unit and his property, even where a page did not show them: written once into a file beside the captures
  // (never into the repo), one word a line.
  const extra = path.join(captures, 'private-words.txt');
  if (fs.existsSync(extra)) for (const w of fs.readFileSync(extra, 'utf-8').split('\n').map((x) => x.trim()).filter(Boolean)) words.add(w);
  return [...words].filter((w) => w.length >= 4);
}

const recipes: Recipes = {
  swaps: () => [],
  assetHosts: {
    // The portal's own stylesheets and pictures, never a property's (medialibrarycfo.entrata.com).
    'www.residentportal.com': /^\/(rp-app\/styles|images)\//,
    'fonts.googleapis.com': /^\/css2?$/,
    'fonts.gstatic.com': /^\/s\//,
    'rpcdn.residentportal.com': /^\/favicon/,
  },
  kinds,
  prelude,
  privateWords,
};

export default recipes;
