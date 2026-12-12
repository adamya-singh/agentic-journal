// How the fake Hypothesis's templates are cut from the real pages (results/sites/pack/build.ts runs these inside each
// captured page, scripts stripped, nothing reachable). The real pages are apps that draw themselves, so most templates
// are parts the fake's own scripts (./client.ts) fill and put together in the browser: the sidebar app's frame, a
// thread's card, a reply, the annotation editor; and, in the PDF viewer, the viewer page itself, the sidebar's edge
// toolbar and the floating toolbar (both in shadow roots). This file holds selectors and slot names only; the markup
// itself stays in the private pack. Elements the fake's scripts act on get its hooks here (data-act, data-id, ...).
//
// The Canvas assignment page around the launch is the fake Canvas's (its own pack); its parity is judged by that
// pack's assignment template (./parity.ts).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
/** An element's class list with a slot added (its look kept, a state class the fake sets). */
window.addClass = (e, n) => { if (e) e.setAttribute('class', (e.getAttribute('class') || '') + ' ' + S(n)); return e; };
/** A shadow root's content as a template part. */
window.shadowPart = (host) => marks(applySwaps(host.shadowRoot.innerHTML));
/** Hooks the fake's scripts look for. */
window.hook = (e, attrs) => { if (e) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
/** The thread list's cards (the sidebar's virtual list). */
window.cards = () => $$('[data-testid=thread-card-container]');
`;

/** The sidebar app's head and body, its app a slot (the fake's root and script). */
const sbPage = String.raw`
  document.title = 'Hypothesis';
  drop('link[rel=preload]');
  const app = $('hypothesis-app');
  app.innerHTML = H('app');
  scrub();
  return finish(rules);
`;

/** The app's frame: top bar, toasts, tabs and the (empty) thread list. */
const sbShell = String.raw`
  const root = $('[data-testid=hypothesis-app]');
  drop('[data-testid=keyboard-shortcuts-modal]', root);
  const top = $('[data-testid=top-bar-content]', root);
  text($(':scope > span', top), 'shortLabel');
  hook($('button[aria-label="Show search panel"]', top), { 'data-act': 'search', 'aria-pressed': S('searchOpen') });
  const sort = $('[data-component=SortMenu] [data-testid=menu-toggle-button]', top);
  hook(sort, { 'data-act': 'sort', 'aria-label': 'Sort by ' + S('sort'), title: 'Sort by ' + S('sort'), 'aria-expanded': S('sortOpen') });
  hook($('[data-testid=share-icon-button]', top), { 'data-act': 'noop' });
  hook($('[data-testid=help-icon-button]', top), { 'data-act': 'noop' });
  const user = $('[data-testid=user-menu] [data-testid=menu-toggle-button]', top);
  hook(user, { 'data-act': 'user', 'aria-label': S('name'), title: S('name'), 'aria-expanded': S('userOpen') });
  top.append(H('menus'));
  addClass($('[data-component=ToastMessages]', root), 'toastsClass');
  const status = $('main [role=status]', root); status.textContent = S('status');
  const tabs = $$('[role=tablist] > [role=tab]', root);
  for (const t of tabs) {
    hook(t, { 'aria-label': S('aria'), title: S('aria'), id: S('id'), 'data-act': 'tab', 'data-key': S('key') });
    const count = $('span', t); count.textContent = S('count');
    for (const n of Array.from(t.childNodes)) if (n.nodeType === 3 && n.data.trim()) n.data = S('text');
  }
  const [on, off] = either(tabs[0], tabs[1], 'selected');
  wrap(on, '#each tabs', '/each', off);
  const tablist = $('[role=tablist]', root);
  tablist.before(H('search'));
  const panel = $('[role=tabpanel]', root); panel.id = S('panelId');
  const list = $('[role=list]', panel);
  list.innerHTML = '';
  addClass(list, 'threadsClass');
  // The fake's virtual list keeps the height of the cards out of view in two spacers (no gap of their own).
  list.before(node('<div class="top-spacer" style="margin:0"></div>'));
  list.after(H('empty'));
  list.after(node('<div class="bottom-spacer" style="margin:0"></div>'));
  return fragment(root);
`;

/** One thread's card in the list, its content a slot. */
const sbItem = String.raw`
  const item = cards()[0];
  hook(item, { id: S('id'), 'data-key': S('key') });
  const card = $('[data-testid=thread-card]', item);
  hook(card, { 'data-thread': S('id') });
  const content = $('[data-component=CardContent]', card);
  content.innerHTML = H('body');
  return fragment(item);
`;

/** The thread inside a card: its annotation and its replies (slots). */
const sbThread = String.raw`
  const section = $('[data-testid=thread-card-container] [data-testid=thread-container]');
  // The replies' list follows the article inside the thread's content.
  const content = $(':scope > [data-testid=thread-content]', section);
  content.innerHTML = H('article') + H('children');
  return fragment(section);
`;

/** The parts every annotation article shares: header, quote, text, editor, footer. */
const articleCut = String.raw`
  function article(a, actions) {
    hook(a, { 'aria-label': S('label'), 'data-id': S('id') });
    text($('header h3', a), 'name');
    const stamp = $('[data-testid=timestamp-created]', a);
    if (stamp) { stamp.textContent = S('date'); stamp.setAttribute('title', S('dateLong')); when(stamp.closest('header > div > div:last-child') || stamp, 'date'); }
    const page = $('[data-testid=extended-header-info]', a);
    if (page) { text($('[data-testid=page-number]', page), 'page'); when(page, 'page'); }
    const quote = $(':scope > [data-testid=excerpt-container]', a);
    if (quote) {
      const bq = $('blockquote', quote); bq.textContent = S('quote');
      addClass(quote, 'quoteClass'); quote.removeAttribute('style');
      quote.after(H('quoteMore'));
      when(quote, 'quote', null, null);
    }
    const body = $$(':scope > div', a).find((d) => $('[data-testid=markdown-text]', d));
    if (body) {
      const box = $('[data-testid=excerpt-container]', body); addClass(box, 'textClass'); box.removeAttribute('style');
      html($('[data-testid=markdown-text]', body), 'text');
      box.after(H('textMore'));
      // The editor (while one is open) follows the text's block, not inside it.
      body.after(H('editor'));
      when(body, 'text');
    }
    const footer = $('footer', a);
    const left = footer.firstElementChild;
    left.innerHTML = '';
    const replies = actions.replies;
    if (replies) {
      hook(replies, { 'aria-label': S('repliesText'), title: S('repliesText'), 'data-act': 'replies' });
      replies.textContent = S('repliesText');
      left.append(replies); when(replies, 'repliesText');
    }
    const bar = $('[data-testid=annotation-action-bar]', footer);
    if (actions.bar) bar.replaceWith(actions.bar);
    const b = $('[data-testid=annotation-action-bar]', footer);
    const edit = $('[aria-label=Edit]', b), del = $('[aria-label=Delete]', b), reply = $('[aria-label=Reply]', b);
    hook(edit, { 'data-act': 'edit' }); hook(del, { 'data-act': 'delete' }); hook(reply, { 'data-act': 'reply' });
    if (edit && del) wrap(edit, '#if mine', '/if', del);
    when(footer, 'footer');
    return a;
  }
`;

/** A thread's first annotation (from the card with replies, its action bar from his own card: Edit, Delete, Reply). */
const sbArticle = articleCut + String.raw`
  const all = cards();
  const withReplies = all.find((c) => $('footer button[aria-label^="Hide replies"], footer button[aria-label^="Show replies"]', c));
  const own = all.find((c) => $(':scope [data-testid=thread-content] > article footer [aria-label=Edit]', c));
  const a = $(':scope [data-testid=thread-content] > article', withReplies);
  const replies = $('footer button[aria-label$=")"]', a);
  const bar = $(':scope [data-testid=thread-content] > article [data-testid=annotation-action-bar]', own).cloneNode(true);
  return fragment(article(a, { replies, bar }));
`;

/** A reply's article (no quote, no page), its action bar as his own card's. */
const sbReply = articleCut + String.raw`
  const r = $('[data-testid=thread-children] article');
  const own = cards().find((c) => $(':scope [data-testid=thread-content] > article footer [aria-label=Edit]', c));
  const bar = $(':scope [data-testid=thread-content] > article [data-testid=annotation-action-bar]', own).cloneNode(true);
  return fragment(article(r, { replies: null, bar }));
`;

/** One reply in a thread (its collapse line, its article and its own replies as slots). */
const sbChild = String.raw`
  const li = $('[data-testid=thread-children] > li');
  const section = $(':scope > section', li);
  const content = $(':scope > [data-testid=thread-content]', section);
  content.innerHTML = H('article') + H('children');
  return fragment(li);
`;

/** A list of replies. */
const sbChildren = String.raw`
  const ul = $('[data-testid=thread-children]');
  ul.innerHTML = H('items');
  return fragment(ul);
`;

/** The annotation editor (Annotate on a selection opened it; nothing was typed). */
const sbEditor = String.raw`
  const ed = $('[data-testid=annotation-editor]');
  const ta = $('textarea', ed);
  hook(ta, { 'data-draft': S('key'), placeholder: 'Enter comment', dir: 'auto' });
  ta.textContent = S('text');
  hook($('button[aria-label=""]', ed), { 'data-act': 'preview' });
  const post = $('[data-testid=publish-control-button]', ed);
  hook(post, { 'data-act': 'post', 'aria-label': 'Post to ' + S('label'), title: 'Post to ' + S('label') });
  post.textContent = 'Post to ' + S('label');
  const toggle = $('[data-testid=menu-toggle-button]', ed);
  hook(toggle, { 'data-act': 'share', 'aria-expanded': S('shareOpen') });
  const row = post.parentElement.parentElement;
  addClass(row, 'publishClass');
  row.append(H('shareMenu'));
  hook($('[data-testid=cancel-button]', ed), { 'data-act': 'cancel' });
  drop('[data-testid=autocomplete-list-container] li');
  for (const e of $$('[id]', ed)) if (/^(P\d|TagEditor)/.test(e.id)) e.id = e.id.replace(/\d+/, S('key'));
  return fragment(ed);
`;

/** The PDF viewer page: its toolbar and (empty) pages area; the Hypothesis client's hosts are the fake's (a slot). */
const reading = String.raw`
  document.title = S('title');
  drop('hypothesis-sidebar, hypothesis-notebook, hypothesis-profile, hypothesis-adder, [data-testid^=draw-tool]');
  drop('link[rel=sidebar], link[rel=notebook], link[rel=profile], link[rel=hypothesis-client], link[rel=preload], link[rel=canonical]');
  // One copy of the client's stylesheet (it adds one per shadow root it makes).
  $$('link[href*="annotator.css"]').slice(1).forEach((l) => l.remove());
  $('#viewer').innerHTML = '';
  const num = $('#numPages'); if (num) num.textContent = 'of ' + S('numPages');
  const pn = $('#pageNumber'); if (pn) { pn.setAttribute('max', S('numPages')); pn.setAttribute('value', '1'); }
  for (const f of $$('#documentPropertiesDialog [id$=Field]')) f.textContent = '-';
  document.body.removeAttribute('style');
  document.body.append(H('hosts'));
  scrub();
  return finish(rules);
`;

/** The sidebar's frame host: its edge toolbar and the frame (the bucket bar's counts go). */
const viaSidebar = String.raw`
  const host = $('hypothesis-sidebar');
  const sr = host.shadowRoot;
  sr.querySelectorAll('hypothesis-bucket-bar').forEach((b) => b.remove());
  const c = sr.getElementById('sidebar-container');
  c.removeAttribute('style');
  for (const b of sr.querySelectorAll('[data-testid=toolbar-container] button')) if (/Rectangle|Pin/.test(b.getAttribute('aria-label') || '')) b.remove();
  sr.querySelector('iframe').setAttribute('src', S('src'));
  return shadowPart(host);
`;

/** The floating toolbar on a selection (Annotate, Highlight); the fake adds its Show part. */
const viaAdder = String.raw`
  const host = $('hypothesis-adder');
  const sr = host.shadowRoot;
  const box = sr.querySelector('[data-component=AdderToolbar]');
  box.classList.add('adder');
  box.setAttribute('style', 'position:fixed');
  box.setAttribute('hidden', '');
  box.querySelector('.group, .flex').append(H('showPart'));
  return shadowPart(host);
`;

/** An excerpt's More / Less link (a long quote or text). */
const sbMore = String.raw`
  const b = $$('article button[data-component=LinkButton][aria-expanded]').find((x) => /^(More|Less)$/.test(x.textContent.trim()));
  hook(b, { 'data-act': 'more', 'aria-expanded': S('expanded'), 'aria-label': S('label'), title: S('label') });
  b.textContent = S('label');
  return fragment(b);
`;

const kinds: Recipes['kinds'] = {
  'sb-page': { from: 'sidebar', cut: sbPage },
  'sb-shell': { from: 'sidebar', cut: sbShell },
  'sb-item': { from: 'sidebar', open: 0, cut: sbItem },
  'sb-thread': { from: 'sidebar', open: 0, cut: sbThread },
  'sb-article': { from: 'sidebar', open: 0, cut: sbArticle },
  'sb-reply': { from: 'sidebar', open: 0, cut: sbReply },
  'sb-child': { from: 'sidebar', open: 0, cut: sbChild },
  'sb-children': { from: 'sidebar', open: 0, cut: sbChildren },
  'sb-editor': { from: 'sidebar', open: 1, cut: sbEditor },
  'sb-more': { from: 'sidebar', cut: sbMore },
  reading: { from: 'reading', cut: reading },
  'via-sidebar': { from: 'reading', cut: viaSidebar },
  'via-adder': { from: 'reading', open: 1, cut: viaAdder },
};

/** The names, words, titles and ids of the captures: the list beside them and what the pages show. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  const list = path.join(captures, 'private-words.txt');
  if (fs.existsSync(list)) for (const w of fs.readFileSync(list, 'utf-8').split('\n')) if (w.trim()) words.add(w.trim());
  for (const kind of fs.readdirSync(captures)) {
    const dir = path.join(captures, kind);
    if (!fs.existsSync(path.join(dir, 'meta.json'))) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(dir, f), 'utf-8');
      // People (card authors, the user menu), the group, quotes and texts of the cards, the reading's title.
      for (const m of html.matchAll(/data-testid="user-menu"[\s\S]{0,400}?aria-label="([^"]{4,80})"/g)) words.add(m[1]);
      for (const m of html.matchAll(/aria-label="(?:Annotation|Reply) by ([^"]+?) on /g)) words.add(m[1]);
      for (const m of html.matchAll(/<blockquote[^>]*>([^<]{12,})<\/blockquote>/g)) words.add(m[1].trim().slice(0, 60));
      for (const m of html.matchAll(/data-testid="markdown-text"[^>]*><p>([^<]{12,})/g)) words.add(m[1].trim().slice(0, 60));
      for (const m of html.matchAll(/Post to ([^"<]{6,})/g)) words.add(m[1].replace(/…$/, '').trim());
      // Annotation ids (22 characters of base64url), never the viewer's own ids (words joined by _ or in camel case).
      for (const m of html.matchAll(/\bid="([A-Za-z0-9_-]{22})"/g)) if (/\d/.test(m[1])) words.add(m[1]);
      for (const m of html.matchAll(/acct:[\w.-]+@[\w.-]+/g)) words.add(m[0]);
    }
  }
  return [...words].filter((w) => w.length >= 4);
}

const recipes: Recipes = {
  assetHosts: {
    'cdn.hypothes.is': /\.(css|woff2?|svg|png)$/,
    'lms-via.hypothes.is': /^\/static\/[^/]+\/vendor\/pdfjs-2\/web\/.*\.(css|svg|png|gif|cur)$/,
    'lms.hypothes.is': /^\/assets\/styles\/.*\.css$/,
  },
  kinds,
  prelude,
  swaps: () => [],
  privateWords,
};

export default recipes;
