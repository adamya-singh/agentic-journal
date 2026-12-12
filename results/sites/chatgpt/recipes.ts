// How the fake ChatGPT's templates are cut from the real pages (results/sites/pack/build.ts runs these inside each
// captured page, scripts stripped, nothing reachable). The real web app draws itself, and so does the fake's page
// (./page.ts): its script puts these parts together in the browser (the sidebar with his chats, the header, the
// composer, a turn of his, an answer, the home greeting) and keeps all its behaviour. This file holds selectors and
// slot names only; the markup itself stays in the private pack. Elements the fake's script acts on get its hooks here
// (ids, data-testid, the data-* attributes its answers carry).
import * as fs from 'fs';
import * as path from 'path';
import type { Recipes } from '../pack/build';
import { BASE_PRELUDE } from '../pack/prelude';

const prelude = BASE_PRELUDE + String.raw`
window.hook = (e, attrs) => { if (e) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
/** Ids of his account, chats and messages in attributes: a slot (or gone). */
window.idsOut = (root, n) => {
  for (const e of [root, ...$$('*', root)]) for (const a of Array.from(e.attributes)) {
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|user-[A-Za-z0-9]{12,}/.test(a.value)) {
      if (n) e.setAttribute(a.name, a.value.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, S(n))); else e.removeAttribute(a.name);
    }
  }
};
/** The closest ancestor of e (e included) that holds no element matching other. */
window.own = (e, other) => { let x = e; while (x.parentElement && !$(other, x.parentElement)) x = x.parentElement; return x; };
`;

/** The page: the real head (its stylesheets, fonts and theme), the body the fake's (a slot). */
const page = String.raw`
  document.title = S('title');
  const h = document.documentElement;
  // His account's ids go; the theme, appearance and platform attributes (fonts and colours hang on them) stay.
  for (const a of Array.from(h.attributes)) if (/-id$|^data-build$/.test(a.name)) h.removeAttribute(a.name);
  drop('link[rel=preload], link[rel=modulepreload], link[rel=prefetch], link[rel=preconnect], link[rel=dns-prefetch], meta[property], meta[name^=apple], link[rel=manifest]');
  document.body.innerHTML = H('app');
  for (const a of Array.from(document.body.attributes)) if (a.name !== 'style' && a.name !== 'class') document.body.removeAttribute(a.name);
  scrub();
  return finish(rules);
`;

/** The sidebar: its rail and panel (collapse), New chat, the pinned chats and the recents (his), his profile. */
const sidebar = String.raw`
  const aside = $('aside.app-shell-left-panel');
  hook(aside, { 'data-results': 'aside', style: 'width:340px' });
  const shell = $('#app-shell-sidebar', aside);
  hook($(':scope > div[inert]', shell) || shell.firstElementChild, { 'data-results': 'rail' });
  const nav = $('nav[aria-label="Chat history"]', aside);
  let panel = nav; while (panel.parentElement && panel.parentElement !== aside && !/opacity/.test(panel.getAttribute('style') || '')) panel = panel.parentElement;
  hook(panel, { 'data-results': 'panel' });
  const newChat = $$('button', nav).find((b) => /New chat/.test(b.textContent));
  hook(newChat, { 'data-testid': 'create-new-chat-button', 'aria-label': 'New chat', 'data-results-href': '/' });
  for (const sec of $$('section[data-app-action-sidebar-section-heading]', aside)) {
    const heading = sec.getAttribute('data-app-action-sidebar-section-heading');
    if (heading !== 'Pinned' && heading !== 'Recents') { sec.remove(); continue; }
    const links = $$('a[href^="/c/"]', sec);
    if (!links.length) { sec.remove(); continue; }
    // A chat's row: the element under the list that holds one link only.
    const rows = links.map((a) => { let r = a; while (r.parentElement && $$('a[href^="/c/"]', r.parentElement).length === 1) r = r.parentElement; return r; });
    const a = links[0];
    const real = a.textContent.trim();
    for (const e of [rows[0], ...$$('*', rows[0])]) for (const at of ['aria-label', 'title']) if (e.getAttribute(at) === real) e.setAttribute(at, S('title'));
    hook(a, { href: S('href'), 'data-history-item': '', 'data-results-active': S('active') });
    a.removeAttribute('data-active'); a.removeAttribute('aria-current');
    const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT); let t, done = false;
    while ((t = w.nextNode())) { if (t.data.trim() && !done) { t.data = S('title'); done = true; } else if (t.data.trim()) t.data = ''; }
    each(rows, heading === 'Pinned' ? 'pinned' : 'recents');
    if (heading === 'Pinned') when(sec, 'hasPinned');
  }
  // His picture: a drawing of his initials instead.
  for (const img of $$('img', aside)) img.setAttribute('src', S('user.avatar'));
  idsOut(aside, null);
  for (const e of $$('[id]', aside)) if (/^radix-|^_r/.test(e.id)) e.removeAttribute('id');
  return fragment(aside);
`;

/** The header on top of the page: home (static) and a chat's (its title). */
const headerHome = String.raw`
  const h = $('main header'); idsOut(h, null);
  return fragment(h);
`;
const headerChat = String.raw`
  const h = $('main header');
  const title = document.title.replace(/ \| ChatGPT$|^ChatGPT - /, '').trim();
  if (title) textSlot(h, new RegExp(title.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')), 'title');
  idsOut(h, null);
  return fragment(h);
`;

/** The composer (from a chat's page, where it is empty): the editor, the model picker, the send button's place. */
const composer = String.raw`
  const form = $('form[data-chatgpt-composer]');
  hook(form, { 'data-type': 'unified-composer', 'data-testid': 'composer', 'data-chatgpt-composer': 'true' });
  const ed = $('[contenteditable=true][role=textbox]', form);
  ed.id = 'prompt-editor'; ed.classList.remove('ProseMirror-focused');
  ed.innerHTML = '<p><br class="ProseMirror-trailingBreak"></p>';
  hook(ed, { 'data-placeholder': 'Ask ChatGPT' });
  hook($('button[aria-label="Add files and more"]', form), { 'data-testid': 'composer-plus-btn' });
  const picker = $('button[aria-label="Select ChatGPT model"]', form);
  hook(picker, { id: 'model-picker', 'data-testid': 'model-switcher-dropdown-button', 'data-selected-reasoning-effort': S('effort'), 'aria-expanded': S('menuOpen') });
  picker.removeAttribute('aria-describedby');
  // The picker's label: the fake writes the model and the effort.
  const texts = $$('span', picker).filter((s) => s.children.length === 0 && s.textContent.trim());
  if (texts.length) {
    let label = texts[0]; while (!texts.every((t) => label.contains(t))) label = label.parentElement;
    label.innerHTML = ''; label.append(H('pickerLabel'));
  }
  // A notice above the editor (a model's retirement) is not the composer's.
  const notice = $('button[aria-label="Dismiss model retirement notice"]', form);
  if (notice) { let n = notice; while (n.parentElement && !n.parentElement.contains(ed)) n = n.parentElement; n.remove(); }
  const send = $('button[type=submit], button[aria-label="Start Voice"]', form);
  const slot = send.parentElement; slot.id = 'send-slot'; slot.innerHTML = '';
  idsOut(form, null);
  for (const e of $$('[id]', form)) if (/^radix-|^_r/.test(e.id)) e.removeAttribute('id');
  for (const e of $$('[aria-describedby],[aria-controls],[aria-labelledby]', form)) { e.removeAttribute('aria-describedby'); e.removeAttribute('aria-controls'); e.removeAttribute('aria-labelledby'); }
  return fragment(form);
`;

/** The send button (the fake's Send, Stop and Voice states wear it: label, test id and glyph slots). */
const sendButton = String.raw`
  const b = $('form[data-chatgpt-composer] button[type=submit]');
  hook(b, { 'aria-label': S('label'), 'data-testid': S('testid'), id: S('bid'), type: S('type') });
  const icon = $('svg', b);
  if (icon) { const box = document.createElement('span'); icon.replaceWith(box); box.append(icon); box.after(H('glyph')); when(box, 'arrow'); }
  return fragment(b);
`;

/** The voice button (the composer's, when it is empty). */
const voiceButton = String.raw`
  const b = $('form[data-chatgpt-composer] button[aria-label="Start Voice"]');
  hook(b, { 'data-testid': 'composer-speech-button' });
  return fragment(b);
`;

/** An answer's actions (copy, feedback, read aloud, share, more). */
const answerActions = String.raw`
  const copy = $('button[aria-label="Copy"]');
  let bar = copy; while (bar.parentElement && !$('button[aria-label="More actions"]', bar)) bar = bar.parentElement;
  hook(copy, { 'data-testid': 'copy-turn-action-button' });
  idsOut(bar, null);
  for (const e of $$('[id]', bar)) if (/^radix-|^_r/.test(e.id)) e.removeAttribute('id');
  return fragment(bar);
`;

/** His turn: the "You said:" heading and his bubble (the text a slot). */
const userTurn = String.raw`
  const h4 = $('h4[data-conversation-role=user]');
  const turn = own(h4, 'h4[data-conversation-role=assistant]');
  drop('[role=separator]', turn);
  const bubble = $('[data-user-message-bubble]', turn);
  const host = bubble.parentElement;
  hook(host, { 'data-message-author-role': 'user', 'data-message-id': S('id') });
  const box = $$('div', bubble).filter((d) => d.children.length === 0 && d.textContent.trim()).pop() || bubble;
  box.textContent = S('text');
  for (const d of $$('div', bubble)) if (d !== box && !d.contains(box)) d.remove();
  idsOut(turn, 'id');
  return fragment(turn);
`;

/** An answer: "ChatGPT said:", the answer's body (a slot the fake streams into) and its actions. */
const answerTurn = String.raw`
  const h4 = $('h4[data-conversation-role=assistant]');
  const turn = own(h4, 'h4[data-conversation-role=user]');
  const outer = $('[data-response-body]', turn);
  outer.removeAttribute('data-response-body');
  hook(outer, { 'data-message-author-role': 'assistant', 'data-message-id': S('id'), 'data-message-model-slug': S('model'), 'data-chatgpt-assistant-response': 'true', 'data-results-final': '' });
  const md = $('[data-markdown-text-style]', outer);
  for (const a of Array.from(md.attributes)) if (/selection|annotation|overlay/.test(a.name)) md.removeAttribute(a.name);
  hook(md, { 'data-response-body': S('id') });
  md.setAttribute('class', (md.getAttribute('class') || '') + ' ' + S('streamClass'));
  md.innerHTML = H('body');
  // Between the heading and the body: only the body's own wrappers.
  for (const d of $$('*', outer)) if (!d.contains(md) && !md.contains(d) && d !== md) d.remove();
  const copy = $('button[aria-label="Copy"], button[aria-label="Copy response"]', turn);
  if (copy) {
    let bar = copy; while (bar.parentElement && bar.parentElement !== turn && !bar.parentElement.contains(outer)) bar = bar.parentElement;
    when(bar, 'done');
  }
  idsOut(turn, 'id');
  for (const e of $$('[id]', turn)) if (/^radix-|^_r/.test(e.id)) e.removeAttribute('id');
  return fragment(turn);
`;

/** The home page's greeting. */
const greeting = String.raw`
  const hs = $$('h1');
  let box = hs[0]; while (box.parentElement && !hs.every((x) => box.contains(x))) box = box.parentElement;
  return fragment(box);
`;

const kinds: Recipes['kinds'] = {
  'gpt-page': { from: 'home', cut: page },
  'gpt-sidebar': { from: 'home', cut: sidebar },
  'gpt-header-home': { from: 'home', cut: headerHome },
  'gpt-header-chat': { from: 'conversation', cut: headerChat },
  'gpt-composer': { from: 'conversation', cut: composer },
  'gpt-send': { from: 'home', cut: sendButton },
  'gpt-user': { from: 'conversation', cut: userTurn },
  'gpt-voice': { from: 'conversation', cut: voiceButton },
  'gpt-actions': { from: 'conversation', cut: answerActions },
  'gpt-answer': { from: 'conversation', cut: answerTurn },
  'gpt-greeting': { from: 'home', cut: greeting },
};

/** His chats' titles and ids, his name, account and the chat's words: the list beside the captures and the pages. */
function privateWords(captures: string): string[] {
  const words = new Set<string>();
  const list = path.join(captures, 'private-words.txt');
  if (fs.existsSync(list)) for (const w of fs.readFileSync(list, 'utf-8').split('\n')) if (w.trim()) words.add(w.trim());
  for (const kind of fs.readdirSync(captures)) {
    const dir = path.join(captures, kind);
    if (!fs.existsSync(path.join(dir, 'meta.json'))) continue;
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf-8')) as { title?: string; url: string };
    if (meta.title && !/^ChatGPT$/.test(meta.title)) words.add(meta.title.replace(/ \| ChatGPT$|^ChatGPT - /, ''));
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(dir, f), 'utf-8');
      for (const m of html.matchAll(/href="\/c\/([0-9a-f-]{36})"/g)) words.add(m[1]);
      for (const m of html.matchAll(/data-theme-(?:account|user)-id="([^"]+)"/g)) words.add(m[1]);
      for (const m of html.matchAll(/user-[A-Za-z0-9]{16,}/g)) words.add(m[0]);
    }
  }
  return [...words].filter((w) => w.length >= 4);
}

/** His name and initials (the profile shows them), from the list beside the captures: "name: ..." lines. */
function swaps(captures: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const file = path.join(captures, 'swaps.txt');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf-8').split('\n')) {
      const m = /^(\S+)\t(.+)$/.exec(line);
      if (m) out.push([m[2], m[1]]);
    }
  }
  return out;
}

const recipes: Recipes = {
  assetHosts: {
    'chatgpt.com': /^\/cdn\/assets\/.*\.(css|woff2?|svg|png)$/,
  },
  kinds,
  prelude,
  swaps,
  privateWords,
};

export default recipes;
