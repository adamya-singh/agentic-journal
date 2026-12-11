// How the job sources' templates are cut from the real pages (results/sites/pack/build.ts runs these inside each
// captured page, scripts stripped, nothing reachable): GitHub's repository page and file view around a README (the
// SimplifyJobs and SpeedyApply lists, read signed out), ycombinator.com's Software Engineer jobs (signed out), Work at a
// Startup's list and one job (signed in), and Jobright's signed-out home with its sign-in dialog. Every listed role is
// cut down to one row with slots: the fake fills them with its made-up roles (./skin.ts). This file holds selectors
// and slot names only; the markup stays in the private pack.
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
/** What no page of the fake keeps: frames, preloads, trackers' pixels. */
window.jsClean = () => {
  drop('noscript, iframe, link[rel=preload], link[rel=prefetch], link[rel=modulepreload], link[rel=manifest], link[rel=alternate], meta[name=octolytics-dimension-user_login], meta[name=user-login]');
  // What the page says of itself to link previews and search engines (the real posting's title, text and address).
  drop('meta[property^="og:"], meta[property^="twitter:"], meta[property=title], meta[property=description], meta[name^="twitter:"], meta[name=description], meta[name=keywords], link[rel=canonical], script[type="application/ld+json"]');
  // The page's own data (Work at a Startup's holds his account and profile): of no use without its scripts.
  for (const e of document.querySelectorAll('[data-page], [data-react-props], [data-props]')) { e.removeAttribute('data-page'); e.removeAttribute('data-react-props'); e.removeAttribute('data-props'); }
  scrub();
};
/** GitHub around a README or a markdown file: the rendered markdown becomes one slot, the title another. */
window.ghPage = () => {
  jsClean();
  document.title = S('title');
  const art = $('article.markdown-body'); art.innerHTML = H('readme');
  // People's pictures (the owner's, the contributors') are not kept: a grey disc of the same size.
  for (const img of document.querySelectorAll('img[src*="avatars.githubusercontent.com"], img[src*="/u/"]')) {
    img.removeAttribute('srcset'); img.setAttribute('src', 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAIBRAA7'); img.style.background = '#d0d7de';
  }
};
/** The notice that asks whether he still works where his profile says: the question becomes a slot. */
window.profileNotice = () => {
  for (const e of document.querySelectorAll('[role=status]')) if (/Notice:/.test(e.textContent)) textSlot(e, /Are you still working at [^?]+\?/, 'notice');
};
/** A company logo that is not kept: an empty picture of the same size (the fake draws its own initial there). */
window.noLogo = (img, n) => { img.removeAttribute('srcset'); img.setAttribute('src', S(n)); };
/**
 * A run of terms written "a · b · c" (each term its own element, the dots their own elements or inside the next term):
 * the first term as {{first}}, then {{#each rest}} the next one ({{term}}), the others left out.
 */
window.termList = (box, termSel) => {
  const terms = termSel ? $$(termSel, box) : [...box.children].filter((c, i) => i % 2 === 0);
  if (!terms.length) return;
  const first = terms[0], second = terms[1];
  const sep = !termSel && first.nextElementSibling !== second ? first.nextElementSibling : null;
  // Everything after the second term (or the first, when there is no second) goes.
  let cut = (second || first).nextSibling; while (cut) { const n = cut.nextSibling; cut.remove(); cut = n; }
  const leaf = (e) => { let x = e; while (x.children.length === 1 && x.firstElementChild.children.length === 0 && !x.textContent.match(/^[·•]/)) x = x.firstElementChild; return x; };
  const setText = (e, n) => { const spans = [...e.children]; const last = spans.length ? spans[spans.length - 1] : e; (spans.length > 1 ? last : leaf(e)).textContent = S(n); };
  setText(first, 'first');
  if (second) { setText(second, 'term'); wrap(sep || second, '#each rest', '/each', second); }
};
/** A README table's first row, its cells made slots (company, role, location, the links, age), for the fake's rows. */
window.ghRow = (cells) => {
  const tr = $('article.markdown-body table tbody tr');
  [...tr.children].forEach((td, i) => { const c = cells[i]; if (c) c(td); });
  return fragment(tr);
};
`;

const kinds: Recipes['kinds'] = {
  'github-simplify': { cut: String.raw`ghPage(); return finish(rules);` },
  'github-speedy': { cut: String.raw`ghPage(); return finish(rules);` },
  'github-speedy-newgrad': { cut: String.raw`ghPage(); return finish(rules);` },
  // One row of SimplifyJobs' tables: Company (a link to Simplify's company page), Role, Location, Application (Apply
  // and Simplify buttons, or a lock), Age.
  'github-simplify-row': {
    from: 'github-simplify',
    cut: String.raw`
      return ghRow([
        (td) => { const a = $('a', td); a.setAttribute('href', S('companyUrl')); a.textContent = S('company'); },
        (td) => { td.textContent = S('title'); },
        (td) => { td.textContent = S('location'); },
        (td) => { const as = $$('a', td); as[0].setAttribute('href', S('applyUrl')); if (as[1]) as[1].setAttribute('href', S('simplifyUrl')); // The buttons while open; a lock once closed.
          const box = td.firstElementChild; box.before(mark('#if open')); box.after(mark('/if')); box.after(document.createTextNode('🔒')); box.after(mark('else')); },
        (td) => { td.textContent = S('age'); },
      ]);
    `,
  },
  // One row of SpeedyApply's tables: Company (a link to its site), Position, Location, Salary, Posting (Apply), Age.
  'github-speedy-row': {
    from: 'github-speedy-newgrad',
    cut: String.raw`
      return ghRow([
        (td) => { const a = $('a', td); a.setAttribute('href', S('site')); $('strong', a).textContent = S('company'); },
        (td) => { td.textContent = S('title'); },
        (td) => { td.textContent = S('location'); },
        (td) => { td.textContent = S('pay'); },
        (td) => { const a = $('a', td); a.setAttribute('href', S('applyUrl')); },
        (td) => { td.textContent = S('age'); },
      ]);
    `,
  },

  // ycombinator.com/jobs/role/software-engineer: the roles "added recently", each with its company, terms and Apply.
  'yc-jobs': {
    cut: String.raw`
      jsClean();
      const items = $$('li').filter((li) => $('a[href*="/jobs/"]', li) && $('a[href*="account.ycombinator.com"], a[href*="workatastartup.com"]', li));
      const li = each(items, 'roles');
      const img = $('img', li); if (img) noLogo(img, 'logo');
      $$('a[href^="/companies/"]', li).forEach((a) => a.setAttribute('href', a.getAttribute('href').includes('/jobs/') ? S('jobPath') : S('companyPath')));
      $$('span.block.font-bold', li).forEach((s) => { s.textContent = S('name'); });
      const about = $('a.hidden span.text-gray-700', li); if (about) about.textContent = S('about');
      const small = $('a.flex span.text-gray-700, div.md\\:hidden span.text-xs', li); if (small) small.textContent = S('about');
      const age = $('span.text-gray-400', li); if (age) age.textContent = '(' + S('age') + ')';
      const title = $('a[href="' + S('jobPath') + '"].font-semibold', li) || $$('a', li).find((a) => a.getAttribute('href') === S('jobPath'));
      if (title) title.textContent = S('title');
      const terms = $('div.flex-wrap.items-center', li); if (terms) termList(terms);
      const apply = $$('a', li).find((a) => /^Apply$/.test(a.textContent.trim())); if (apply) apply.setAttribute('href', S('applyUrl'));
      return finish(rules);
    `,
  },

  // Work at a Startup's list (signed in): his name in the account menu, the notice about his profile (its employer a
  // slot), then each startup with its roles.
  'waas-list': {
    cut: String.raw`
      jsClean();
      profileNotice();
      const menu = $('button[aria-label="Open account and navigation menu"]');
      if (menu) { $$('img', menu).forEach((i) => i.setAttribute('src', S('user.avatar'))); const t = [...menu.childNodes].find((n) => n.nodeType === 3 && n.data.trim()) || $('span', menu); if (t) t.textContent = S('user.firstName'); }
      // The "Loading matches..." of the next page of results: the fake shows every match at once.
      for (const e of [...document.querySelectorAll('div, p, span')].filter((x) => x.textContent.trim() === 'Loading matches...' && x.children.length <= 2)) if (document.contains(e)) e.remove();
      const n = $$('p, span').find((e) => /^Showing$/.test((e.firstChild && e.firstChild.data || '').trim()));
      if (n) { n.innerHTML = 'Showing <strong>' + S('count') + '</strong> matching startups'; }
      // The startups: every child of the list (the first one has no top border) that holds a role.
      const ruled = $$('div.border-t.border-black').find((b) => $('a[href^="/companies/"]', b) && $('a[href^="/jobs/"]', b));
      const blocks = ruled ? [...ruled.parentElement.children].filter((b) => $('a[href^="/jobs/"]', b)) : [];
      // Each startup wears the first one's frame but a ruled one's top border, as every one after the first does.
      if (blocks[0] && blocks[0] !== ruled) blocks[0].className = ruled.className;
      const company = each(blocks, 'companies');
      if (company) {
        const logo = $('img', company); if (logo) { noLogo(logo, 'logo'); logo.setAttribute('alt', S('name')); }
        $$('a[href^="/companies/"]', company).forEach((a) => { const h = a.getAttribute('href'); a.setAttribute('href', h.endsWith('/website') ? S('website') : S('companyPath')); });
        const nameA = $$('a[href="' + S('companyPath') + '"]', company).find((a) => !$('img', a)); if (nameA) nameA.textContent = S('name');
        const batch = nameA && nameA.nextElementSibling; if (batch) batch.textContent = '(' + S('batch') + ')';
        const blurb = $('p', company); if (blurb) blurb.textContent = S('about');
        const site = $('a[aria-label][href="' + S('website') + '"]', company); if (site) site.setAttribute('aria-label', S('domain'));
        $$('a[aria-label=Twitter], a[aria-label=LinkedIn]', company).forEach((a) => a.parentElement.remove());
        const chips = $('div.mt-2.flex.flex-wrap', company); if (chips) { const chip = each($$(':scope > span', chips), 'chips'); if (chip) chip.textContent = S('chip'); }
        // One row per role (the roles of a startup share one parent).
        const rows = $$('div.group.relative', company);
        const row = each(rows, 'jobs');
        if (row) {
          $$('a[href^="/jobs/"]', row).forEach((a) => { a.setAttribute('href', S('path')); if (a.getAttribute('aria-label')) a.setAttribute('aria-label', 'View job: ' + S('title') + ' '); else a.textContent = S('title') + ' '; });
          $$('span.rounded-full', row).forEach((s) => s.remove());
          const terms = $('div.mt-1.flex.flex-wrap', row); if (terms) termList(terms, ':scope > span');
          const save = $('button[aria-label="Save job"]', row); if (save) { save.setAttribute('data-job', S('id')); save.setAttribute('aria-pressed', S('saved')); }
        }
      }
      return finish(rules);
    `,
  },

  // One Work at a Startup job (signed in): breadcrumb, company, title, Apply and Save, the terms, and its sections.
  'waas-job': {
    cut: String.raw`
      jsClean();
      profileNotice();
      const menu = $('button[aria-label="Open account and navigation menu"]');
      if (menu) { $$('img', menu).forEach((i) => i.setAttribute('src', S('user.avatar'))); const t = [...menu.childNodes].find((n) => n.nodeType === 3 && n.data.trim()) || $('span', menu); if (t) t.textContent = S('user.firstName'); }
      document.title = S('pageTitle');
      const crumbs = $$('nav[aria-label=Breadcrumb] a'); if (crumbs[1]) { crumbs[1].setAttribute('href', S('companyPath')); crumbs[1].textContent = S('name') + ' (' + S('batch') + ')'; }
      const here = $('nav[aria-label=Breadcrumb] [aria-current=page]'); if (here) here.textContent = S('title') + ' ';
      const art = $('article');
      const logoA = $('a[aria-label]', art); if (logoA) { logoA.setAttribute('href', S('companyPath')); logoA.setAttribute('aria-label', S('name')); const i = $('img', logoA); if (i) noLogo(i, 'logo'); }
      const sub = $$('a', art).find((a) => / · /.test(a.textContent)); if (sub) { sub.setAttribute('href', S('companyPath')); sub.textContent = S('name') + ' · ' + S('batch'); }
      const h1 = $('h1', art); h1.textContent = S('title') + ' ';
      const p = h1.nextElementSibling; if (p && p.tagName === 'P') p.textContent = S('about');
      const acts = $$('a.company-action', art);
      if (acts[0]) { acts[0].id = 'results-apply'; acts[0].setAttribute('href', S('applyPath')); }
      if (acts[1]) { acts[1].id = 'results-save'; acts[1].setAttribute('role', 'button'); }
      const dl = $('dl', art); const item = each($$('dl > div', art), 'facts'); if (item) { $('dt', item).textContent = S('term'); $('dd', item).textContent = S('value'); }
      const sections = $$('section', art); const sec = each(sections, 'sections'); if (sec) { $('h2', sec).textContent = S('heading'); const body = $('div', sec); if (body) body.innerHTML = H('html'); }
      return finish(rules);
    `,
  },

  // Jobright signed out: its home (the live job ticker becomes the fake's roles) and the sign-in dialog.
  jobright: {
    cut: String.raw`
      jsClean();
      const cards = $$('a[href^="/jobs/info/"]');
      const box = cards[0] && cards[0].parentElement;
      if (box) { $$(':scope > a', box).slice(1).forEach((a) => a.remove()); const c = each([cards[0]], 'ticker');
        c.setAttribute('href', S('link')); const img = $('img', c); if (img) noLogo(img, 'logo');
        const spans = $$('span.ant-typography', c); if (spans[0]) spans[0].innerHTML = S('company') + ' <span class="' + (($('span', spans[0]) || {}).className || '') + '">· ' + S('age') + '</span>'; if (spans[1]) spans[1].textContent = S('title'); }
      // Any other ticker of live jobs on the page goes.
      $$('a[href^="/jobs/info/"]').filter((a) => a !== cards[0]).forEach((a) => a.remove());
      $('button.index_sign-in-button__ldGrw').id = 'results-sign-in';
      return finish(rules);
    `,
  },
  'jobright-sign-in': {
    from: 'jobright', open: 0,
    cut: String.raw`
      // Google's own button is a frame of Google's: in its place, the button it draws, leading to Google's sign-in.
      for (const f of document.querySelectorAll('[role=dialog] iframe')) f.replaceWith(node('<a id="results-google" class="results-google" role="button" href="' + S('googleUrl') + '"><span class="results-g">G</span>Sign in with Google</a>'));
      jsClean();
      const d = $('.ant-modal-root') || $('[role=dialog]').closest('div');
      const email = $('input[type=email], input#email, input[placeholder*=mail i]', d); if (email) email.setAttribute('name', 'email');
      const pw = $('input[type=password]', d); if (pw) pw.setAttribute('name', 'password');
      return fragment(d);
    `,
  },
};

/** His name and his profile's details on the signed-in Work at a Startup pages. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  for (const kind of fs.readdirSync(captures)) {
    const file = path.join(captures, kind, 'content.html');
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf-8');
    for (const m of html.matchAll(/Are you still working at ([^?<]+)\?/g)) words.add(m[1].trim());
    for (const m of html.matchAll(/[\w.+-]+@(?:gmail|rutgers|scarletmail)[\w.]*\.\w+/g)) words.add(m[0]);
    for (const m of html.matchAll(/aria-label="Open account and navigation menu"[^>]*>(?:<[^>]+>)*\s*([A-Z][a-z]+)/g)) words.add(m[1]);
    const decoded = html.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    for (const m of decoded.matchAll(/"(?:first_name|last_name|full_name|email|hnid|firstName|lastName|fullName|username)":"([^"]{3,80})"/g)) words.add(m[1]);
    for (const m of decoded.matchAll(/"(?:company_name|companyName|school|school_name)":"([^"]{3,80})"/g)) if (/application|profile|user/i.test(decoded.slice(Math.max(0, (m.index ?? 0) - 400), m.index))) words.add(m[1]);
  }
  return [...words].filter((w) => w.length >= 4);
}

const recipes: Recipes = {
  swaps: () => [],
  assetHosts: {
    'github.githubassets.com': /^\/assets\/[\w.-]+\.(css|woff2?|svg)$/,
    // The README tables' Apply and Simplify buttons (pictures GitHub proxies).
    'camo.githubusercontent.com': /^\/[0-9a-f]{40,}\/[0-9a-f]+$/,
    'bookface-static.ycombinator.com': /^\/(vite\/)?assets\/.*\.(css|woff2?|svg|png)$/,
    'www.ycombinator.com': /^\/(packs|assets|vite)\/.*\.(css|woff2?|svg|png)$/,
    'www.workatastartup.com': /^\/(packs|assets|vite)\/.*\.(css|woff2?|svg|png)$/,
    'maxcdn.bootstrapcdn.com': /^\/font-awesome\//,
    'static.jobright.ai': /^\/_next\/(static|public)\/.*\.(css|woff2?|svg|png|webp)$/,
    'fonts.googleapis.com': /^\/css2?$/,
    'fonts.gstatic.com': /^\/s\//,
  },
  kinds,
  prelude,
  privateWords,
};

export default recipes;
