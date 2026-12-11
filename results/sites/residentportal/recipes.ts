// How the fake ResidentPortal's templates are cut from the real pages (results/sites/pack/build.ts runs these inside
// each captured page, scripts stripped, nothing reachable): the two sign-in pages (the portal's own,
// www.residentportal.com/rp-app/, and a property's, <property>/auth), and a property's signed-in pages (read Dec 11
// 2026): Home, My Apartment, Maintenance's Open Requests and Past Requests (request cards), a request's details and the
// new-request form (and its open listbox, for the classes an open one wears). Every page's side menu shows the unit
// and the property's logo; the logo is never kept (its place shows the fake property's name), and neither is any
// picture of the property's. This file holds selectors and slot names only; the markup stays in the private pack. The
// fake fills the slots (./index.ts, ./skin.ts).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
/** What no page of the fake keeps: frames, trackers, the page's preloads, the captcha. */
window.rpClean = () => {
  drop('noscript, iframe, link[rel=preload], link[rel=prefetch], link[rel=modulepreload], link[rel=manifest], .grecaptcha-badge, apple-pay-modal, base, meta[property^="og:"]');
  drop('img[src*="medialibrary"]:not([alt="Banner Advertisement"])');
  scrub();
};
/** Angular's own attributes, of no use without its scripts. */
window.rpPlain = () => {
  $$('*').forEach((e) => { for (const a of [...e.attributes]) if (a.name.startsWith('ng-')) e.removeAttribute(a.name); });
};
/** The rules scripts inserted, without the property's pictures (its logo is a background). */
window.rpRules = (rules) => (rules || '').replace(/url\((["']?)https?:\/\/medialibrary[^)]*\)/g, 'none');
/** A signed-in page's frame: the unit and the property in the side menu, the hidden lease number, the page's title. */
window.rpFrame = () => {
  const unit = $('aside p');
  if (unit) {
    const logo = unit.parentElement && unit.parentElement.previousElementSibling;
    if (logo) { logo.innerHTML = '<span class="results-property-logo">' + S('property') + '</span>'; logo.setAttribute('data-results', 'logo'); }
    unit.textContent = S('unit');
  }
  textSlot(document.body, /Lease #\s*\d+/, 'lease');
  document.title = S('property');
};
/** Every request of the list as a card (the cards of a list page): one card kept, its parts slots. */
window.rpCards = () => {
  const ul = $('#rp-page-content li header h4').closest('ul');
  const cards = $$(':scope > li:not([aria-hidden])', ul);
  const card = each(cards, 'requests');
  text($('header h4', card), 'location');
  const button = $('header button', card); button.setAttribute('data-results-href', S('href')); button.setAttribute('type', 'button');
  const ems = $$('em', card);
  ems[0].innerHTML = 'Request ' + S('number') + '<span class="' + ($('span', ems[0]) || {}).className + '"> | ' + S('images') + '</span>';
  const issue = $$(':scope > div > span', card).find((s) => /Issue:/.test(s.textContent)) || $$('span', card).find((s) => /^Issue:/.test(s.textContent));
  issue.textContent = 'Issue: ' + S('issue');
  ems[1].textContent = 'Submitted: ' + S('submitted');
  const tech = $$('span', card).filter((s) => !s.children.length && s.textContent.trim() && !/Issue:|Assigned Technician/.test(s.textContent)).pop();
  if (tech) tech.textContent = S('technician');
  return ul;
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
  // Home: the balance card, the Quick Links (Request Maintenance first), the cookie bar. The property's banner picture goes.
  home: {
    cut: String.raw`
      rpClean(); rpFrame();
      // The property's banner picture: a plain banner of its size with the property's name.
      $$('img[alt="Banner Advertisement"]').forEach((i) => {
        const r = i.getBoundingClientRect();
        i.replaceWith(node('<div class="results-banner" role="img" aria-label="Banner Advertisement" style="height:' + Math.round(r.height || 84) + 'px">' + S('property') + '</div>'));
      });
      return finish(rpRules(rules));
    `,
  },
  // My Apartment: its tiles (Documents, Maintenance, ...).
  apartment: { cut: String.raw`rpClean(); rpFrame(); return finish(rpRules(rules));` },
  // Maintenance, Open Requests: the tabs, then the cards or the empty line (the fake puts in the list).
  maintenance: {
    cut: String.raw`
      rpClean(); rpFrame();
      const empty = $('#rp-page-content .empty-result');
      empty.parentElement.innerHTML = H('list');
      return finish(rpRules(rules));
    `,
  },
  'past-requests': {
    cut: String.raw`
      rpClean(); rpFrame();
      const ul = $('#rp-page-content li header h4').closest('ul');
      ul.replaceWith(document.createComment('results-list'));
      const html = finish(rpRules(rules));
      return html.replace('<!--results-list-->', '{{{list}}}');
    `,
  },
  // The request cards (from Past Requests) and the empty line (from Open Requests), put in by the fake.
  'request-cards': { from: 'past-requests', cut: String.raw`rpClean(); return fragment(rpCards());` },
  'list-empty': { from: 'maintenance', cut: String.raw`rpClean(); const e = $('#rp-page-content .empty-result'); text($('p', e), 'empty'); return fragment(e);` },
  // A request's details: label and value rows, half width or whole (the description has a style of its own).
  request: {
    cut: String.raw`
      rpClean(); rpFrame();
      const back = $('main > section > header a[href]'); if (back) back.setAttribute('href', S('back'));
      const rows = $$('#rp-page-content section > div').filter((d) => d.children.length === 2 && d.children[0].tagName === 'LABEL');
      const named = (n) => rows.find((r) => $('label', r).textContent.trim() === n);
      const desc = named('Description'), half = named('Issue Location'), full = named('Contact Name');
      rows.filter((r) => ![desc, half, full].includes(r)).forEach((r) => r.remove());
      for (const r of [half, full, desc]) { text($('label', r), 'label'); text($('span', r), 'value'); }
      half.after(full); full.after(desc);
      when(half, 'half'); when(full, 'full'); when(desc, 'desc');
      wrap(half.previousSibling, '#each facts', '/each', desc.nextSibling);
      return finish(rpRules(rules));
    `,
  },
  // The new-request form. Its listboxes keep their option's look (one option, repeated); the fake's script opens them,
  // fills the dependent ones, and keeps the values in hidden fields of the real names, so the form posts as it is.
  add: {
    cut: String.raw`
      rpClean(); rpFrame();
      const form = $('#rp-page-content form');
      form.id = 'results-add'; form.setAttribute('method', 'post'); form.setAttribute('enctype', 'multipart/form-data'); form.setAttribute('action', S('action'));
      form.removeAttribute('novalidate'); form.setAttribute('novalidate', '');
      const alert = $('[role=alert]', form); if (alert) alert.id = 'results-required';
      const boxes = [['Contact Preference', 'contact', 'respond_request_type_id'], ['Where is the issue located?', 'location', 'location_id'],
        ['What is the problem category?', 'category', 'category_id'], ['What is the problem ?', 'problem', 'problem_id'], ['What is the priority?', 'priority', 'priority_id']];
      for (const [label, key, name] of boxes) {
        const b = $('button[aria-label="' + label + '"]', form);
        b.textContent = S(key + '.shown');
        b.setAttribute('data-results-box', key);
        const ul = b.parentElement.querySelector('ul[role=listbox]');
        const lis = $$('li[role=option]', ul);
        const blank = lis.find((li) => li.getAttribute('value') === '');
        const model = lis.find((li) => li.getAttribute('value') !== '') || blank.cloneNode(true);
        if (!model.parentElement) ul.append(model);
        lis.filter((x) => x !== blank && x !== model).forEach((x) => x.remove());
        model.textContent = S('label'); model.setAttribute('value', S('label')); model.setAttribute('aria-selected', S('selected')); model.id = 'list-option-' + S('n');
        model.className = model.className.replace(/list-option-\d+/, 'list-option-' + S('n'));
        each([model], key + '.options');
        if (blank) { when(blank, key + '.blank'); blank.setAttribute('aria-selected', S(key + '.blankSelected')); }
        const hidden = document.createElement('input'); hidden.type = 'hidden'; hidden.name = name; hidden.setAttribute('value', S(key + '.value'));
        ul.after(hidden);
      }
      const sw = $('[role=switch]', form);
      sw.setAttribute('aria-checked', S('pets.checked')); sw.setAttribute('value', S('pets.value')); sw.id = 'results-pets';
      text($('span', sw), 'pets.text');
      const petsIn = $('input[type=hidden]', sw); petsIn.setAttribute('value', S('pets.value')); petsIn.id = 'results-pets-value';
      const note = $('input[name=entry_notes]', form); note.setAttribute('value', S('entryNote')); note.id = 'results-entry-note';
      const desc = $('textarea[name=problem_description]', form); desc.textContent = S('description'); desc.id = 'results-description';
      const file = $('input[type=file]', form); file.id = 'results-photos';
      const save = $$('button[type=submit]', form);
      save[0].setAttribute('name', 'action'); save[0].setAttribute('value', 'save');
      if (save[1]) { save[1].setAttribute('name', 'action'); save[1].setAttribute('value', 'save-more'); }
      const banner = node('<div id="results-banner" role="status">' + S('banner') + '</div>'); form.before(banner); when(banner, 'banner');
      return finish(rpRules(rules));
    `,
  },
  // An open listbox (the issue location's, pressed on the real page): the classes its button and list wear open.
  'listbox-open': {
    from: 'add', open: 0,
    cut: String.raw`
      const b = $('button[aria-label="Where is the issue located?"]');
      const ul = b.parentElement.querySelector('ul[role=listbox]');
      return '<results-listbox button="' + b.className + '" list="' + ul.className + '"></results-listbox>';
    `,
  },
};

/** His email, unit, property and ids, wherever the captures show them. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  for (const kind of fs.readdirSync(captures)) {
    for (const name of ['content.html', 'open-0.html']) {
      const file = path.join(captures, kind, name);
      if (!fs.existsSync(file)) continue;
      const html = fs.readFileSync(file, 'utf-8');
      for (const m of html.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) if (!/entrata|residentportal|example|sentry|w3\.org/.test(m[0])) words.add(m[0]);
      for (const m of html.matchAll(/https?:\/\/([a-z0-9-]+)\.residentportal\.com/g)) if (!/^(www|rpcdn|api|static|cdn)$/.test(m[1])) words.add(m[1]);
      for (const m of html.matchAll(/medialibrarycfo?\.entrata\.com\/[^"' )]+/g)) words.add(m[0]);
      for (const m of html.matchAll(/\b\d{4}-[A-Z]\d\b/g)) words.add(m[0]);
      for (const m of html.matchAll(/\bUnit\s?\d{3,5}\b/g)) words.add(m[0]);
      for (const m of html.matchAll(/Lease #\s*(\d+)/g)) words.add(m[1]);
      for (const m of html.matchAll(/maintenance-request\/(\d+)/g)) words.add(m[1]);
    }
  }
  // His unit and his property, even where a page did not show them: written once into a file beside the captures
  // (never into the repo), one word a line.
  const extra = path.join(captures, 'private-words.txt');
  if (fs.existsSync(extra)) for (const w of fs.readFileSync(extra, 'utf-8').split('\n').map((x) => x.trim()).filter(Boolean)) words.add(w);
  return [...words].filter((w) => w.length >= 4);
}

/** His property's own address (its subdomain), wherever a signed-in page writes it: the fake property's host. */
function swaps(captures: string): Array<[string, string]> {
  const hosts = new Set<string>();
  for (const kind of fs.readdirSync(captures)) {
    const meta = path.join(captures, kind, 'meta.json');
    if (!fs.existsSync(meta)) continue;
    const host = new URL((JSON.parse(fs.readFileSync(meta, 'utf-8')) as { final: string }).final).hostname;
    if (/^[a-z0-9-]+\.residentportal\.com$/.test(host) && !/^www\./.test(host)) hosts.add(host);
  }
  return [...hosts].map((h) => [h, 'host']);
}

const recipes: Recipes = {
  swaps,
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
