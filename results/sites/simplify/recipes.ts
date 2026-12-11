// How the fake Simplify's templates are cut from the real pages (results/sites/pack/build.ts runs these inside each
// captured page, scripts stripped, nothing reachable), read Dec 11 2026: the profile (its left card, the autofill card,
// the Resume card and the Cover Letter card; the cards after them, his work, schools, projects, links and skills, are
// cut away and the fake puts in its own), Documents (its tools and resume tiles, and as parts the fake's own script
// opens: the Add menu, the Upload resume dialog, a resume's actions menu and the Resume Preview dialog) and the
// tracker's board (its columns, emptied). His avatar, resume thumbnail and company logos are never kept. This file holds
// selectors and slot names only; the markup stays in the private pack. The fake fills the slots (./index.ts, ./skin.ts).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
/** What no page of the fake keeps: frames, trackers, Next's page data and preloads, pictures of his. */
window.smClean = () => {
  drop('noscript, iframe, link[rel=preload], link[rel=prefetch], link[rel=modulepreload], link[rel=manifest], link[rel=alternate], .village-iframe, img[src*="facebook.com"]');
  $$('img[src*="ui-avatars.com"]').forEach((i) => { i.setAttribute('src', S('avatar')); i.setAttribute('alt', i.getAttribute('alt') ? S('name') : ''); i.removeAttribute('srcset'); });
  $$('img[src*="storage.googleapis.com"], img[src*="api.simplify.jobs"]').forEach((i) => { i.setAttribute('src', ''); i.removeAttribute('srcset'); });
  scrub();
};
/** The top bar: his first name in the user menu. */
window.smFrame = () => {
  const user = $('button[aria-label="Open user menu"]');
  if (user) $$('span', user).filter((s) => !s.children.length && s.textContent.trim() && !/^\s*$/.test(s.textContent)).forEach((s) => { s.textContent = S('firstName'); });
  document.title = S('title');
};
/** A floating part a press opened (a menu, a dialog): its portal. */
window.smPortal = (sel) => { const e = $(sel); return e && (e.closest('[data-base-ui-portal]') || e); };
`;

const kinds: Recipes['kinds'] = {
  profile: {
    cut: String.raw`
      smClean(); smFrame();
      // The left card: name, headline, job search status; My Career Hub's three buttons go to the fake's sections.
      text($('h1'), 'name');
      const head = $('h1').nextElementSibling; if (head) head.textContent = S('headline');
      const chip = $('[data-slot=chip] [data-slot=chip-label]') || $('[data-slot=chip]'); if (chip) chip.textContent = S('status');
      const edit = $('button[aria-label="Edit Personal Info"]'); if (edit) edit.setAttribute('data-results-href', '#personal');
      const hub = $$('button').filter((b) => /^(Profile|Personal Info|Job Preferences)/.test(b.textContent.trim()) && !b.getAttribute('aria-label'));
      for (const b of hub) b.setAttribute('data-results-href', /^Profile/.test(b.textContent.trim()) ? '#education' : /^Personal/.test(b.textContent.trim()) ? '#demographics' : '#preferences');
      // The Resume card.
      const titled = (t) => $$('div').find((d) => !d.children.length && d.textContent.trim() === t);
      const resumeTitle = titled('Resume');
      const card = resumeTitle.closest('[data-slot=card]') || resumeTitle.parentElement.parentElement.parentElement;
      const last = $$('p', card).find((p) => /^Last uploaded:/.test(p.textContent.trim()));
      if (last) last.textContent = 'Last uploaded: ' + S('resume.uploaded');
      const nameDiv = last && last.previousElementSibling;
      if (nameDiv) {
        const badge = $('span', nameDiv);
        nameDiv.firstChild.textContent = S('resume.title') + ' ';
        if (badge) when(badge, 'resume.isDefault');
      }
      const preview = $$('button', card).find((b) => /Preview Resume/.test(b.textContent)); if (preview) preview.setAttribute('data-results-href', S('resume.preview'));
      const pencil = $('button[aria-label=edit]', card); if (pencil) pencil.setAttribute('data-results-href', '/documents');
      // The cards after Cover Letter: the fake's own sections.
      const cover = titled('Cover Letter');
      let coverCard = cover; while (coverCard.parentElement && coverCard.parentElement !== card.parentElement) coverCard = coverCard.parentElement;
      let next = coverCard.nextElementSibling;
      while (next) { const n = next.nextElementSibling; next.remove(); next = n; }
      coverCard.after(document.createComment('results-sections'));
      return finish(rules).replace('<!--results-sections-->', '{{{sections}}}');
    `,
  },
  // A profile card (the Education card), as the fake draws its sections: title, its button, and a body.
  'profile-card': {
    from: 'profile',
    cut: String.raw`
      smClean();
      const title = $$('div').find((d) => !d.children.length && d.textContent.trim() === 'Education');
      const resumeTitle = $$('div').find((d) => !d.children.length && d.textContent.trim() === 'Resume');
      let card = title; const column = (() => { let c = resumeTitle; while (c.parentElement && !c.parentElement.contains(title)) c = c.parentElement; return c.parentElement; })();
      while (card.parentElement && card.parentElement !== column) card = card.parentElement;
      title.textContent = S('title');
      card.id = S('id');
      const button = $('button[aria-label]', card); if (button) { button.setAttribute('aria-label', S('button')); button.setAttribute('data-results-href', '#results-edit=' + S('id')); }
      let body = $('img', card); while (body && body.parentElement && !body.parentElement.contains(title)) body = body.parentElement; if (body) body.innerHTML = H('body');
      return fragment(card);
    `,
  },
  documents: {
    cut: String.raw`
      smClean(); smFrame();
      const list = $('[aria-label=Resumes]');
      const items = $$(':scope > li, :scope > *', list);
      const tile = items.find((li) => $('button[aria-label="Open resume actions"]', li));
      const t = each([tile], 'resumes'); t.setAttribute('data-key', S('id'));
      const open = $$('button[aria-label^="Open "]', t).find((b) => b.getAttribute('aria-label') !== 'Open resume actions');
      if (open) { open.setAttribute('aria-label', 'Open ' + S('title')); open.setAttribute('data-results-href', '#results-open=preview:' + S('id')); }
      $$('img', t).forEach((i) => { i.setAttribute('src', S('thumb')); i.removeAttribute('srcset'); });
      const box = $('[role=checkbox], input[type=checkbox]', t); if (box) box.setAttribute('aria-label', 'Select ' + S('title'));
      $$('[aria-label^="Select "]', t).forEach((e) => e.setAttribute('aria-label', 'Select ' + S('title')));
      const named = $$('button', t).find((b) => !b.getAttribute('aria-label') && b.textContent.trim().length > 2);
      if (named) { const leaf = $$('*', named).filter((e) => !e.children.length && e.textContent.trim()).pop() || named; leaf.textContent = S('title'); named.setAttribute('data-results-href', '#results-open=preview:' + S('id')); }
      const time = $('time', t); if (time) { time.textContent = S('ago'); time.setAttribute('datetime', S('uploadedAt')); time.removeAttribute('title'); }
      const acts = $('button[aria-label="Open resume actions"]', t); acts.setAttribute('data-results-menu', S('id'));
      // "Default resume" (a star on the tile) only on the default.
      const def = $$('*', t).filter((e) => !e.children.length && /Default resume/.test(e.textContent));
      for (const d of def) { let star = d; while (star.parentElement && star.parentElement !== t && !$('svg', star)) star = star.parentElement; when(star, 'isDefault'); }
      const banner = node('<div id="results-banner" role="status">' + S('banner') + '</div>'); $('[aria-label="Document tools"]').before(banner); when(banner, 'banner');
      return finish(rules);
    `,
  },
  'documents-actions': { from: 'documents', open: 0, cut: String.raw`smClean(); const p = smPortal('[role=menu]'); $$('[role=menuitem]', p).forEach((m) => m.setAttribute('data-results-item', m.textContent.trim())); return fragment(p);` },
  'documents-upload': {
    from: 'documents', open: 1,
    cut: String.raw`
      smClean();
      const p = smPortal('[role=dialog]');
      const dialog = $('[role=dialog]', p);
      const form = document.createElement('form'); form.id = 'results-upload'; form.method = 'post'; form.setAttribute('action', '/documents/resumes/upload'); form.setAttribute('enctype', 'multipart/form-data');
      dialog.parentElement.insertBefore(form, dialog); form.append(dialog);
      const file = $('input[type=file]', dialog); file.setAttribute('name', 'resume'); file.id = 'results-resume-file';
      const parse = $('input[type=checkbox]', dialog); parse.setAttribute('name', 'parse'); parse.setAttribute('value', 'on');
      const upload = $$('button', dialog).find((b) => b.textContent.trim() === 'Upload'); upload.setAttribute('type', 'submit');
      const choose = $$('button', dialog).find((b) => /Choose resume/.test(b.textContent)); if (choose) choose.id = 'results-choose';
      return fragment(p);
    `,
  },
  'documents-add': { from: 'documents', open: 2, cut: String.raw`smClean(); const p = smPortal('[role=menu]'); $$('[role=menuitem]', p).forEach((m) => m.setAttribute('data-results-item', m.textContent.trim())); return fragment(p);` },
  'documents-preview': {
    from: 'documents', open: 3,
    cut: String.raw`
      smClean();
      const p = smPortal('[role=dialog]');
      $$('iframe', p).forEach((f) => f.remove());
      $$('a[href*="storage.googleapis"], a[href*="api.simplify.jobs"]', p).forEach((a) => a.setAttribute('href', S('src'))); const link = $$('a', p).find((a) => /Open preview/.test(a.textContent));
      const para = link && link.closest('p');
      const frame = node('<iframe class="w-full h-128" title="Resume Preview" src="' + S('src') + '" style="width:100%;height:32rem;border:0"></iframe>');
      if (para) para.after(frame); else $('[role=dialog]', p).append(frame);
      return fragment(p);
    `,
  },
  tracker: {
    cut: String.raw`
      smClean(); smFrame();
      // Every column keeps its header (title, count, hide button); every card goes, and the counts read 0.
      drop('[data-tracker-card]');
      $$('section[data-tracker-column] header [torph-root]').forEach((r) => { r.textContent = '0'; });
      $$('section[data-tracker-column] button').filter((b) => /Load more applications/.test(b.textContent)).forEach((b) => b.remove());
      return finish(rules);
    `,
  },
};

/** His name, email, ids and the companies of his profile and tracker, wherever the captures show them. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  const extra = path.join(captures, 'private-words.txt');
  if (fs.existsSync(extra)) for (const w of fs.readFileSync(extra, 'utf-8').split('\n').map((x) => x.trim()).filter(Boolean)) words.add(w);
  for (const kind of fs.readdirSync(captures)) {
    const file = path.join(captures, kind, 'content.html');
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf-8');
    for (const m of html.matchAll(/\/profile\/([0-9a-f-]{36})/g)) words.add(m[1]);
    for (const m of html.matchAll(/resume\/([0-9a-f-]{36})/g)) words.add(m[1]);
  }
  return [...words].filter((w) => w.length >= 4);
}

const recipes: Recipes = {
  swaps: () => [],
  assetHosts: {
    // Simplify's stylesheets, fonts and its own pictures; never a company logo (storage.googleapis.com) or his files.
    'simplify.jobs': /^\/(_dunder\/_next\/static\/[^?]*\.css|fonts\/|cdn-cgi\/image\/[^/]+\/(images|icons)\/)/,
    'fonts.gstatic.com': /^\/s\//,
  },
  kinds,
  prelude,
  privateWords,
};

export default recipes;
