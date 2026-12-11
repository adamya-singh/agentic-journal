// How the fake Workday's templates are cut from a real Workday careers site (results/sites/pack/build.ts runs these
// inside each captured page, scripts stripped, nothing reachable). Only the public pages were seen, signed out (Dec 10
// 2026): the job list, a posting, Apply's "Start Your Application", and the account step of the application (its Sign
// In choices, Sign in with email, Create Account and Forgot Password; nothing typed). The tenant's name, logo, banner
// and texts are never kept: the fake's company takes their place. The application's own steps (My Information and on)
// are behind a sign-in and were not seen: the fake draws its own forms inside the real page's frame and progress bar.
// This file holds selectors and slot names only; the markup stays in the private pack. The fake fills the slots
// (./index.ts).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
/** What no page of the fake keeps: frames, preloads, what the page says of itself to search engines. */
window.wdClean = () => {
  drop('noscript, iframe, link[rel=preload], link[rel=prefetch], link[rel=modulepreload], link[rel=manifest], link[rel=alternate], link[rel=canonical], link[rel=icon], meta[property^="og:"], meta[name^="twitter:"], meta[name=description], script[type="application/ld+json"]');
  scrub();
};
/** A button that leads somewhere: the same element as a link (its looks kept). */
window.toLink = (b, href) => {
  if (!b) return null;
  const a = document.createElement('a');
  for (const at of [...b.attributes]) if (at.name !== 'type') a.setAttribute(at.name, at.value);
  a.setAttribute('href', href); a.setAttribute('role', 'button'); a.innerHTML = b.innerHTML;
  b.replaceWith(a); return a;
};
/** The page's frame: the tenant's logo and title become the fake company's, its banner pictures blank, the header's buttons links. */
window.wdFrame = () => {
  wdClean();
  document.title = S('pageTitle');
  const logo = $('[data-automation-id=logoLink]');
  if (logo) { logo.setAttribute('href', S('homeUrl')); $$('img', logo).forEach((i) => { i.setAttribute('src', S('logoUrl')); i.setAttribute('alt', S('company') + ' careers home'); }); }
  text($('[data-automation-id=headerTitle] h1') || $('[data-automation-id=headerTitle]'), 'headerTitle');
  toLink($('[data-automation-id="navigationItem-Home"]'), S('homeUrl'));
  toLink($('[data-automation-id="navigationItem-Search for Jobs"]'), S('searchUrl'));
  const user = toLink($('[data-automation-id=utilityButtonSignIn]'), S('userUrl'));
  if (user) textSlot(user, /Sign In/, 'userLabel');
  for (const img of $$('img[data-automation-id=banner]')) { img.removeAttribute('srcset'); img.setAttribute('src', S('bannerUrl')); img.setAttribute('alt', ''); }
  for (const img of $$('[data-automation-id=imageSection] img, img[data-automation-id=image]')) { img.removeAttribute('srcset'); img.setAttribute('src', S('logoUrl')); img.setAttribute('alt', S('company')); }
  for (const a of $$('[data-automation-id=socialIcon]')) a.setAttribute('href', S('homeUrl'));
  const privacy = $('[data-automation-id=privacyLink]'); if (privacy) { privacy.setAttribute('href', S('homeUrl')); }
  // The tenant's own words beside a posting or the list (its blurb): the fake company's.
  for (const t of $$('[data-automation-id=jobSidebar] [data-automation-id=richText]')) t.innerHTML = H('about');
};
/** One of the account step's views (its title, form and links), the hidden "for robots only" field moved into its form. */
window.accountView = () => {
  wdClean();
  const view = $('[data-automation-id=signInContent]');
  const form = $('form', view);
  const robot = $('input[name=website]');
  if (form && robot) { let box = robot; while (box.parentElement && !box.parentElement.contains(view)) box = box.parentElement; form.append(box); }
  if (form) {
    form.setAttribute('method', 'post'); form.setAttribute('action', S('action'));
    for (const name of ['email', 'password', 'verifyPassword']) { const i = $('input[data-automation-id=' + name + ']', form); if (i) i.setAttribute('name', name); }
    const email = $('input[name=email]', form); if (email) email.setAttribute('value', S('email'));
    const err = node('<div class="results-error" role="alert">' + S('error') + '</div>'); form.prepend(err); when(err, 'error');
    const cap = $('[data-automation-id=noCaptchaWrapper]', form); if (cap) cap.before(document.createTextNode(H('captcha')));
  }
  toLink($('[data-automation-id=createAccountLink]', view), S('createUrl'));
  toLink($('[data-automation-id=forgotPasswordLink]', view), S('forgotUrl'));
  toLink($('[data-automation-id=signInLink]', view), S('signInUrl'));
  return view;
};
`;

const kinds: Recipes['kinds'] = {
  // The careers site's job list: the count, then one row per job (title, location, posted, requisition id).
  list: {
    cut: String.raw`
      wdFrame();
      text('[data-automation-id=jobFoundText]', 'found');
      text('[data-automation-id=jobOutOfText]', 'outOf');
      const list = $('[data-automation-id=jobResults] ul'); if (list) list.setAttribute('aria-label', S('pageLabel'));
      const row = each($$('[data-automation-id=jobResults] ul > li'), 'jobs');
      if (row) {
        const a = $('[data-automation-id=jobTitle]', row); a.setAttribute('href', S('url')); a.textContent = S('title');
        text($('[data-automation-id=locations] dd', row), 'location');
        text($('[data-automation-id=postedOn] dd', row), 'posted');
        text($('[data-automation-id=subtitle] li', row) || $('[data-automation-id=subtitle]', row), 'req');
      }
      // Pages of results: the fake has one.
      drop('nav[aria-label=pagination]');
      return finish(rules);
    `,
  },
  // A posting: title, Apply (a link to .../apply, where the chooser opens over the posting), its facts and its text.
  posting: {
    cut: String.raw`
      wdFrame();
      text('[data-automation-id=jobPostingHeader]', 'title');
      attr('[data-automation-id=adventureButton]', 'href', 'applyUrl');
      text('[data-automation-id=locations] dd', 'location');
      text('[data-automation-id=time] dd', 'timeType');
      text('[data-automation-id=postedOn] dd', 'posted');
      text('[data-automation-id=requisitionId] dd', 'req');
      html('[data-automation-id=jobPostingDescription]', 'description');
      // What it tells a screen reader once loaded: "<title> page is loaded".
      for (const a of $$('[role=alert]')) if (/ page is loaded$/.test(a.textContent)) a.textContent = S('title') + ' page is loaded';
      // With the chooser open, the page under it is hidden from screen readers, as on the real site.
      const page = document.getElementById('root'); if (page) page.setAttribute('aria-hidden', S('pageHidden'));
      document.body.append(document.createTextNode(H('dialog')));
      return finish(rules);
    `,
  },
  // Apply's "Start Your Application" over the posting: the job's title and the three ways to start.
  chooser: {
    from: 'posting', open: 0,
    cut: String.raw`
      wdClean();
      let root = $('[data-automation-id=wd-popup-frame]');
      while (root.parentElement && root.parentElement !== document.body) root = root.parentElement;
      const h3 = $$('h3', root)[0] || $$('h2', root)[1]; if (h3) h3.textContent = S('title');
      toLink($('[data-automation-id=autofillWithResume]', root), S('autofillUrl'));
      toLink($('[data-automation-id=applyManually]', root), S('manualUrl'));
      toLink($('[data-automation-id=useMyLastApplication]', root), S('lastUrl'));
      toLink($('[data-automation-id=closeButton]', root) || $('[data-automation-id=popupCloseIcon]', root), S('closeUrl'));
      drop('[data-automation-id=applyWithLinkedIn]', root);
      // The popup's own stylesheet (a style element the page adds with it).
      const st = document.getElementById('wd-popup-styles'); if (st) root.prepend(st.cloneNode(true));
      return fragment(root);
    `,
  },
  // The application's page around its steps (seen on its first, the account step): back to the posting, the job's
  // title, the progress bar (its steps a slot), and the step's content a slot.
  frame: {
    from: 'account',
    cut: String.raw`
      wdFrame();
      attr('[data-automation-id=backToJobPosting]', 'href', 'jobUrl');
      text('[data-automation-id=jobTitleHeading]', 'title');
      html('[data-automation-id=progressBar]', 'progress');
      const view = $('[data-automation-id=signInContent]');
      const robot = $('input[name=website]');
      if (robot) { let box = robot; while (box.parentElement && !box.parentElement.contains(view)) box = box.parentElement; box.remove(); }
      view.replaceWith(document.createTextNode(H('content')));
      return finish(rules);
    `,
  },
  // One step of the progress bar: the one he is on, and the others.
  'step-active': {
    from: 'account',
    cut: String.raw`
      const li = $('[data-automation-id=progressBarActiveStep]'); const [pos, name] = $$('label', li);
      pos.textContent = S('position'); name.textContent = S('name');
      return fragment(li);
    `,
  },
  'step-inactive': {
    from: 'account',
    cut: String.raw`
      const li = $('[data-automation-id=progressBarInactiveStep]'); const [pos, name] = $$('label', li);
      pos.textContent = S('position'); name.textContent = S('name');
      return fragment(li);
    `,
  },
  // The account step as it opens: Sign in with Google, with LinkedIn, OR Sign in with email.
  social: {
    from: 'account',
    cut: String.raw`
      wdClean();
      const view = $('[data-automation-id=signInContent]');
      toLink($('[data-automation-id=GoogleSignInButton]', view), S('googleUrl'));
      toLink($('[data-automation-id=LinkedInSignInButton]', view), S('linkedinUrl'));
      toLink($('[data-automation-id=SignInWithEmailButton]', view), S('emailUrl'));
      return fragment(view);
    `,
  },
  // Sign in with email: Email Address, Password, Submit, Create Account, Forgot your password?
  'sign-in': {
    from: 'account', open: 0,
    cut: String.raw`
      return fragment(accountView());
    `,
  },
  // Create Account: the password rules, Email Address, Password, Verify New Password, the tenant's notice (Read More),
  // I agree, Create Account.
  create: {
    from: 'account', open: 1,
    cut: String.raw`
      const view = accountView();
      const box = $('input[type=checkbox]', view); if (box) box.setAttribute('name', 'terms');
      const list = $('[data-automation-id=passwordRulesList] ul', view); if (list) list.innerHTML = H('rules');
      const notice = $('[data-automation-id=createAccountExpandButton]', view);
      const more = notice && document.getElementById(notice.getAttribute('aria-controls'));
      if (more) (more.matches('[data-automation-id=richText]') ? more : $('[data-automation-id=richText]', more)).innerHTML = H('notice');
      return fragment(view);
    `,
  },
  // Forgot Password: Email Address, Reset Password, Sign In, Create Account.
  forgot: {
    from: 'account', open: 2,
    cut: String.raw`
      return fragment(accountView());
    `,
  },
};

/**
 * Only public pages were read, signed out: nothing of his is in them. What must not be kept is the tenant's: its name,
 * and every job title and requisition id the captures list.
 */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  for (const kind of fs.readdirSync(captures)) {
    const dir = path.join(captures, kind);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(dir, f), 'utf-8');
      for (const m of html.matchAll(/data-automation-id="(?:jobTitle|jobPostingHeader|jobTitleHeading)"[^>]*>([^<]+)</g)) words.add(m[1].trim());
      for (const m of html.matchAll(/\bJR\d{6,}\b/g)) words.add(m[0]);
    }
  }
  // The tenant's name, as its careers site's address names it (<tenant>.wd5.myworkdayjobs.com), in its usual spellings.
  for (const kind of fs.readdirSync(captures)) {
    const meta = path.join(captures, kind, 'meta.json');
    if (!fs.existsSync(meta)) continue;
    const tenant = new URL((JSON.parse(fs.readFileSync(meta, 'utf-8')) as { final: string }).final).hostname.split('.')[0];
    for (const w of [tenant.toUpperCase(), tenant[0].toUpperCase() + tenant.slice(1)]) words.add(w);
  }
  return [...words].filter((w) => w.length >= 4);
}

const recipes: Recipes = {
  swaps: () => [],
  assetHosts: {
    // Workday's own fonts, never a tenant's pictures.
    'wd5.myworkdaycdn.com': /^\/wday\/asset\/candidate-experience-jobs\/([\d.]+\/)?fonts\//,
  },
  kinds,
  prelude,
  privateWords,
};

export default recipes;
