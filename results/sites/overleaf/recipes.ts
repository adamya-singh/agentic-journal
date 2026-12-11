// How the fake Overleaf's templates are cut from the real pages (results/sites/pack/build.ts runs these inside each
// captured page, scripts stripped, nothing reachable): the project list, the editor (and its menus, search panel and
// logs as parts the fake's own script opens), and the sign-in. This file holds selectors and slot names only; the
// markup itself stays in the private pack. The fake fills the slots (./skin.ts).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
/** What no page of the fake keeps: the page data (his account, projects, settings), trackers, the writing assistant. */
window.olClean = () => {
  drop('meta[name^="ol-"], meta[name=csrf-token], noscript, iframe, link[rel=preload], link[rel=prefetch], link[rel=modulepreload], link[rel=manifest], link[rel=alternate]');
  drop('body > .writefull, .ide-redesign-main > .writefull, [id^=writefull], #overleaf-table-generator, #overleaf-equation-generator, #overleaf-figure-generator, body > canvas, #hiddenCopyElement, [role=tooltip], .tooltip');
  scrub();
};
/** The project's id and name, wherever the page writes them. */
window.olProject = (url) => {
  const id = (/\/project\/([0-9a-f]{24})/.exec(url) || [])[1];
  const name = ($('.ide-redesign-toolbar-project-name') || {}).textContent;
  if (name) swap(document.documentElement, name.trim(), 'project.name');
  if (id) swap(document.documentElement, id, 'project.id');
  // The document's own id (main.tex), in the file tree.
  const doc = $('[data-file-id]'); const docId = doc && doc.getAttribute('data-file-id'); if (docId) swap(document.documentElement, docId, 'docId');
  // Every address of the last build's PDF.
  $$('a[href*="/output/output.pdf"]').forEach((a) => a.setAttribute('href', S('pdfUrl')));
  return id;
};
`;

const kinds: Recipes['kinds'] = {
  projects: {
    cut: String.raw`
      olClean();
      const acct = $('button[aria-label^="Account:"]'); if (acct) { const email = acct.getAttribute('aria-label').replace(/^Account:\s*/, ''); swap(document.body, email, 'user.email'); }
      const rows = $$('.project-dash-table tbody > tr'); const r = each(rows, 'projects');
      if (r) {
        const id = $('input[data-project-id]', r).getAttribute('data-project-id'); swap(r, id, 'id');
        const name = $('td.dash-cell-name a', r).textContent; swap(r, name, 'name');
        $$('td.dash-cell-date span, td.dash-cell-date-owner span:first-child', r).forEach((s) => { s.textContent = S('modified'); });
        const owned = $('td.dash-cell-date-owner span:nth-child(2)', r); if (owned) owned.textContent = ' — owned by ' + S('owner');
        text($('td.dash-cell-owner span', r), 'owner');
      }
      const none = node('<tr><td colspan="7" class="text-center">No projects</td></tr>'); if (r) { r.after(none); unless(none, 'projects'); }
      textSlot(document.body, /Showing \d+ out of \d+ projects\./, 'showing');
      return finish(rules);
    `,
  },
  'projects-account-menu': {
    from: 'projects', open: 0,
    cut: String.raw`
      olClean();
      const acct = $('button[aria-label^="Account:"]'); const email = acct.getAttribute('aria-label').replace(/^Account:\s*/, '');
      const menu = $('[aria-labelledby="' + acct.id + '"]') || $('.dropdown-menu.show');
      swap(menu, email, 'user.email');
      return fragment(menu);
    `,
  },
  'projects-new-menu': {
    from: 'projects', open: 1,
    cut: String.raw`olClean(); return fragment($('[aria-labelledby="new-project-button-projects-table"]') || $('.dropdown-menu.show'));`,
  },
  editor: {
    cut: String.raw`
      olClean(); olProject(url);
      document.title = S('project.name') + ' - Online LaTeX Editor Overleaf';
      // The outline: one item per section of the source.
      const items = $$('.outline-item-list-root > li'); const it = each(items, 'outline');
      if (it) { it.setAttribute('aria-label', S('label')); text($('.outline-item-link', it), 'label'); it.setAttribute('aria-current', 'false'); }
      const noOutline = node('<p class="outline-body-no-elements">We can’t find any sections or subsections in this file.</p>'); const list = $('.outline-item-list-root'); if (list) { list.after(noOutline); unless(noOutline, 'outline'); }
      // The source: its lines and their numbers are drawn by the fake (lines here; the gutter's heights by its script).
      const content = $('.cm-content'); html(content, 'lines');
      const gutter = $('.cm-gutter.cm-lineNumbers'); if (gutter) html(gutter, 'gutter');
      $$('.cm-gutter:not(.cm-lineNumbers)').forEach((g) => { g.innerHTML = ''; });
      const gs = $('.cm-gutters'); if (gs) gs.style.removeProperty('min-height');
      $$('.cm-layer').forEach((l) => { l.innerHTML = ''; });
      $$('.cm-tooltip, .cm-tooltip-autocomplete, .cm-panels-bottom').forEach((t) => t.remove());
      const sc = $('.cm-scroller'); if (sc) sc.removeAttribute('style');
      // The PDF: its page drawn by the fake from the build's text; the compile's state.
      const viewer = $('.pdfViewer'); html(viewer, 'pdfPages');
      $$('.pdf-viewer').forEach((v) => { when(v, 'pdfUrl'); });
      const msgs = $('.pdf-preview-messages'); if (msgs) html(msgs, 'pdfMessages');
      const badge = $('.log-btn .badge'); if (badge) { badge.className = 'badge ' + S('badgeClass'); text($('.badge-content', badge) || badge, 'logCount'); when(badge, 'logCount'); }
      $$('a[aria-label="Download PDF"]').forEach((a) => when(a, 'pdfUrl'));
      $$('[role=status]').forEach((s) => { if (/^Compile/.test(s.textContent.trim())) s.textContent = S('compileStatus'); });
      // The compile's logs (his warnings and the raw log): the fake's own, from the editor-logs part.
      const lp = $('.new-logs-pane'); if (lp) lp.replaceWith(document.createTextNode(H('logsPane')));
      // The save state beside the title (empty while saved).
      const saving = $('.ide-redesign-toolbar-actions-wrapper > [role=status]'); if (saving) { saving.id = 'results-save-status'; saving.textContent = ''; }
      return finish(rules);
    `,
  },
  'editor-file-menu': {
    from: 'editor', open: 0,
    cut: String.raw`olClean(); olProject(url); const m = $('[aria-labelledby="toolbar-menu-bar-item-file"]'); return fragment(m);`,
  },
  // The menu bar's other menus (their items do nothing here, as the File menu's that need a dialog).
  ...Object.fromEntries(['edit', 'insert', 'view', 'format', 'help'].map((name, i) => [`editor-${name}-menu`, {
    from: 'editor', open: 6 + i,
    cut: String.raw`olClean(); olProject(url); return fragment($('[aria-labelledby="toolbar-menu-bar-item-${name}"]'));`,
  }])),
  'editor-layout-menu': {
    from: 'editor', open: 1,
    cut: String.raw`olClean(); olProject(url); return fragment($('[aria-labelledby="layout-dropdown-btn"]'));`,
  },
  'editor-compile-menu': {
    from: 'editor', open: 2,
    cut: String.raw`olClean(); olProject(url); return fragment($('[aria-labelledby="pdf-recompile-dropdown"]'));`,
  },
  'editor-entity-menu': {
    from: 'editor', open: 3,
    cut: String.raw`olClean(); olProject(url); const m = $('#dropdown-file-tree-context-menu'); m.removeAttribute('style'); return fragment(m);`,
  },
  'editor-search': {
    from: 'editor', open: 4,
    cut: String.raw`
      olClean(); olProject(url);
      const p = $('.cm-panels.cm-panels-bottom');
      // The ids that tie each option's label to its box: one fixed id per page.
      for (const box of $$('.ol-cm-search-hidden-inputs input', p)) { const old = box.id, id = box.name + '-results'; box.id = id; const l = $('label[for="' + old + '"]', p); if (l) l.setAttribute('for', id); }
      $$('[aria-describedby]', p).forEach((e) => e.removeAttribute('aria-describedby'));
      return fragment(p);
    `,
  },
  'editor-logs': {
    from: 'editor', open: 5,
    cut: String.raw`
      olClean(); olProject(url);
      const pane = $('.new-logs-pane');
      const tabs = $$('.error-logs-tab-header', pane);
      for (const t of tabs) { const kind = (/-tab-(\w+)$/.exec(t.id) || [])[1] || 'all'; t.id = 'results-logs-tab-' + kind; const c = $('.error-logs-tab-count', t); if (c) text(c, 'count.' + kind); }
      const entries = $$('.log-entry[data-log-entry-id]', pane); const e = each(entries, 'entries');
      if (e) {
        e.setAttribute('data-log-entry-id', 'compile-log-entry-' + S('n'));
        e.setAttribute('aria-label', 'Log entry with level: ' + S('level'));
        const h3 = $('h3', e); h3.className = 'log-entry-header-text log-entry-header-text-' + S('level'); h3.textContent = S('message');
        text($('.log-entry-location', e), 'location');
        const c = $('.log-entry-content', e); c.innerHTML = '<div class="log-entry-content-raw-container"><div class="expand-collapse-container"><pre class="log-entry-content-raw" translate="no">' + S('detail') + '</pre></div></div>';
      }
      const raw = $$('pre.log-entry-content-raw', pane).pop(); if (raw) text(raw, 'rawLog');
      return fragment(pane);
    `,
  },
  login: {
    cut: String.raw`
      olClean();
      const form = $('form[name=loginForm]');
      // A wrong password: the page's own message for it, shown (it is there, hidden, waiting for one).
      const wrong = $('[data-ol-custom-form-message="invalid-password-retry-or-reset"]', form);
      if (wrong) { const shown = wrong.cloneNode(true); shown.removeAttribute('hidden'); wrong.before(shown); either(shown, wrong, 'error'); }
      $$('input[name=_csrf]').forEach((i) => i.setAttribute('value', 'results-csrf'));
      return finish(rules);
    `,
  },
};

/** His account and his projects as the captures show them: what must never reach the pack. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  /** People's names: each part of them is private too. */
  const people = new Set<string>();
  for (const kind of fs.readdirSync(captures)) {
    const file = path.join(captures, kind, 'content.html');
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf-8');
    const decode = (t: string) => t.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, '\'');
    for (const m of html.matchAll(/<meta name="ol-(user|usersEmail|userEmails|prefetchedProjectsBlob|user_id|userAffiliations|tags)"[^>]*content="([^"]*)"/g)) {
      const v = decode(m[2]);
      for (const x of v.matchAll(/"(?:email|name|_id|id|owner_ref)":"([^"]{4,120})"/g)) words.add(x[1]);
      for (const x of v.matchAll(/"(?:first_name|last_name|firstName|lastName|ownerName)":"([^"]{2,80})"/g)) people.add(x[1]);
      if (/^[\w.+-]+@[\w.-]+$/.test(v) || /^[0-9a-f]{24}$/.test(v)) words.add(v);
    }
    for (const m of html.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) if (!/overleaf|example|sentry|digital-science/.test(m[0])) words.add(m[0]);
    for (const m of html.matchAll(/\/project\/([0-9a-f]{24})/g)) words.add(m[1]);
    for (const m of html.matchAll(/class="ide-redesign-toolbar-project-name"[^>]*>([^<]+)</g)) words.add(m[1]);
    for (const m of html.matchAll(/<td class="dash-cell-name"><a [^>]*>([^<]+)</g)) words.add(decode(m[1]));
    for (const m of html.matchAll(/<td class="dash-cell-owner[^"]*"><span[^>]*>([^<]+)</g)) if (m[1] !== 'You') people.add(m[1]);
    // The resume on the page (the PDF's text layer): its first line is his name; the rest names his employers.
    for (const m of html.matchAll(/class="textLayer[^"]*"[^>]*><span[^>]*>([^<]+)</g)) people.add(m[1]);
    for (const m of html.matchAll(/\b\d{3}-\d{3}-\d{4}\b/g)) words.add(m[0]);
  }
  for (const p of people) {
    words.add(p);
    for (const part of p.split(/\s+/)) if (part.length >= 4 && /^[A-Z][a-z]+$/.test(part)) words.add(part);
  }
  return [...words].filter((w) => w.length >= 4 && !/^(Overleaf|Project|Projects|Trash|Archive)$/i.test(w));
}

const recipes: Recipes = {
  swaps: () => [],
  assetHosts: {
    'cdn.overleaf.com': /^\/(stylesheets|fonts|images|img)\//,
  },
  kinds,
  prelude,
  privateWords,
};

export default recipes;
